import { Router, type NextFunction, type Response } from "express";
import type { MenuClient } from "../clients/menuClient";
import { MenuNotFoundError } from "../clients/menuClient";
import type { OrderRepository } from "../db/orderRepository";
import { ProblemError } from "../errors/problemDetails";
import type { OrderEventPublisher } from "../messaging/eventPublisher";
import { createAuthMiddleware, requireRole, type AuthenticatedRequest } from "../middleware/auth";
import { logger } from "../observability/logger";
import { ORDER_STATUSES, type OrderStatus } from "../types";

export interface OrdersRouterDeps {
  repository: OrderRepository;
  menuClient: MenuClient;
  eventPublisher: OrderEventPublisher;
  jwtSecret: string;
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number.parseInt(value, 10);
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function createOrdersRouter(deps: OrdersRouterDeps): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(deps.jwtSecret);

  router.post(
    "/",
    authenticate,
    requireRole("user", "admin"),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
      try {
        const correlationId = String(res.locals.correlationId || "none");
        const body = req.body as Record<string, unknown> | undefined;

        if (!body || typeof body !== "object") {
          throw new ProblemError(
            400,
            "validation-error",
            "Validation Error",
            "Body permintaan wajib berupa objek JSON."
          );
        }

        const menuId = parsePositiveInt(body.menu_id);
        const quantity = parsePositiveInt(body.quantity);
        if (!menuId || !quantity || quantity > 100) {
          throw new ProblemError(
            400,
            "validation-error",
            "Validation Error",
            "Field 'menu_id' (integer > 0) dan 'quantity' (integer 1..100) wajib valid."
          );
        }

        let notes: string | null = null;
        if (body.notes !== undefined && body.notes !== null) {
          if (typeof body.notes !== "string" || body.notes.length > 255) {
            throw new ProblemError(
              400,
              "validation-error",
              "Validation Error",
              "Field 'notes' harus berupa string maksimal 255 karakter."
            );
          }
          notes = body.notes.trim() || null;
        }

        let lookup;
        try {
          lookup = await deps.menuClient.getMenuWithResilience(menuId, correlationId);
        } catch (err) {
          if (err instanceof MenuNotFoundError) {
            throw new ProblemError(
              404,
              "not-found",
              "Not Found",
              `Menu dengan id ${menuId} tidak ditemukan.`
            );
          }
          throw err;
        }

        if (lookup.ok && !lookup.menu.available) {
          throw new ProblemError(
            409,
            "menu-unavailable",
            "Menu Unavailable",
            `Menu '${lookup.menu.name}' saat ini sedang tidak tersedia.`
          );
        }

        const isDegraded = !lookup.ok;
        const menuSource = lookup.ok ? "live" : "fallback";
        const menuName = lookup.ok
          ? lookup.menu.name
          : `Menu #${menuId} (Menunggu Verifikasi)`;
        const unitPrice = lookup.ok ? lookup.menu.price : 0;
        const totalPrice = unitPrice * quantity;
        const orderStatus: OrderStatus = isDegraded ? "PENDING_VERIFICATION" : "CREATED";

        const created = deps.repository.create({
          user_id: req.user!.sub,
          menu_id: menuId,
          menu_name: menuName,
          quantity,
          unit_price: unitPrice,
          total_price: totalPrice,
          notes,
          status: orderStatus,
          menu_source: menuSource,
          degraded: isDegraded,
          correlation_id: correlationId,
        });

        await deps.eventPublisher.publishOrderCreated({
          order_id: created.id,
          user_id: created.user_id,
          menu_id: created.menu_id,
          menu_name: created.menu_name,
          quantity: created.quantity,
          total_price: created.total_price,
          status: created.status,
          degraded: created.degraded,
          correlation_id: correlationId,
          created_at: created.created_at,
        });

        logger.info("Order created", correlationId, {
          order_id: created.id,
          menu_source: menuSource,
          degraded: isDegraded,
          breaker_state: lookup.breakerState,
        });

        res.setHeader("X-Fallback-Used", String(isDegraded));
        res.setHeader("X-Circuit-Breaker-State", lookup.breakerState);

        if (!lookup.ok) {
          res.status(202).json({
            data: created,
            fallback_reason: lookup.reason,
          });
          return;
        }

        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/",
    authenticate,
    requireRole("user", "admin"),
    (req: AuthenticatedRequest, res: Response): void => {
      const user = req.user!;
      const orders =
        user.role === "admin"
          ? deps.repository.findAll()
          : deps.repository.findAll(user.sub);

      res.status(200).json({
        data: orders,
        total: orders.length,
      });
    }
  );

  router.get(
    "/:id",
    authenticate,
    requireRole("user", "admin"),
    (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      const orderId = parsePositiveInt(req.params.id);
      if (!orderId) {
        next(
          new ProblemError(
            400,
            "validation-error",
            "Validation Error",
            "Parameter 'id' harus berupa integer positif."
          )
        );
        return;
      }

      const order = deps.repository.findById(orderId);
      if (!order) {
        next(
          new ProblemError(
            404,
            "not-found",
            "Not Found",
            `Pesanan dengan id ${orderId} tidak ditemukan.`
          )
        );
        return;
      }

      if (req.user!.role !== "admin" && order.user_id !== req.user!.sub) {
        next(
          new ProblemError(
            403,
            "forbidden",
            "Forbidden",
            "Anda tidak memiliki izin untuk melihat pesanan milik pengguna lain."
          )
        );
        return;
      }

      res.status(200).json({ data: order });
    }
  );

  router.patch(
    "/:id/status",
    authenticate,
    requireRole("admin"),
    (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      const orderId = parsePositiveInt(req.params.id);
      if (!orderId) {
        next(
          new ProblemError(
            400,
            "validation-error",
            "Validation Error",
            "Parameter 'id' harus berupa integer positif."
          )
        );
        return;
      }

      const body = req.body as Record<string, unknown> | undefined;
      if (!body || !isOrderStatus(body.status)) {
        next(
          new ProblemError(
            400,
            "validation-error",
            "Validation Error",
            `Field 'status' wajib salah satu dari: ${ORDER_STATUSES.join(", ")}.`
          )
        );
        return;
      }

      const updated = deps.repository.updateStatus(orderId, body.status);
      if (!updated) {
        next(
          new ProblemError(
            404,
            "not-found",
            "Not Found",
            `Pesanan dengan id ${orderId} tidak ditemukan.`
          )
        );
        return;
      }

      const correlationId = String(res.locals.correlationId || "none");
      logger.info("Order status updated", correlationId, {
        order_id: updated.id,
        status: updated.status,
      });

      res.status(200).json({ data: updated });
    }
  );

  return router;
}
