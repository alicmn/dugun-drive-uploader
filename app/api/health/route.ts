import { NextResponse } from "next/server";

import { getErrorMessage } from "@/lib/errors";
import { getParentFolderInfo } from "@/lib/google-drive";
import type { HealthResponse } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const parentFolder = await getParentFolderInfo();
    const response: HealthResponse = {
      configured: true,
      folderUrl: parentFolder.webViewLink,
      parentFolderId: parentFolder.id,
      parentFolderName: parentFolder.name,
      status: "ok",
    };

    return NextResponse.json(response);
  } catch (error) {
    const response: HealthResponse = {
      configured: false,
      error: getErrorMessage(error),
      status: "error",
    };

    return NextResponse.json(response, { status: 500 });
  }
}
