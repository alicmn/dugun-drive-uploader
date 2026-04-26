import { NextResponse } from "next/server";

import { AppError, getErrorMessage, getErrorStatus } from "@/lib/errors";

export function createErrorResponse(error: unknown) {
  const status = getErrorStatus(error);
  const message = getErrorMessage(error);

  return NextResponse.json(
    {
      code: error instanceof AppError ? error.code : "APP_ERROR",
      error: message,
    },
    { status },
  );
}
