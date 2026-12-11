import { z, type ZodType } from "zod";
import { HttpError } from "../errors";

/**
 * НТ-10: валидация входных данных zod; при ошибке — 400 с перечнем
 * проблемных полей.
 */
export function parseWith<S extends ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    throw new HttpError(400, "Ошибка валидации входных данных.", details);
  }
  return result.data;
}

/** JSON Schema из zod-схемы — только для документации Swagger. */
export const doc = (schema: ZodType) => z.toJSONSchema(schema);
