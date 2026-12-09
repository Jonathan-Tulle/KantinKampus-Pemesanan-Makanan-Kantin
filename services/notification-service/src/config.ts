export interface AppConfig {
  port: number;
  dbPath: string;
  amqpUrl: string;
  orderCreatedQueue: string;
  amqpReconnectDelayMs: number;
  otelEnabled: boolean;
  otelServiceName: string;
  otelExporterEndpoint: string;
}

function parseInteger(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  return raw.toLowerCase() === "true";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: parseInteger(env.PORT, 8003),
    dbPath: env.DB_PATH || "./data/notifications.db",
    amqpUrl: env.AMQP_URL || "amqp://rabbitmq:5672",
    orderCreatedQueue: env.ORDER_CREATED_QUEUE || "order.created",
    amqpReconnectDelayMs: Math.max(500, parseInteger(env.AMQP_RECONNECT_DELAY_MS, 3000)),
    otelEnabled: parseBoolean(env.OTEL_ENABLED, false),
    otelServiceName: env.OTEL_SERVICE_NAME || "notification-service",
    otelExporterEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://jaeger:4318/v1/traces",
  };
}
