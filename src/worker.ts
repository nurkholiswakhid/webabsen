import { loadEnvironment } from "./modules/infra/environment.ts";
import { createLogger } from "./modules/infra/logger.ts";

const config = loadEnvironment();
const logger = createLogger(config.LOG_LEVEL);

logger.info("Worker scaffold started; no background jobs are registered.");

await new Promise<void>((resolve) => {
  const shutdown = () => {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    logger.info("Worker scaffold stopped.");
    resolve();
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
});
