import { Router, type NextFunction, type Request, type Response } from "express";
import type { MenuRepository } from "../db/menuRepository";
import { ProblemError } from "../errors/problemDetails";
import {
  createAuthMiddleware,
  requireRole,
  type AuthenticatedRequest,
} from "../middleware/auth";
import { logger } from "../observability/logger";

export interface MenusRouterDeps {
  repository: MenuRepository;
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

export function createMenusRouter(deps: MenusRouterDeps): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(deps.jwtSecret);

  router.get("/", (_req: Request, res: Response): void => {
    const menus = deps.repository.findAllMenus();
    res.status(200).json({
      data: menus,
      total: menus.length,
    });
  });

  router.get("/:id", (req: Request, res: Response, next: NextFunction): void => {
    const menuId = parsePositiveInt(req.params.id);
    if (!menuId) {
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

    const menu = deps.repository.findMenuById(menuId);
    if (!menu) {
      next(
        new ProblemError(
          404,
          "not-found",
          "Not Found",
          `Menu dengan id ${menuId} tidak ditemukan.`
        )
      );
      return;
    }

    // Mengembalikan objek menu top-level sesuai kontrak sinkron B -> A
    res.status(200).json(menu);
  });

  router.post(
    "/",
    authenticate,
    requireRole("admin"),
    (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== "object") {
        next(
          new ProblemError(
            400,
            "validation-error",
            "Validation Error",
            "Body permintaan wajib berupa objek JSON."
          )
        );
        return;
      }

      const name = typeof body.name === "string" ? body.name.trim() : "";
      const price = parsePositiveInt(body.price);
      if (!name || name.length > 120 || !price) {
        next(
          new ProblemError(
            400,
            "validation-error",
            "Validation Error",
            "Field 'name' (string 1..120 karakter) dan 'price' (integer > 0) wajib valid."
          )
        );
        return;
      }

      let available = true;
      if (body.available !== undefined) {
        if (typeof body.available !== "boolean") {
          next(
            new ProblemError(
              400,
              "validation-error",
              "Validation Error",
              "Field 'available' harus berupa boolean."
            )
          );
          return;
        }
        available = body.available;
      }

      const created = deps.repository.createMenu({
        name,
        price,
        available,
      });

      const correlationId = String(res.locals.correlationId || "none");
      logger.info("Menu item created", correlationId, {
        menu_id: created.id,
        created_by: req.user?.sub,
      });

      res.status(201).json(created);
    }
  );

  return router;
}
