import { and, eq } from "drizzle-orm";
import { schema, type Db } from "../db";
import type { DbSubscription } from "../models/subscription.model";

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Приведённая к месяцу стоимость подписки (ФТ-15). */
export function monthlyCostOf(sub: Pick<DbSubscription, "amount" | "billingCycle">): number {
  return sub.billingCycle === "monthly" ? sub.amount : sub.amount / 12;
}

/** Приведённая к году стоимость подписки (ФТ-15). */
export function yearlyCostOf(sub: Pick<DbSubscription, "amount" | "billingCycle">): number {
  return sub.billingCycle === "monthly" ? sub.amount * 12 : sub.amount;
}

export class AnalyticsService {
  constructor(private readonly db: Db) {}

  /**
   * ФТ-15…ФТ-17: сводка только по активным подпискам текущего пользователя.
   */
  async summary(userId: number) {
    const subs = await this.db
      .select()
      .from(schema.subscriptions)
      .where(
        and(eq(schema.subscriptions.userId, userId), eq(schema.subscriptions.isActive, true)),
      );

    let monthlyTotal = 0;
    let yearlyTotal = 0;
    const byCategory: Record<string, number> = {};
    const bySubscription = subs.map((sub) => {
      const monthly = monthlyCostOf(sub);
      monthlyTotal += monthly;
      yearlyTotal += yearlyCostOf(sub);
      byCategory[sub.category] = round2((byCategory[sub.category] ?? 0) + monthly);
      return {
        id: sub.id,
        name: sub.name,
        amount: sub.amount,
        currency: sub.currency,
        billingCycle: sub.billingCycle,
        monthlyCost: round2(monthly),
      };
    });

    return {
      monthlyTotal: round2(monthlyTotal),
      yearlyTotal: round2(yearlyTotal),
      byCategory,
      bySubscription,
    };
  }
}
