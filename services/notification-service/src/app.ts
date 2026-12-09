import express, { type Express, type Request, type Response } from "express";
import type { NotificationRepository } from "./db/notificationRepository";
import { errorHandler, notFoundHandler, ProblemError } from "./errors/problemDetails";
import { correlationMiddleware } from "./observability/correlation";
import { logger } from "./observability/logger";

export interface AppDependencies {
  repository: NotificationRepository;
  isBrokerConnected?: () => boolean;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.use(correlationMiddleware);
  app.use(express.json());

  app.use((req: Request, res: Response, next) => {
    const start = Date.now();
    res.on("finish", () => {
      const correlationId =
        typeof res.locals.correlationId === "string" ? res.locals.correlationId : undefined;
      logger.info("HTTP request completed", correlationId, {
        method: req.method,
        path: req.originalUrl || req.path,
        status: res.statusCode,
        duration_ms: Date.now() - start,
      });
    });
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    const dbOk = deps.repository.ping();
    const brokerConnected = deps.isBrokerConnected ? deps.isBrokerConnected() : true;
    res.status(200).json({
      status: dbOk ? "ok" : "degraded",
      service: "notification-service",
      database: dbOk ? "up" : "down",
      broker_connected: brokerConnected,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/notifications", (req: Request, res: Response) => {
    const userId = typeof req.query.user_id === "string" ? req.query.user_id.trim() : undefined;
    const notifications = deps.repository.list(userId || undefined);
    res.status(200).json({
      data: notifications,
      total: notifications.length,
    });
  });

  app.get("/notifications/:id", (req: Request, res: Response) => {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const id = typeof rawId === "string" && /^\d+$/.test(rawId) ? Number.parseInt(rawId, 10) : 0;
    if (!Number.isInteger(id) || id <= 0) {
      throw new ProblemError(
        400,
        "validation-error",
        "Validation Error",
        "Parameter id notifikasi harus berupa bilangan bulat positif."
      );
    }

    const notification = deps.repository.findById(id);
    if (!notification) {
      throw new ProblemError(
        404,
        "not-found",
        "Not Found",
        `Notifikasi dengan id ${id} tidak ditemukan.`
      );
    }

    res.status(200).json(notification);
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
