import { z } from "zod";
import type { schema } from "../db";

export type DbUser = typeof schema.users.$inferSelect;

export const registerBodySchema = z.object({
  username: z.string().min(1).max(100),
  password: z.string().min(1).max(200),
  name: z.string().min(1).max(100).optional(),
});

export const loginBodySchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export const updateProfileBodySchema = z.object({
  username: z.string().min(1).max(100).optional(),
  name: z.string().min(1).max(100).nullable().optional(),
});

/** Ответ API не содержит ни пароля, ни его хэша (ФТ-1, ФТ-6, НТ-7). */
export function toUserResponse(user: DbUser) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  };
}
