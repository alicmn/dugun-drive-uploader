import { NextResponse } from "next/server";

import { AppError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function validateSessionUrl(sessionUrl: string): string {
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(sessionUrl);
  } catch {
    throw new AppError(400, "Yükleme oturumu adresi geçersiz.", "INVALID_SESSION_URL");
  }

  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.hostname !== "www.googleapis.com" ||
    parsedUrl.pathname !== "/upload/drive/v3/files" ||
    parsedUrl.searchParams.get("uploadType") !== "resumable"
  ) {
    throw new AppError(
      400,
      "Yükleme oturumu adresine izin verilmiyor.",
      "INVALID_SESSION_URL",
    );
  }

  return parsedUrl.toString();
}

function buildProxyResponse(response: Response, responseText: string) {
  const forwardedHeaders = new Headers();
  const rangeHeader = response.headers.get("Range");

  if (rangeHeader) {
    forwardedHeaders.set("Range", rangeHeader);
  }

  const contentType = response.headers.get("Content-Type");

  if (contentType) {
    forwardedHeaders.set("Content-Type", contentType);
  }

  return new NextResponse(responseText, {
    headers: forwardedHeaders,
    status: response.status,
  });
}

export async function PUT(request: Request) {
  try {
    const sessionUrl = validateSessionUrl(
      request.headers.get("X-Drive-Upload-Session-Url") ?? "",
    );
    const mimeType = request.headers.get("X-Drive-Upload-Mime-Type")?.trim();
    const contentRange = request.headers
      .get("X-Drive-Upload-Content-Range")
      ?.trim();

    if (!mimeType) {
      throw new AppError(400, "Yükleme MIME türü eksik.", "MISSING_MIME_TYPE");
    }

    if (!contentRange) {
      throw new AppError(
        400,
        "Yükleme içerik aralığı eksik.",
        "MISSING_CONTENT_RANGE",
      );
    }

    const chunk = await request.arrayBuffer();
    const response = await fetch(sessionUrl, {
      body: chunk,
      cache: "no-store",
      headers: {
        "Content-Range": contentRange,
        "Content-Type": mimeType,
      },
      method: "PUT",
    });
    const responseText = await response.text();

    return buildProxyResponse(response, responseText);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        {
          code: error.code,
          error: error.message,
        },
        { status: error.status },
      );
    }

    return NextResponse.json(
      {
        code: "UPLOAD_PROXY_ERROR",
        error: error instanceof Error ? error.message : "Yükleme aktarımı başarısız oldu.",
      },
      { status: 500 },
    );
  }
}
