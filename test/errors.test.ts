import { describe, expect, test } from "vitest";
import {
  badRequest,
  conflict,
  HttpError,
  notFound,
  unauthorized,
} from "../src/server/errors";

describe("HttpError", () => {
  test("числовой статус и явное сообщение", () => {
    const err = new HttpError(400, "Плохой запрос");
    expect(err.status).toBe(400);
    expect(err.message).toBe("Плохой запрос");
    expect(err.toJSON()).toEqual({ status: 400, message: "Плохой запрос" });
  });

  test("строковый статус маппится в числовой", () => {
    expect(new HttpError("Not Found").status).toBe(404);
    expect(new HttpError("Conflict").status).toBe(409);
  });

  test("сообщение по умолчанию — из карты статусов", () => {
    expect(new HttpError(400).message).toBe("Bad Request");
    expect(new HttpError(404).toJSON()).toEqual({ status: 404, message: "Not Found" });
  });

  test("хелперы создают ошибки с нужными статусами", () => {
    expect(badRequest("x").status).toBe(400);
    expect(unauthorized().status).toBe(401);
    expect(notFound().status).toBe(404);
    expect(conflict("x").status).toBe(409);
    expect(unauthorized().message).toBe("Требуется аутентификация.");
    expect(notFound().message).toBe("Ресурс не найден.");
  });
});
