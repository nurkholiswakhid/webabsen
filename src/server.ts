import { buildApplication } from "./modules/infra/application.ts";
import { loadEnvironment } from "./modules/infra/environment.ts";

const config = loadEnvironment();
const app = await buildApplication(config);

await app.listen({
  host: "0.0.0.0",
  port: config.APP_PORT,
});

app.log.info({ port: config.APP_PORT }, "API server started");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().then(
      () => app.log.info({ signal }, "API server stopped"),
      (error: unknown) => {
        app.log.error({ err: error, signal }, "API server shutdown failed");
        process.exitCode = 1;
      },
    );
  });
}
