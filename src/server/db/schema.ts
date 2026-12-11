import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Модель данных 3.1: username уникален на уровне БД (ТН-3),
// пароль хранится только в виде хэша (НТ-7).
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Модель данных 3.2: подписка принадлежит пользователю (FK),
// удаление пользователя каскадно удаляет подписки (ФТ-8, ТН-1).
export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amount: real("amount").notNull(),
    currency: text("currency").notNull().default("RUB"),
    billingCycle: text("billing_cycle", { enum: ["monthly", "yearly"] }).notNull(),
    /** Дата следующего списания, ISO-строка YYYY-MM-DD (лексикографически сравнима). */
    nextBillingDate: text("next_billing_date").notNull(),
    category: text("category").notNull().default("other"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("subscriptions_user_id_idx").on(t.userId)],
);
