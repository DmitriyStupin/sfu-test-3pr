import { beforeEach, describe, expect, test } from "vitest";
import type { Db } from "../src/server/db";
import {
  addDays,
  SubscriptionService,
  toISODate,
  type CreateSubscriptionInput,
} from "../src/server/services/subscription-service";
import { AuthService } from "../src/server/services/auth-service";
import { createTestDb } from "./helpers";

const NOW = new Date("2026-06-15T12:00:00Z");

function input(overrides: Partial<CreateSubscriptionInput> = {}): CreateSubscriptionInput {
  return {
    name: "Netflix",
    amount: 799,
    currency: "RUB",
    billingCycle: "monthly",
    nextBillingDate: "2026-06-15",
    category: "entertainment",
    isActive: true,
    ...overrides,
  };
}

describe("утилиты дат", () => {
  test("toISODate возвращает YYYY-MM-DD", () => {
    expect(toISODate(NOW)).toBe("2026-06-15");
  });

  test("addDays прибавляет дни, в т.ч. через границу месяца", () => {
    expect(toISODate(addDays(NOW, 3))).toBe("2026-06-18");
    expect(toISODate(addDays(new Date("2026-01-30T00:00:00Z"), 3))).toBe("2026-02-02");
  });
});

describe("SubscriptionService", () => {
  let db: Db;
  let service: SubscriptionService;
  let userId: number;
  let otherUserId: number;

  beforeEach(async () => {
    db = await createTestDb();
    service = new SubscriptionService(db, () => NOW);
    const auth = new AuthService(db);
    userId = (await auth.register({ username: "alice", password: "secret123" })).id;
    otherUserId = (await auth.register({ username: "bob", password: "secret123" })).id;
  });

  describe("create / list (ФТ-9, ФТ-10)", () => {
    test("создание возвращает подписку с id", async () => {
      const sub = await service.create(userId, input());
      expect(sub.id).toBeGreaterThan(0);
      expect(sub.userId).toBe(userId);
      expect(sub.createdAt).toBeInstanceOf(Date);
    });

    test("список содержит только подписки текущего пользователя", async () => {
      await service.create(userId, input({ name: "Mine" }));
      await service.create(otherUserId, input({ name: "NotMine" }));
      const list = await service.list(userId);
      expect(list.map((s) => s.name)).toEqual(["Mine"]);
    });

    test("фильтр по category", async () => {
      await service.create(userId, input({ name: "A", category: "work" }));
      await service.create(userId, input({ name: "B", category: "other" }));
      const list = await service.list(userId, { category: "work" });
      expect(list.map((s) => s.name)).toEqual(["A"]);
    });

    test("фильтр по isActive", async () => {
      await service.create(userId, input({ name: "Active", isActive: true }));
      await service.create(userId, input({ name: "Paused", isActive: false }));
      expect((await service.list(userId, { isActive: true })).map((s) => s.name)).toEqual([
        "Active",
      ]);
      expect((await service.list(userId, { isActive: false })).map((s) => s.name)).toEqual([
        "Paused",
      ]);
    });
  });

  describe("getById / update / remove (ФТ-11…ФТ-13)", () => {
    test("чужая и несуществующая подписка → одинаковый 404", async () => {
      const own = await service.create(userId, input());
      const foreign = await service.create(otherUserId, input());

      expect((await service.getById(userId, own.id)).name).toBe("Netflix");
      await expect(service.getById(userId, foreign.id)).rejects.toMatchObject({
        status: 404,
      });
      await expect(service.getById(userId, 9999)).rejects.toMatchObject({ status: 404 });
    });

    test("частичное обновление меняет только указанные поля", async () => {
      const sub = await service.create(userId, input());
      const updated = await service.update(userId, sub.id, { name: "Netflix 4K" });
      expect(updated.name).toBe("Netflix 4K");
      expect(updated.amount).toBe(799);
      expect(updated.billingCycle).toBe("monthly");
    });

    test("обновление и удаление чужой подписки → 404", async () => {
      const foreign = await service.create(otherUserId, input());
      await expect(
        service.update(userId, foreign.id, { name: "hack" }),
      ).rejects.toMatchObject({ status: 404 });
      await expect(service.remove(userId, foreign.id)).rejects.toMatchObject({ status: 404 });
    });

    test("удаление своей подписки", async () => {
      const sub = await service.create(userId, input());
      await service.remove(userId, sub.id);
      await expect(service.getById(userId, sub.id)).rejects.toMatchObject({ status: 404 });
    });
  });

  describe("upcoming (ФТ-14)", () => {
    test("возвращает активные подписки со списанием от сегодня до сегодня+N включительно", async () => {
      await service.create(userId, input({ name: "Today", nextBillingDate: "2026-06-15" }));
      await service.create(userId, input({ name: "Edge", nextBillingDate: "2026-06-18" }));
      await service.create(userId, input({ name: "TooLate", nextBillingDate: "2026-06-19" }));
      await service.create(userId, input({ name: "Past", nextBillingDate: "2026-06-14" }));
      await service.create(
        userId,
        input({ name: "Inactive", nextBillingDate: "2026-06-16", isActive: false }),
      );
      await service.create(
        otherUserId,
        input({ name: "Foreign", nextBillingDate: "2026-06-16" }),
      );

      const names = (await service.upcoming(userId, 3)).map((s) => s.name);
      expect(names).toEqual(["Today", "Edge"]);
    });

    test("результат отсортирован по дате списания", async () => {
      await service.create(userId, input({ name: "Later", nextBillingDate: "2026-06-17" }));
      await service.create(userId, input({ name: "Sooner", nextBillingDate: "2026-06-16" }));
      const names = (await service.upcoming(userId, 3)).map((s) => s.name);
      expect(names).toEqual(["Sooner", "Later"]);
    });
  });
});
