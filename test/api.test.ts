import { describe, expect, test } from "vitest";
import type { App } from "../src/server/app";
import { api, createTestApp, registerUser, VALID_SUBSCRIPTION } from "./helpers";

// КТ-3: сквозной сценарий; КТ-4: ключевые ошибки.
// Тесты идут через app.inject — реальный HTTP-конвейер Fastify без сети.

describe("API: инфраструктура", () => {
  test("GET /health → 200 (НТ-16)", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "GET", "/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  test("GET /docs/json → OpenAPI-спецификация (НТ-5)", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "GET", "/docs/json");
    expect(res.status).toBe(200);
    expect(res.body.info.title).toMatch(/Subscription Manager API/);
  });

  test("security headers на API-ответах (НТ-13)", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "GET", "/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
  });

  test("неизвестный маршрут → 404 в едином формате (НТ-11)", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "GET", "/no-such-route");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ status: 404, message: "Маршрут не найден." });
  });

  test("невалидный JSON → 400, без стектрейса (НТ-11)", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "POST", "/auth/register", { rawBody: "{oops" });
    expect(res.status).toBe(400);
    expect(res.body.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at |node_modules|\.ts:\d/);
  });

  test("rate limiting на /auth/* (НТ-12)", async () => {
    const { app } = await createTestApp({ rateLimit: { max: 2, timeWindow: 60_000 } });
    await api(app, "POST", "/auth/login", { body: { username: "a", password: "b12345678" } });
    await api(app, "POST", "/auth/login", { body: { username: "a", password: "b12345678" } });
    const third = await api(app, "POST", "/auth/login", {
      body: { username: "a", password: "b12345678" },
    });
    expect(third.status).toBe(429);
    expect(third.body).toMatchObject({ status: 429, message: expect.any(String) });
    // лимит не распространяется на /health
    expect((await api(app, "GET", "/health")).status).toBe(200);
  });
});

describe("API: auth", () => {
  test("ФТ-1: регистрация возвращает пользователя без пароля и хэша + JWT", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "POST", "/auth/register", {
      body: { username: "alice", password: "secret123", name: "Alice" },
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ username: "alice", name: "Alice" });
    expect(res.body.user).not.toHaveProperty("password");
    expect(res.body.user).not.toHaveProperty("passwordHash");
    expect(typeof res.body.token).toBe("string");
  });

  test("КТ-4 / ФТ-2: дубликат username → 409", async () => {
    const { app } = await createTestApp();
    await registerUser(app, "alice");
    const res = await api(app, "POST", "/auth/register", {
      body: { username: "alice", password: "secret123" },
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ status: 409, message: expect.any(String) });
  });

  test("ФТ-3: слабый пароль → 400 с описанием причины", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "POST", "/auth/register", {
      body: { username: "alice", password: "12345678" },
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/букву/);
  });

  test("КТ-4 / НТ-10: невалидные данные → 400 с описанием проблемных полей", async () => {
    const { app } = await createTestApp();
    const res = await api(app, "POST", "/auth/register", {
      body: { username: "", password: "x" },
    });
    expect(res.status).toBe(400);
    expect(res.body.status).toBe(400);
    expect(res.body.details).toBeDefined();
  });

  test("ФТ-4, ФТ-5: логин; неверные данные → 401 с одинаковым сообщением", async () => {
    const { app } = await createTestApp();
    await registerUser(app, "alice");

    const ok = await api(app, "POST", "/auth/login", {
      body: { username: "alice", password: "secret123" },
    });
    expect(ok.status).toBe(200);
    expect(typeof ok.body.token).toBe("string");

    const wrongPassword = await api(app, "POST", "/auth/login", {
      body: { username: "alice", password: "wrong1234" },
    });
    const noUser = await api(app, "POST", "/auth/login", {
      body: { username: "nobody", password: "secret123" },
    });
    expect(wrongPassword.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(wrongPassword.body.message).toBe(noUser.body.message);
  });

  test("ФТ-6…ФТ-8: профиль, обновление, удаление аккаунта", async () => {
    const { app } = await createTestApp();
    const { token } = await registerUser(app, "alice");

    const me = await api(app, "GET", "/auth/me", { token });
    expect(me.status).toBe(200);
    expect(me.body.username).toBe("alice");

    const updated = await api(app, "PATCH", "/auth/me", {
      body: { name: "Alice C." },
      token,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe("Alice C.");

    const removed = await api(app, "DELETE", "/auth/me", { token });
    expect(removed.status).toBe(204);

    const afterDelete = await api(app, "POST", "/auth/login", {
      body: { username: "alice", password: "secret123" },
    });
    expect(afterDelete.status).toBe(401);
  });

  test("ФТ-7: смена username на занятый → 409", async () => {
    const { app } = await createTestApp();
    await registerUser(app, "alice");
    const { token } = await registerUser(app, "bob");
    const res = await api(app, "PATCH", "/auth/me", { body: { username: "alice" }, token });
    expect(res.status).toBe(409);
  });

  test("КТ-4: защищённые маршруты без токена и с мусорным токеном → 401", async () => {
    const { app } = await createTestApp();
    expect((await api(app, "GET", "/auth/me")).status).toBe(401);
    expect((await api(app, "GET", "/subscriptions")).status).toBe(401);
    expect((await api(app, "GET", "/analytics/summary")).status).toBe(401);
    const badToken = await api(app, "GET", "/subscriptions", { token: "not-a-jwt" });
    expect(badToken.status).toBe(401);
  });

  test("токен с нечисловым sub → 401", async () => {
    const { app } = await createTestApp();
    const badToken = app.jwt.sign({ sub: "not-a-number" });
    const res = await api(app, "GET", "/auth/me", { token: badToken });
    expect(res.status).toBe(401);
  });
});

describe("API: subscriptions", () => {
  async function setup(): Promise<{ app: App; token: string }> {
    const { app } = await createTestApp({ now: () => new Date("2026-06-15T12:00:00Z") });
    const { token } = await registerUser(app, "alice");
    return { app, token };
  }

  test("ФТ-9: создание с дефолтами currency/category/isActive", async () => {
    const { app, token } = await setup();
    const res = await api(app, "POST", "/subscriptions", {
      body: {
        name: "Netflix",
        amount: 799,
        billingCycle: "monthly",
        nextBillingDate: "2026-06-15",
      },
      token,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: "Netflix",
      currency: "RUB",
      category: "other",
      isActive: true,
    });
  });

  test("ФТ-9: ошибки валидации → 400", async () => {
    const { app, token } = await setup();
    const cases = [
      { ...VALID_SUBSCRIPTION, name: "" }, // пустое название
      { ...VALID_SUBSCRIPTION, amount: -1 }, // отрицательная сумма
      { ...VALID_SUBSCRIPTION, billingCycle: "weekly" }, // неверный цикл
      { ...VALID_SUBSCRIPTION, nextBillingDate: "2026-13-40" }, // несуществующая дата
      { ...VALID_SUBSCRIPTION, nextBillingDate: "15.06.2026" }, // не ISO-формат
    ];
    for (const body of cases) {
      const res = await api(app, "POST", "/subscriptions", { body, token });
      expect(res.status).toBe(400);
      expect(res.body.status).toBe(400);
    }
  });

  test("ФТ-10: фильтры по category и isActive", async () => {
    const { app, token } = await setup();
    await api(app, "POST", "/subscriptions", {
      body: { ...VALID_SUBSCRIPTION, name: "A", category: "work" },
      token,
    });
    await api(app, "POST", "/subscriptions", {
      body: { ...VALID_SUBSCRIPTION, name: "B", category: "fun", isActive: false },
      token,
    });

    const all = await api(app, "GET", "/subscriptions", { token });
    expect(all.body).toHaveLength(2);

    const work = await api(app, "GET", "/subscriptions?category=work", { token });
    expect(work.body.map((s: any) => s.name)).toEqual(["A"]);

    const inactive = await api(app, "GET", "/subscriptions?isActive=false", { token });
    expect(inactive.body.map((s: any) => s.name)).toEqual(["B"]);
  });

  test("ФТ-11…ФТ-13: получение, обновление, удаление; чужая → 404 (КТ-4)", async () => {
    const { app, token } = await setup();
    const created = await api(app, "POST", "/subscriptions", {
      body: VALID_SUBSCRIPTION,
      token,
    });
    const id = created.body.id;

    expect((await api(app, "GET", `/subscriptions/${id}`, { token })).status).toBe(200);

    const patched = await api(app, "PATCH", `/subscriptions/${id}`, {
      body: { amount: 899 },
      token,
    });
    expect(patched.status).toBe(200);
    expect(patched.body.amount).toBe(899);
    expect(patched.body.name).toBe("Netflix");

    const { token: otherToken } = await registerUser(app, "bob");
    expect((await api(app, "GET", `/subscriptions/${id}`, { token: otherToken })).status).toBe(404);
    expect(
      (await api(app, "PATCH", `/subscriptions/${id}`, { body: { amount: 1 }, token: otherToken }))
        .status,
    ).toBe(404);
    expect((await api(app, "DELETE", `/subscriptions/${id}`, { token: otherToken })).status).toBe(
      404,
    );

    expect((await api(app, "DELETE", `/subscriptions/${id}`, { token })).status).toBe(204);
    expect((await api(app, "GET", `/subscriptions/${id}`, { token })).status).toBe(404);
  });

  test("ФТ-14: /subscriptions/upcoming не трактуется как :id и фильтрует по датам", async () => {
    const { app, token } = await setup();
    await api(app, "POST", "/subscriptions", {
      body: { ...VALID_SUBSCRIPTION, name: "Soon", nextBillingDate: "2026-06-17" },
      token,
    });
    await api(app, "POST", "/subscriptions", {
      body: { ...VALID_SUBSCRIPTION, name: "Late", nextBillingDate: "2026-07-30" },
      token,
    });

    const res = await api(app, "GET", "/subscriptions/upcoming?days=3", { token });
    expect(res.status).toBe(200);
    expect(res.body.map((s: any) => s.name)).toEqual(["Soon"]);

    const wide = await api(app, "GET", "/subscriptions/upcoming?days=60", { token });
    expect(wide.body).toHaveLength(2);

    // нечисловой days → 400
    expect((await api(app, "GET", "/subscriptions/upcoming?days=abc", { token })).status).toBe(
      400,
    );
  });
});

describe("API: analytics", () => {
  test("КТ-3 / ФТ-15…17: регистрация → логин → подписка → сводка", async () => {
    const { app } = await createTestApp();

    const register = await api(app, "POST", "/auth/register", {
      body: { username: "alice", password: "secret123" },
    });
    expect(register.status).toBe(201);

    const login = await api(app, "POST", "/auth/login", {
      body: { username: "alice", password: "secret123" },
    });
    const token = login.body.token;

    await api(app, "POST", "/subscriptions", {
      body: { ...VALID_SUBSCRIPTION, name: "Monthly", amount: 300 },
      token,
    });
    await api(app, "POST", "/subscriptions", {
      body: { ...VALID_SUBSCRIPTION, name: "Yearly", amount: 1200, billingCycle: "yearly" },
      token,
    });
    await api(app, "POST", "/subscriptions", {
      body: { ...VALID_SUBSCRIPTION, name: "Paused", amount: 999, isActive: false },
      token,
    });

    const summary = await api(app, "GET", "/analytics/summary", { token });
    expect(summary.status).toBe(200);
    expect(summary.body.monthlyTotal).toBe(400); // 300 + 1200/12
    expect(summary.body.yearlyTotal).toBe(4800); // 300*12 + 1200
    expect(summary.body.bySubscription).toHaveLength(2); // Paused не учитывается
  });
});
