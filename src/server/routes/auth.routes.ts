import type { FastifyPluginAsync } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type { AuthService } from "../services/auth-service";
import {
  loginBodySchema,
  registerBodySchema,
  toUserResponse,
  updateProfileBodySchema,
} from "../models/user.model";
import { authenticate } from "./auth-guard";
import { doc, parseWith } from "./validate";

export interface AuthRoutesDeps {
  authService: AuthService;
  /** НТ-12: лимит запросов на /auth/* с одного IP. */
  rateLimit: { max: number; timeWindow: number | string };
}

export function authRoutes({ authService, rateLimit: limit }: AuthRoutesDeps): FastifyPluginAsync {
  return async (app) => {
    // НТ-12: лимит применяется только к маршрутам этого скоупа (/auth/*).
    await app.register(rateLimit, {
      max: limit.max,
      timeWindow: limit.timeWindow,
    });

    app.post(
      "/register",
      { schema: { body: doc(registerBodySchema) } },
      async (request, reply) => {
        const body = parseWith(registerBodySchema, request.body);
        const user = await authService.register(body);
        reply.status(201);
        return { user: toUserResponse(user), token: app.jwt.sign({ sub: String(user.id) }) };
      },
    );

    app.post("/login", { schema: { body: doc(loginBodySchema) } }, async (request) => {
      const body = parseWith(loginBodySchema, request.body);
      const user = await authService.login(body.username, body.password);
      return { token: app.jwt.sign({ sub: String(user.id) }) };
    });

    // Защищённые маршруты профиля (ФТ-6…ФТ-8).
    await app.register(async (scoped) => {
      scoped.addHook("preHandler", authenticate);

      scoped.get("/me", async (request) =>
        toUserResponse(await authService.getProfile(request.userId)),
      );

      scoped.patch("/me", { schema: { body: doc(updateProfileBodySchema) } }, async (request) => {
        const body = parseWith(updateProfileBodySchema, request.body);
        return toUserResponse(await authService.updateProfile(request.userId, body));
      });

      scoped.delete("/me", async (request, reply) => {
        await authService.deleteAccount(request.userId);
        return reply.status(204).send();
      });
    });
  };
}
