import { z } from "zod";
import type { schema } from "../db";

export type DbSubscription = typeof schema.subscriptions.$inferSelect;

export const billingCycleSchema = z.enum(["monthly", "yearly"]);

const subscriptionFields = {
  name: z.string().min(1).max(100),
  amount: z.number().positive(),
  currency: z.string().length(3),
  billingCycle: billingCycleSchema,
  /** Корректная ISO-дата YYYY-MM-DD, включая проверку реальности даты (ФТ-9). */
  nextBillingDate: z.iso.date(),
  category: z.string().min(1).max(50),
  isActive: z.boolean(),
};

// Значения по умолчанию — только при создании; при частичном обновлении
// (PATCH) отсутствующие поля не должны подменяться дефолтами.
export const createSubscriptionBodySchema = z.object({
  ...subscriptionFields,
  currency: subscriptionFields.currency.default("RUB"),
  category: subscriptionFields.category.default("other"),
  isActive: subscriptionFields.isActive.default(true),
});

export const updateSubscriptionBodySchema = z.object(subscriptionFields).partial();

export const listSubscriptionsQuerySchema = z.object({
  category: z.string().min(1).optional(),
  isActive: z.enum(["true", "false"]).optional(),
});

export const upcomingQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(3),
});

export const idParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export function toSubscriptionResponse(sub: DbSubscription) {
  return {
    id: sub.id,
    userId: sub.userId,
    name: sub.name,
    amount: sub.amount,
    currency: sub.currency,
    billingCycle: sub.billingCycle,
    nextBillingDate: sub.nextBillingDate,
    category: sub.category,
    isActive: sub.isActive,
    createdAt: sub.createdAt.toISOString(),
  };
}
