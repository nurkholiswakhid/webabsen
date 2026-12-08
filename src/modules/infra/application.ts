import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import type { Environment } from "./environment.ts";
import { createLogger } from "./logger.ts";
import { createDatabasePool } from "./database.ts";
import { registerCoreRoutes } from "../bootstrap/routes.ts";
import { WebAbsenError } from "../shared/errors.ts";

export async function buildApplication(config: Environment) {
  const app = Fastify({
    loggerInstance: createLogger(config.LOG_LEVEL),
    trustProxy: config.TRUST_PROXY_HOPS,
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof WebAbsenError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          eligible_for_makeup: error.eligibleForMakeup,
          details: error.details,
        },
      });
    }

    const zodIssues =
      "issues" in error && Array.isArray(error.issues) ? error.issues : null;
    if (zodIssues) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Data yang dikirim tidak valid.",
          eligible_for_makeup: false,
          details: { issues: zodIssues },
        },
      });
    }
    if (error instanceof SyntaxError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Data yang dikirim tidak valid.",
          eligible_for_makeup: false,
        },
      });
    }

    request.log.error({ err: error }, "Unexpected API failure");
    return reply.status(500).send({
      error: {
        code: "SISTEM-GALAT",
        message: "Terjadi gangguan. Silakan coba lagi.",
        eligible_for_makeup: true,
      },
    });
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", "blob:", "data:"],
        styleSrc: ["'self'"],
        connectSrc: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
  });
  await app.register(cookie);
  await app.register(multipart, {
    limits: {
      fileSize: 2 * 1024 * 1024,
      files: 1,
      fields: 4,
      parts: 5,
    },
  });

  const pool = createDatabasePool(config);
  app.addHook("onClose", async () => {
    await pool.end();
  });

  app.addHook("preHandler", async (request, reply) => {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return;
    if (request.url.startsWith("/api/v1/setup/initialize")) return;
    const originHeader = request.headers.origin;
    const refererHeader = request.headers.referer;
    let suppliedOrigin: string | null = null;
    if (typeof originHeader === "string") {
      suppliedOrigin = originHeader;
    } else if (typeof refererHeader === "string") {
      try {
        suppliedOrigin = new URL(refererHeader).origin;
      } catch {
        suppliedOrigin = "invalid";
      }
    }
    const allowedOrigin = new URL(config.APP_PUBLIC_ORIGIN).origin;
    const hasValidCsrfHeader =
      request.headers["x-requested-with"] === "XMLHttpRequest";

    if (
      suppliedOrigin ? suppliedOrigin !== allowedOrigin : !hasValidCsrfHeader
    ) {
      return reply.status(403).send({
        error: {
          code: "FORBIDDEN",
          message: "Permintaan lintas situs ditolak.",
        },
      });
    }
  });

  await app.register(registerCoreRoutes, { prefix: "/api/v1", pool, config });

  return app;
}
