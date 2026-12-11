# Лабораторная работа 3 — сервис управления подписками

Бэкенд REST API по требованиям `../2/docs/ANSWER-PART-2.md`:
регистрация/авторизация (JWT), CRUD подписок, аналитика расходов.

**Стек:** Node.js + TypeScript (ESM, запуск через `tsx`), Fastify 5
(`@fastify/jwt`, `@fastify/swagger` + `@fastify/swagger-ui`, `@fastify/cors`,
`@fastify/helmet`, `@fastify/rate-limit`), SQLite через Drizzle ORM
(`@libsql/client`), argon2, zod, Vitest, pnpm.

## Установка и запуск

```sh
pnpm install
cp .env.example .env   # задайте JWT_SECRET
pnpm start             # миграции применяются автоматически при старте
```

Сервер: http://localhost:3000, интерактивная документация API: http://localhost:3000/docs

## Команды

| Команда                 | Назначение                                            |
| ----------------------- | ----------------------------------------------------- |
| `pnpm dev`              | запуск с перезагрузкой (tsx watch)                    |
| `pnpm start`            | запуск сервера                                        |
| `pnpm test`             | все тесты (vitest, одна команда)                      |
| `pnpm coverage`         | тесты + отчёт о покрытии (пороги 90/80)               |
| `pnpm typecheck`        | проверка типов (tsc --noEmit)                         |
| `pnpm db:generate`      | сгенерировать миграции по схеме                       |
| `pnpm db:push`          | применить схему к БД без миграций                     |
| `bash scripts/smoke.sh` | смоук-тесты curl по всем ФТ (нужен запущенный сервер) |

## Примеры запросов (curl)

```sh
BASE=http://localhost:3000

# Регистрация → 201 { user, token }
curl -X POST $BASE/auth/register -H 'content-type: application/json' \
  -d '{"username":"alice","password":"secret123","name":"Alice"}'

# Логин → { token }
TOKEN=$(curl -s -X POST $BASE/auth/login -H 'content-type: application/json' \
  -d '{"username":"alice","password":"secret123"}' | jq -r .token)

# Создать подписку → 201
curl -X POST $BASE/subscriptions -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"name":"Netflix","amount":799,"billingCycle":"monthly","nextBillingDate":"2026-06-15","category":"entertainment"}'

# Список с фильтрами
curl "$BASE/subscriptions?category=work&isActive=true" -H "authorization: Bearer $TOKEN"

# Ближайшие списания (по умолчанию 3 дня)
curl "$BASE/subscriptions/upcoming?days=7" -H "authorization: Bearer $TOKEN"

# Аналитика расходов
curl $BASE/analytics/summary -H "authorization: Bearer $TOKEN"
```

## Структура

```
src/server/
  db/         схема Drizzle и подключение (SQLite), миграции в ./drizzle
  models/     zod-схемы запросов и мапперы ответов (без пароля/хэша)
  services/   бизнес-логика (auth, подписки, аналитика) — без HTTP
  routes/     контроллеры Fastify (тонкие, только HTTP + валидация)
  app.ts      сборка приложения (createApp — зависимости инжектируются)
  index.ts    точка входа (миграции + listen)
test/         юнит-тесты сервисов + API-тесты через app.handle
scripts/      smoke.sh — ручные смоук-тесты curl
```
