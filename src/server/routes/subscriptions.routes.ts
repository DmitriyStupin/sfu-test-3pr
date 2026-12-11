import type { FastifyPluginAsync } from "fastify";
import type { SubscriptionService } from "../services/subscription-service";
import {
  createSubscriptionBodySchema,
  idParamsSchema,
  listSubscriptionsQuerySchema,
  toSubscriptionResponse,
  upcomingQuerySchema,
  updateSubscriptionBodySchema,
} from "../models/subscription.model";
import { authenticate } from "./auth-guard";
import { doc, parseWith } from "./validate";

export interface SubscriptionRoutesDeps {
  subscriptionService: SubscriptionService;
}

export function subscriptionRoutes({
  subscriptionService,
}: SubscriptionRoutesDeps): FastifyPluginAsync {
  return async (app) => {
    app.addHook("preHandler", authenticate);

    app.post(
      "/",
      { schema: { body: doc(createSubscriptionBodySchema) } },
      async (request, reply) => {
        const body = parseWith(createSubscriptionBodySchema, request.body);
        reply.status(201);
        return toSubscriptionResponse(await subscriptionService.create(request.userId, body));
      },
    );

    app.get(
      "/",
      { schema: { querystring: doc(listSubscriptionsQuerySchema) } },
      async (request) => {
        const query = parseWith(listSubscriptionsQuerySchema, request.query);
        const subs = await subscriptionService.list(request.userId, {
          category: query.category,
          isActive: query.isActive === undefined ? undefined : query.isActive === "true",
        });
        return subs.map(toSubscriptionResponse);
      },
    );

    // ФТ-14: Fastify (find-my-way) сам приоритезирует статический сегмент
    // "upcoming" над параметрическим ":id", порядок объявления не важен.
    app.get(
      "/upcoming",
      { schema: { querystring: doc(upcomingQuerySchema) } },
      async (request) => {
        const query = parseWith(upcomingQuerySchema, request.query);
        const subs = await subscriptionService.upcoming(request.userId, query.days);
        return subs.map(toSubscriptionResponse);
      },
    );

    app.get("/:id", { schema: { params: doc(idParamsSchema) } }, async (request) => {
      const params = parseWith(idParamsSchema, request.params);
      return toSubscriptionResponse(await subscriptionService.getById(request.userId, params.id));
    });

    app.patch(
      "/:id",
      { schema: { params: doc(idParamsSchema), body: doc(updateSubscriptionBodySchema) } },
      async (request) => {
        const params = parseWith(idParamsSchema, request.params);
        const body = parseWith(updateSubscriptionBodySchema, request.body);
        return toSubscriptionResponse(
          await subscriptionService.update(request.userId, params.id, body),
        );
      },
    );

    app.delete("/:id", { schema: { params: doc(idParamsSchema) } }, async (request, reply) => {
      const params = parseWith(idParamsSchema, request.params);
      await subscriptionService.remove(request.userId, params.id);
      return reply.status(204).send();
    });
  };
}
