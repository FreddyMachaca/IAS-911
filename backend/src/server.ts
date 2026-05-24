import { env } from "./config/env";
import { logger } from "./config/logger";
import { closeAppPool } from "./lib/mysql";
import { runMigrations } from "./scripts/migrate";
import { accessMonitorService } from "./services/accessMonitorService";
import { faceProcessManager } from "./services/faceProcessManager";
import { app } from "./app";

async function bootstrap() {
  if (env.autoMigrate) await runMigrations();

  const server = app.listen(env.port, () => {
    logger.info({ port: env.port }, "Backend iniciado");
  });

  faceProcessManager.start().catch((error) => {
    logger.warn({ err: error }, "Proceso facial no pudo iniciar — se intentará al primer reconocimiento");
  });

  if (env.camera.autostart) {
    accessMonitorService.start().catch((error) => {
      logger.error({ err: error }, "No se pudo iniciar el monitor facial");
    });
  }

  const shutdown = async () => {
    accessMonitorService.stop();
    faceProcessManager.stop();
    server.close();
    await closeAppPool();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrap().catch((error) => {
  logger.error({ err: error }, "Error iniciando backend");
  process.exitCode = 1;
});