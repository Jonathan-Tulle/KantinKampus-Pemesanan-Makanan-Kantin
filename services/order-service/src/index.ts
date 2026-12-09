import "./observability/bootstrapTracing";
import { createApp } from "./app";
import { MenuClient } from "./clients/menuClient";
import { loadConfig } from "./config";
import { OrderRepository } from "./db/orderRepository";
import { RabbitMQOrderEventPublisher } from "./messaging/eventPublisher";
import { logger } from "./observability/logger";
import { shutdownTracing } from "./observability/tracing";
import { CircuitBreaker } from "./resilience/circuitBreaker";

const config = loadConfig();

if (!config.jwtSecret) {
  logger.error("Environment variable JWT_SECRET wajib diisi sebelum menjalankan order-service.");
  process.exit(1);
}

const repository = new OrderRepository(config.dbPath, config.seedSampleData);
const circuitBreaker = new CircuitBreaker({
  failureThreshold: config.cbFailureThreshold,
  resetTimeoutMs: config.cbResetTimeoutMs,
  onStateChange: (from, to) => {
    logger.warn("Circuit breaker state transitioned", undefined, { from, to });
  },
});

const menuClient = new MenuClient({
  baseUrl: config.menuServiceUrl,
  timeoutMs: config.menuClientTimeoutMs,
  maxRetries: config.menuClientMaxRetries,
  retryDelayMs: config.menuClientRetryDelayMs,
  circuitBreaker,
});

const eventPublisher = new RabbitMQOrderEventPublisher(
  config.amqpUrl,
  config.orderCreatedQueue
);

const app = createApp({
  repository,
  menuClient,
  circuitBreaker,
  eventPublisher,
  jwtSecret: config.jwtSecret,
});

const server = app.listen(config.port, () => {
  logger.info("order-service listening", undefined, { port: config.port });
});

function shutdown(signal: string): void {
  logger.info("Shutting down order-service", undefined, { signal });
  server.close(async () => {
    await eventPublisher.close();
    repository.close();
    await shutdownTracing();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
