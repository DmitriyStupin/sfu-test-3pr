import type { HTTPMethods } from "fastify";
import type { OutgoingHttpHeaders } from "node:http";
import { buildApp, type App, type AppDeps } from "../src/server/app";
import { createDb, migrateDb, type Db } from "../src/server/db";

export async function createTestDb(): Promise<Db> {
  const db = createDb(":memory:");
  await migrateDb(db);
  return db;
}

export async function createTestApp(
  overrides: Partial<AppDeps> = {},
): Promise<{ app: App; db: Db }> {
  const db = await createTestDb();
  const app = buildApp({
    db,
    jwtSecret: "test-secret",
    rateLimit: { max: 10_000, timeWindow: 60_000 },
    ...overrides,
  });
  await app.ready();
  return { app, db };
}

export interface ApiResult {
  status: number;
  body: any;
  headers: OutgoingHttpHeaders;
}

export async function api(
  app: App,
  method: HTTPMethods,
  path: string,
  opts: { body?: unknown; token?: string; rawBody?: string } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  const payload =
    opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);
  if (payload !== undefined) headers["content-type"] = "application/json";
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;

  const res = await app.inject({ method, url: path, headers, payload });
  let body: any = null;
  try {
    body = JSON.parse(res.payload);
  } catch {
    // пустое тело (204) — оставляем null
  }
  return { status: res.statusCode, body, headers: res.headers };
}

export const VALID_SUBSCRIPTION = {
  name: "Netflix",
  amount: 799,
  billingCycle: "monthly" as const,
  nextBillingDate: "2026-06-15",
  category: "entertainment",
};

export async function registerUser(
  app: App,
  username = "user1",
  password = "secret123",
): Promise<{ token: string; userId: number }> {
  const res = await api(app, "POST", "/auth/register", { body: { username, password } });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return { token: res.body.token, userId: res.body.user.id };
}
