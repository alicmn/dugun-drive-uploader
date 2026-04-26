export class AppError extends Error {
  code: string;
  status: number;

  constructor(status: number, message: string, code = "APP_ERROR") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export function getErrorMessage(
  error: unknown,
  fallback = "Beklenmedik bir hata oluştu.",
): string {
  if (error instanceof AppError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return fallback;
}

export function getErrorStatus(error: unknown, fallback = 500): number {
  if (error instanceof AppError) {
    return error.status;
  }

  return fallback;
}
