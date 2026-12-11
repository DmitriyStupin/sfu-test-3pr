import { beforeEach, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { schema, type Db } from "../src/server/db";
import { HttpError } from "../src/server/errors";
import { AuthService, validatePasswordPolicy } from "../src/server/services/auth-service";
import { createTestDb } from "./helpers";

describe("validatePasswordPolicy (ФТ-3)", () => {
  test("принимает пароль с буквами и цифрами от 8 символов", () => {
    expect(validatePasswordPolicy("abcd1234")).toBeNull();
    expect(validatePasswordPolicy("пароль123")).toBeNull();
  });

  test("отклоняет короткий пароль", () => {
    expect(validatePasswordPolicy("ab12")).toMatch(/8 символов/);
    expect(validatePasswordPolicy("abcde12")).toMatch(/8 символов/);
  });

  test("отклоняет пароль без букв", () => {
    expect(validatePasswordPolicy("12345678")).toMatch(/букву/);
  });

  test("отклоняет пароль без цифр", () => {
    expect(validatePasswordPolicy("abcdefgh")).toMatch(/цифру/);
  });
});

describe("AuthService", () => {
  let db: Db;
  let service: AuthService;

  beforeEach(async () => {
    db = await createTestDb();
    service = new AuthService(db);
  });

  describe("register (ФТ-1…ФТ-3)", () => {
    test("создаёт пользователя, пароль хранится только как argon2-хэш (НТ-7)", async () => {
      const user = await service.register({ username: "alice", password: "secret123", name: "Alice" });
      expect(user.id).toBeGreaterThan(0);
      expect(user.username).toBe("alice");
      expect(user.name).toBe("Alice");
      expect(user.createdAt).toBeInstanceOf(Date);
      expect(user.passwordHash).toMatch(/^\$argon2/);
      expect(user.passwordHash).not.toContain("secret123");
    });

    test("name опционально — по умолчанию null", async () => {
      const user = await service.register({ username: "alice", password: "secret123" });
      expect(user.name).toBeNull();
    });

    test("слабый пароль → 400 BAD_REQUEST", async () => {
      await expect(
        service.register({ username: "alice", password: "short" }),
      ).rejects.toMatchObject({ status: 400 });
      // пользователь не создан
      expect(await service.findByUsername("alice")).toBeUndefined();
    });

    test("дубликат username → 409 CONFLICT (ФТ-2)", async () => {
      await service.register({ username: "alice", password: "secret123" });
      await expect(
        service.register({ username: "alice", password: "other1234" }),
      ).rejects.toMatchObject({ status: 409 });
    });

    test("ТН-3: гонка двух регистраций с одним username отсекается unique-индексом", async () => {
      const results = await Promise.allSettled([
        service.register({ username: "alice", password: "secret123" }),
        service.register({ username: "alice", password: "secret123" }),
      ]);
      const statuses = results.map((r) =>
        r.status === "fulfilled" ? 201 : (r.reason as HttpError).status,
      );
      expect(statuses).toContain(201);
      expect(statuses).toContain(409);
      // создан ровно один пользователь
      expect((await db.select().from(schema.users)).length).toBe(1);
    });
  });

  describe("login (ФТ-4, ФТ-5)", () => {
    beforeEach(async () => {
      await service.register({ username: "alice", password: "secret123" });
    });

    test("успешный вход возвращает пользователя", async () => {
      const user = await service.login("alice", "secret123");
      expect(user.username).toBe("alice");
    });

    test("неверный пароль и несуществующий пользователь → одинаковая 401", async () => {
      const catchError = (p: Promise<unknown>) =>
        p.then(
          () => {
            throw new Error("ожидалась ошибка 401");
          },
          (e) => e as HttpError,
        );
      const wrongPassword = await catchError(service.login("alice", "wrong1234"));
      const noUser = await catchError(service.login("nobody", "secret123"));
      expect(wrongPassword).toMatchObject({ status: 401 });
      expect(noUser).toMatchObject({ status: 401 });
      expect(wrongPassword.message).toBe(noUser.message);
    });
  });

  describe("profile (ФТ-6, ФТ-7)", () => {
    test("getProfile возвращает пользователя, для удалённого id → 401", async () => {
      const user = await service.register({ username: "alice", password: "secret123" });
      expect((await service.getProfile(user.id)).username).toBe("alice");
      await expect(service.getProfile(9999)).rejects.toMatchObject({ status: 401 });
    });

    test("обновление name", async () => {
      const user = await service.register({ username: "alice", password: "secret123" });
      const updated = await service.updateProfile(user.id, { name: "Alice Cooper" });
      expect(updated.name).toBe("Alice Cooper");
      expect(updated.username).toBe("alice");
    });

    test("обновление username на свободный и на тот же самый", async () => {
      const user = await service.register({ username: "alice", password: "secret123" });
      const renamed = await service.updateProfile(user.id, { username: "alice2" });
      expect(renamed.username).toBe("alice2");
      // повторная установка того же username — не конфликт
      const same = await service.updateProfile(user.id, { username: "alice2" });
      expect(same.username).toBe("alice2");
    });

    test("обновление username на занятый → 409", async () => {
      await service.register({ username: "bob", password: "secret123" });
      const alice = await service.register({ username: "alice", password: "secret123" });
      await expect(
        service.updateProfile(alice.id, { username: "bob" }),
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe("deleteAccount (ФТ-8, ТН-1)", () => {
    test("удаляет пользователя вместе с подписками", async () => {
      const user = await service.register({ username: "alice", password: "secret123" });
      await db.insert(schema.subscriptions).values({
        userId: user.id,
        name: "Netflix",
        amount: 799,
        currency: "RUB",
        billingCycle: "monthly",
        nextBillingDate: "2026-06-15",
        category: "entertainment",
        isActive: true,
        createdAt: new Date(),
      });

      await service.deleteAccount(user.id);

      expect(await service.findById(user.id)).toBeUndefined();
      const subs = await db
        .select()
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.userId, user.id));
      expect(subs).toHaveLength(0);
    });

    test("несуществующий пользователь → 401, ничего не удаляется", async () => {
      await expect(service.deleteAccount(9999)).rejects.toMatchObject({ status: 401 });
    });
  });
});
