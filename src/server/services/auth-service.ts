import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { schema, type Db } from "../db";
import { badRequest, conflict, unauthorized } from "../errors";
import type { DbUser } from "../models/user.model";

const INVALID_CREDENTIALS = "Неверное имя пользователя или пароль.";

/**
 * ФТ-3: минимум 8 символов, хотя бы одна буква и одна цифра.
 * Возвращает текст первой нарушенной проверки или null.
 */
export function validatePasswordPolicy(password: string): string | null {
  if (password.length < 8) return "Пароль должен содержать минимум 8 символов.";
  if (!/\p{L}/u.test(password)) return "Пароль должен содержать хотя бы одну букву.";
  if (!/\d/.test(password)) return "Пароль должен содержать хотя бы одну цифру.";
  return null;
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if (current.message.includes("UNIQUE constraint failed")) return true;
    current = current.cause;
  }
  return false;
}

export class AuthService {
  constructor(private readonly db: Db) {}

  async findByUsername(username: string): Promise<DbUser | undefined> {
    const rows = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.username, username))
      .limit(1);
    return rows[0];
  }

  async findById(id: number): Promise<DbUser | undefined> {
    const rows = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, id))
      .limit(1);
    return rows[0];
  }

  /** ФТ-1…ФТ-3: регистрация; пароль хранится только в виде argon2-хэша (НТ-7). */
  async register(input: { username: string; password: string; name?: string | undefined }) {
    const policyError = validatePasswordPolicy(input.password);
    if (policyError) throw badRequest(policyError);

    if (await this.findByUsername(input.username)) {
      throw conflict("Пользователь с таким именем уже существует.");
    }

    const passwordHash = await argon2.hash(input.password);
    try {
      const rows = await this.db
        .insert(schema.users)
        .values({ username: input.username, passwordHash, name: input.name ?? null })
        .returning();
      return rows[0]!;
    } catch (error) {
      // ТН-3: гонка двух регистраций отсекается unique-индексом на уровне БД.
      if (isUniqueViolation(error)) {
        throw conflict("Пользователь с таким именем уже существует.");
      }
      throw error;
    }
  }

  /** ФТ-4, ФТ-5: единая ошибка 401 без уточнения, какое именно поле неверно. */
  async login(username: string, password: string) {
    const user = await this.findByUsername(username);
    if (!user) throw unauthorized(INVALID_CREDENTIALS);
    if (!(await argon2.verify(user.passwordHash, password))) {
      throw unauthorized(INVALID_CREDENTIALS);
    }
    return user;
  }

  /** ФТ-6: профиль текущего пользователя. */
  async getProfile(userId: number) {
    const user = await this.findById(userId);
    if (!user) throw unauthorized("Пользователь не найден.");
    return user;
  }

  /** ФТ-7: обновление профиля; при смене username проверяется уникальность. */
  async updateProfile(userId: number, patch: { username?: string; name?: string | null }) {
    const user = await this.getProfile(userId);

    if (patch.username !== undefined && patch.username !== user.username) {
      if (await this.findByUsername(patch.username)) {
        throw conflict("Пользователь с таким именем уже существует.");
      }
    }

    const rows = await this.db
      .update(schema.users)
      .set({
        ...(patch.username !== undefined ? { username: patch.username } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
      })
      .where(eq(schema.users.id, userId))
      .returning();
    return rows[0]!;
  }

  /** ФТ-8, ТН-1: удаление аккаунта вместе с подписками — транзакцией, целиком или никак. */
  async deleteAccount(userId: number) {
    await this.getProfile(userId);
    await this.db.transaction(async (tx) => {
      await tx.delete(schema.subscriptions).where(eq(schema.subscriptions.userId, userId));
      await tx.delete(schema.users).where(eq(schema.users.id, userId));
    });
  }
}
