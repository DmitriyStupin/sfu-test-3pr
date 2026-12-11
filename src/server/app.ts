// Сборка HTTP-приложения: Fastify + официальные плагины
// (@fastify/jwt, @fastify/swagger(+ui), @fastify/cors, @fastify/helmet,
// @fastify/rate-limit) + zod-валидация в обработчиках.
// Документация OpenAPI — /docs (НТ-5).

import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { Db } from "./db";
import { HttpError } from "./errors";
import { AuthService } from "./services/auth-service";
import { SubscriptionService } from "./services/subscription-service";
import { AnalyticsService } from "./services/analytics-service";
import { authRoutes } from "./routes/auth.routes";
import { subscriptionRoutes } from "./routes/subscriptions.routes";
import { analyticsRoutes } from "./routes/analytics.routes";

export interface AppDeps {
  db: Db;
  jwtSecret?: string;
  /** Часы инжектируются, чтобы логика дат (ФТ-14) тестировалась детерминированно. */
  now?: () => Date;
  /** НТ-12: rate limiting на /auth/*; по умолчанию 20 запросов в минуту с IP. */
  rateLimit?: { max: number; timeWindow: number | string };
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const jwtSecret = deps.jwtSecret ?? process.env.JWT_SECRET ?? "dev-secret-change-me";
  const now = deps.now ?? (() => new Date());

  const authService = new AuthService(deps.db);
  const subscriptionService = new SubscriptionService(deps.db, now);
  const analyticsService = new AnalyticsService(deps.db);

  const app = Fastify({ logger: false });

  // JSON-схемы маршрутов используются только для документации (Swagger);
  // реальная валидация — zod через parseWith в обработчиках (НТ-10).
  app.setValidatorCompiler(() => () => true);

  app.register(cors);
  // НТ-13: заголовки безопасности через @fastify/helmet; CSP отключён
  // глобально, чтобы не ломать Swagger UI, и выставляется только на API.
  app.register(helmet, {
    contentSecurityPolicy: false,
    frameguard: { action: "deny" },
  });
  app.addHook("onSend", (request, reply, _payload, done) => {
    if (!request.url.startsWith("/docs")) {
      reply.header("content-security-policy", "default-src 'none'");
    }
    done();
  });

  app.register(swagger, {
    openapi: {
      info: {
        title: "Subscription Manager API (Fastify)",
        version: "1.0.0",
        description:
          "API управления подписками: регистрация/авторизация (JWT), CRUD подписок, аналитика расходов.",
      },
      components: {
        securitySchemes: {
          bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
        },
      },
    },
  });
  app.register(swaggerUi, { routePrefix: "/docs" });

  // НТ-8/НТ-9: JWT через @fastify/jwt, секрет из env, срок жизни 24 часа.
  app.register(jwt, { secret: jwtSecret, sign: { expiresIn: "24h" } });

  // НТ-11: единый формат ошибок { status, message }, без стектрейсов и деталей БД.
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      return reply.status(error.status).send(error.toJSON());
    }
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 400) {
      // невалидный JSON и прочие ошибки парсинга тела
      return reply
        .status(400)
        .send({ status: 400, message: "Ошибка валидации входных данных." });
    }
    if (statusCode === 429) {
      // превышен лимит запросов (@fastify/rate-limit)
      return reply
        .status(429)
        .send({ status: 429, message: "Слишком много запросов, повторите позже." });
    }
    reply.status(500).send({ status: 500, message: "Внутренняя ошибка сервера." });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({ status: 404, message: "Маршрут не найден." }),
  );

  // НТ-16: health-check.
  app.get("/health", () => ({ status: "ok" as const }));

  app.register(
    authRoutes({
      authService,
      rateLimit: deps.rateLimit ?? { max: 20, timeWindow: 60_000 },
    }),
    { prefix: "/auth" },
  );
  app.register(subscriptionRoutes({ subscriptionService }), { prefix: "/subscriptions" });
  app.register(analyticsRoutes({ analyticsService }), { prefix: "/analytics" });

  return app;
}

export type App = FastifyInstance;
