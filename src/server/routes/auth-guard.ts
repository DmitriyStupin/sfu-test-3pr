import type { FastifyRequest } from "fastify";
import { unauthorized } from "../errors";

declare module "fastify" {
  interface FastifyRequest {
    userId: number;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string };
  }
}

/**
 * Защита маршрутов: извлекает userId из Bearer-токена (@fastify/jwt, НТ-9).
 * Все маршруты вне /auth/* и /health требуют валидный JWT (НТ-5).
 */
export async function authenticate(request: FastifyRequest): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    throw unauthorized("Отсутствует или недействителен токен доступа.");
  }
  const userId = Number(request.user.sub);
  if (!Number.isInteger(userId)) {
    throw unauthorized("Отсутствует или недействителен токен доступа.");
  }
  request.userId = userId;
}
