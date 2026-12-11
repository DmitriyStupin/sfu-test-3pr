import type { FastifyPluginAsync } from "fastify";
import type { AnalyticsService } from "../services/analytics-service";
import { authenticate } from "./auth-guard";

export interface AnalyticsRoutesDeps {
  analyticsService: AnalyticsService;
}

export function analyticsRoutes({ analyticsService }: AnalyticsRoutesDeps): FastifyPluginAsync {
  return async (app) => {
    app.addHook("preHandler", authenticate);
    app.get("/summary", async (request) => analyticsService.summary(request.userId));
  };
}
