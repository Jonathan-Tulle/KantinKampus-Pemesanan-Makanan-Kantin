import "./observability/bootstrapTracing";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { NotificationRepository } from "./db/notificationRepository";
import { OrderEventConsumer } from "./messaging/eventConsumer";
import { logger } from "./observability/logger";
import { shutdownTracing } from "./observability/tracing";

const config = loadConfig();
const repository = new NotificationRepository(config.dbPath);
const consumer = new OrderEventConsumer(
  config.amqpUrl,
  config.orderCreatedQueue,
  repository,
  config.amqpReconnectDelayMs
);

const app = createApp({
  repository,
  isBrokerConnected: () => consumer.isConnected(),
});

const server = app.listen(config.port, () => {
  logger.info("notification-service listening", undefined, {
    port: config.port,
    queue: config.orderCreatedQueue,
  });
  void consumer.start();
});

async function shutdown(signal: string): Promise<void> {
  logger.info("Shutting down notification-service", undefined, { signal });
  await consumer.stop();
  server.close(() => {
    repository.close();
    void shutdownTracing().finally(() => process.exit(0));
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
