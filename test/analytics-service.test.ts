import { beforeEach, describe, expect, test } from "vitest";
import type { Db } from "../src/server/db";
import {
  AnalyticsService,
  monthlyCostOf,
  yearlyCostOf,
} from "../src/server/services/analytics-service";
import {
  SubscriptionService,
  type CreateSubscriptionInput,
} from "../src/server/services/subscription-service";
import { AuthService } from "../src/server/services/auth-service";
import { createTestDb } from "./helpers";

function input(overrides: Partial<CreateSubscriptionInput> = {}): CreateSubscriptionInput {
  return {
    name: "Sub",
    amount: 100,
    currency: "RUB",
    billingCycle: "monthly",
    nextBillingDate: "2026-06-15",
    category: "other",
    isActive: true,
    ...overrides,
  };
}

describe("приведение стоимости (ФТ-15)", () => {
  test("monthly: amount в месяц, amount*12 в год", () => {
    const sub = { amount: 100, billingCycle: "monthly" as const };
    expect(monthlyCostOf(sub)).toBe(100);
    expect(yearlyCostOf(sub)).toBe(1200);
  });

  test("yearly: amount/12 в месяц, amount в год", () => {
    const sub = { amount: 1200, billingCycle: "yearly" as const };
    expect(monthlyCostOf(sub)).toBe(100);
    expect(yearlyCostOf(sub)).toBe(1200);
  });
});

describe("AnalyticsService.summary (ФТ-15…ФТ-17)", () => {
  let db: Db;
  let analytics: AnalyticsService;
  let subscriptions: SubscriptionService;
  let userId: number;
  let otherUserId: number;

  beforeEach(async () => {
    db = await createTestDb();
    analytics = new AnalyticsService(db);
    subscriptions = new SubscriptionService(db);
    const auth = new AuthService(db);
    userId = (await auth.register({ username: "alice", password: "secret123" })).id;
    otherUserId = (await auth.register({ username: "bob", password: "secret123" })).id;
  });

  test("пустая сводка — нули и пустые разбивки", async () => {
    const summary = await analytics.summary(userId);
    expect(summary).toEqual({
      monthlyTotal: 0,
      yearlyTotal: 0,
      byCategory: {},
      bySubscription: [],
    });
  });

  test("monthlyTotal и yearlyTotal приводят monthly и yearly подписки", async () => {
    await subscriptions.create(userId, input({ name: "M", amount: 100, billingCycle: "monthly" }));
    await subscriptions.create(userId, input({ name: "Y", amount: 1200, billingCycle: "yearly" }));

    const summary = await analytics.summary(userId);
    expect(summary.monthlyTotal).toBe(200);
    expect(summary.yearlyTotal).toBe(2400);
  });

  test("byCategory суммирует месячные стоимости по категориям", async () => {
    await subscriptions.create(userId, input({ amount: 100, category: "work" }));
    await subscriptions.create(
      userId,
      input({ amount: 1200, billingCycle: "yearly", category: "work" }),
    );
    await subscriptions.create(userId, input({ amount: 50, category: "fun" }));

    const summary = await analytics.summary(userId);
    expect(summary.byCategory).toEqual({ work: 200, fun: 50 });
  });

  test("bySubscription содержит разбивку с приведённой месячной стоимостью", async () => {
    await subscriptions.create(
      userId,
      input({ name: "Y", amount: 1000, billingCycle: "yearly" }),
    );

    const summary = await analytics.summary(userId);
    expect(summary.bySubscription).toHaveLength(1);
    expect(summary.bySubscription[0]).toMatchObject({
      name: "Y",
      amount: 1000,
      currency: "RUB",
      billingCycle: "yearly",
      monthlyCost: 83.33, // 1000 / 12, округлено до копеек
    });
  });

  test("неактивные подписки не участвуют в расчёте (ФТ-16)", async () => {
    await subscriptions.create(userId, input({ name: "Active", amount: 100 }));
    await subscriptions.create(userId, input({ name: "Paused", amount: 500, isActive: false }));

    const summary = await analytics.summary(userId);
    expect(summary.monthlyTotal).toBe(100);
    expect(summary.bySubscription.map((s) => s.name)).toEqual(["Active"]);
  });

  test("данные других пользователей не попадают в сводку (ФТ-17)", async () => {
    await subscriptions.create(otherUserId, input({ name: "Foreign", amount: 999 }));
    const summary = await analytics.summary(userId);
    expect(summary.monthlyTotal).toBe(0);
    expect(summary.bySubscription).toEqual([]);
  });
});
