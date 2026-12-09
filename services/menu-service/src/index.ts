import "./observability/bootstrapTracing";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { MenuRepository } from "./db/menuRepository";
import { logger } from "./observability/logger";
import { shutdownTracing } from "./observability/tracing";
import type { SeedAccountInput } from "./types";

const config = loadConfig();

if (!config.jwtSecret) {
  logger.error("Environment variable JWT_SECRET wajib diisi sebelum menjalankan menu-service.");
  process.exit(1);
}

const seedAccounts: SeedAccountInput[] = [];
if (config.seedSampleData) {
  if (config.seedUserUsername && config.seedUserPassword) {
    seedAccounts.push({
      username: config.seedUserUsername,
      password: config.seedUserPassword,
      role: "user",
    });
  } else {
    logger.warn(
      "SEED_USER_PASSWORD belum disetel; akun seed role 'user' tidak dibuat otomatis."
    );
  }

  if (config.seedAdminUsername && config.seedAdminPassword) {
    seedAccounts.push({
      username: config.seedAdminUsername,
      password: config.seedAdminPassword,
      role: "admin",
    });
  } else {
    logger.warn(
      "SEED_ADMIN_PASSWORD belum disetel; akun seed role 'admin' tidak dibuat otomatis."
    );
  }
}

const repository = new MenuRepository({
  dbPath: config.dbPath,
  seedSampleMenus: config.seedSampleData,
  seedAccounts,
});

const app = createApp({
  repository,
  jwtSecret: config.jwtSecret,
  jwtExpiresInSeconds: config.jwtExpiresInSeconds,
});

const server = app.listen(config.port, () => {
  logger.info("menu-service listening", undefined, { port: config.port });
});

function shutdown(signal: string): void {
  logger.info("Shutting down menu-service", undefined, { signal });
  server.close(async () => {
    repository.close();
    await shutdownTracing();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
