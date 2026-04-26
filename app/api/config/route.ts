import { NextResponse } from "next/server";

import { createErrorResponse } from "@/lib/api";
import { getPublicUploadConfig } from "@/lib/env";
import type { ConfigResponse } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const config = getPublicUploadConfig();
    const response: ConfigResponse = {
      ...config,
      service: {
        directBrowserUpload: false,
        mode: "oauth-refresh-token",
      },
    };

    return NextResponse.json(response);
  } catch (error) {
    return createErrorResponse(error);
  }
}
