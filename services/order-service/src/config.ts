export interface AppConfig {
  port: number;
  dbPath: string;
  menuServiceUrl: string;
  jwtSecret: string;
  amqpUrl: string;
  orderCreatedQueue: string;
  menuClientTimeoutMs: number;
  menuClientMaxRetries: number;
  menuClientRetryDelayMs: number;
  cbFailureThreshold: number;
  cbResetTimeoutMs: number;
  otelEnabled: boolean;
  otelServiceName: string;
  otelExporterEndpoint: string;
  seedSampleData: boolean;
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
    port: parseInteger(env.PORT, 8002),
    dbPath: env.DB_PATH || "./data/orders.db",
    menuServiceUrl: (env.MENU_SERVICE_URL || "http://menu-service:8001").replace(/\/+$/, ""),
    jwtSecret: env.JWT_SECRET || "",
    amqpUrl: env.AMQP_URL || "amqp://rabbitmq:5672",
    orderCreatedQueue: env.ORDER_CREATED_QUEUE || "order.created",
    menuClientTimeoutMs: parseInteger(env.MENU_CLIENT_TIMEOUT_MS, 1500),
    menuClientMaxRetries: parseInteger(env.MENU_CLIENT_MAX_RETRIES, 2),
    menuClientRetryDelayMs: parseInteger(env.MENU_CLIENT_RETRY_DELAY_MS, 200),
    cbFailureThreshold: Math.max(1, parseInteger(env.CB_FAILURE_THRESHOLD, 2)),
    cbResetTimeoutMs: Math.max(50, parseInteger(env.CB_RESET_TIMEOUT_MS, 10000)),
    otelEnabled: parseBoolean(env.OTEL_ENABLED, false),
    otelServiceName: env.OTEL_SERVICE_NAME || "order-service",
    otelExporterEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://jaeger:4318/v1/traces",
    seedSampleData: parseBoolean(env.SEED_SAMPLE_DATA, true),
  };
}
