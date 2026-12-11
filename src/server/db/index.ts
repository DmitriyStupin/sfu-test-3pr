import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";

export { schema };

export type Db = ReturnType<typeof createDb>;

/** НТ-3: SQLite через Drizzle ORM, без отдельного сервера БД. */
export function createDb(url: string) {
  return drizzle(url);
}

/** Применяет миграции из ./drizzle (генерируются `pnpm db:generate`). */
export function migrateDb(db: Db) {
  const migrationsFolder = fileURLToPath(new URL("../../../drizzle", import.meta.url));
  return migrate(db, { migrationsFolder });
}
