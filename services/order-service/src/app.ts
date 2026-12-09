import express, { type Express, type Request, type Response } from "express";
import type { MenuClient } from "./clients/menuClient";
import type { OrderRepository } from "./db/orderRepository";
import { errorHandler, notFoundHandler } from "./errors/problemDetails";
import type { OrderEventPublisher } from "./messaging/eventPublisher";
import { correlationMiddleware } from "./observability/correlation";
import { logger } from "./observability/logger";
import type { CircuitBreaker } from "./resilience/circuitBreaker";
import { createOrdersRouter } from "./routes/orders";

export interface AppDependencies {
  repository: OrderRepository;
  menuClient: MenuClient;
  circuitBreaker: CircuitBreaker;
  eventPublisher: OrderEventPublisher;
  jwtSecret: string;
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
      service: "order-service",
      database: dbOk ? "up" : "down",
      circuit_breaker: deps.circuitBreaker.getSnapshot(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    "/orders",
    createOrdersRouter({
      repository: deps.repository,
      menuClient: deps.menuClient,
      eventPublisher: deps.eventPublisher,
      jwtSecret: deps.jwtSecret,
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
