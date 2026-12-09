export interface AppConfig {
  port: number;
  dbPath: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  seedSampleData: boolean;
  seedUserUsername: string;
  seedUserPassword: string;
  seedAdminUsername: string;
  seedAdminPassword: string;
  otelEnabled: boolean;
  otelServiceName: string;
  otelExporterEndpoint: string;
}

function parseInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === "true";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: parseInteger(env.PORT, 8001),
    dbPath: env.DB_PATH || "./data/menu.db",
    jwtSecret: env.JWT_SECRET || "",
    jwtExpiresInSeconds: parseInteger(env.JWT_EXPIRES_IN_SECONDS, 3600),
    seedSampleData: parseBoolean(env.SEED_SAMPLE_DATA, true),
    seedUserUsername: env.SEED_USER_USERNAME || "user1",
    seedUserPassword: env.SEED_USER_PASSWORD || "",
    seedAdminUsername: env.SEED_ADMIN_USERNAME || "admin1",
    seedAdminPassword: env.SEED_ADMIN_PASSWORD || "",
    otelEnabled: parseBoolean(env.OTEL_ENABLED, false),
    otelServiceName: env.OTEL_SERVICE_NAME || "menu-service",
    otelExporterEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://jaeger:4318/v1/traces",
  };
}
