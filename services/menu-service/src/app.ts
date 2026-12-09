import express, { type Express, type Request, type Response } from "express";
import type { MenuRepository } from "./db/menuRepository";
import { errorHandler, notFoundHandler } from "./errors/problemDetails";
import { correlationMiddleware } from "./observability/correlation";
import { logger } from "./observability/logger";
import { createAuthRouter } from "./routes/auth";
import { createMenusRouter } from "./routes/menus";

export interface AppDependencies {
  repository: MenuRepository;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.use(correlationMiddleware);
  app.use(express.json());

  app.use((req: Request, res: Response, next) => {
    const start = Date.now();
    res.on("finish", () => {
      logger.info("HTTP request completed", String(res.locals.correlationId || "none"), {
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
    res.status(200).json({
      status: dbOk ? "ok" : "degraded",
      service: "menu-service",
      database: dbOk ? "up" : "down",
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    "/",
    createAuthRouter({
      repository: deps.repository,
      jwtSecret: deps.jwtSecret,
      jwtExpiresInSeconds: deps.jwtExpiresInSeconds,
    })
  );

  app.use(
    "/menus",
    createMenusRouter({
      repository: deps.repository,
      jwtSecret: deps.jwtSecret,
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
