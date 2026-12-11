// Точка входа: применение миграций и запуск HTTP-сервера (Fastify).

import { buildApp } from "./app";
import { createDb, migrateDb } from "./db";
import { env } from "./env";

const db = createDb(env.DATABASE_URL);
await migrateDb(db);

const app = buildApp({ db, jwtSecret: env.JWT_SECRET });
await app.listen({ port: env.PORT });

console.log(`Subscription Manager API (Fastify) listening on http://localhost:${env.PORT}`);
console.log(`OpenAPI docs: http://localhost:${env.PORT}/docs`);
