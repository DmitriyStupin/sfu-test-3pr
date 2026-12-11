// Единый формат ошибок API (НТ-11): { status, message } + корректный HTTP-статус.

type HttpStatusNumber = 400 | 401 | 404 | 409;
type HttpStatusString = "Bad Request" | "Unauthorized" | "Not Found" | "Conflict";
type HttpStatus = HttpStatusNumber | HttpStatusString;

const statusTexts: Record<HttpStatusNumber, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  404: "Not Found",
  409: "Conflict",
};

const statusByText: Record<HttpStatusString, HttpStatusNumber> = {
  "Bad Request": 400,
  Unauthorized: 401,
  "Not Found": 404,
  Conflict: 409,
};

export class HttpError extends Error {
  public readonly status: HttpStatusNumber;

  constructor(
    status: HttpStatus,
    message?: string,
    public readonly details?: unknown,
  ) {
    if (typeof status !== "number") status = statusByText[status];
    if (!message) message = statusTexts[status];

    super(message);
    this.name = "HttpError";
    this.status = status;
  }

  toJSON() {
    return {
      status: this.status,
      message: this.message,
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }
}

export const badRequest = (message: string) => new HttpError(400, message);

export const unauthorized = (message = "Требуется аутентификация.") =>
  new HttpError(401, message);

export const notFound = (message = "Ресурс не найден.") =>
  new HttpError(404, message);

export const conflict = (message: string) => new HttpError(409, message);
