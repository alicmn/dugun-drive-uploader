import { NextResponse } from "next/server";

import { createErrorResponse } from "@/lib/api";
import { getServerEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { prepareUploadFile, sanitizeDeviceId, sanitizeUploaderName } from "@/lib/file";
import {
  buildDriveFolderUrl,
  createResumableUploadSession,
  ensureUploadFolder,
} from "@/lib/google-drive";
import type { UploadSessionRequest, UploadSessionResponse } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SESSION_CREATION_CONCURRENCY = 7;

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as UploadSessionRequest;
    const env = getServerEnv();
    const files = Array.isArray(payload.files) ? payload.files : [];
    const deviceId = sanitizeDeviceId(payload.deviceId);
    const uploaderName = sanitizeUploaderName(payload.uploaderName);

    if (files.length === 0) {
      throw new AppError(400, "En az bir dosya seçin.", "EMPTY_FILE_LIST");
    }

    if (files.length > env.publicConfig.maxFilesPerRequest) {
      throw new AppError(
        400,
        `Bir seferde en fazla ${env.publicConfig.maxFilesPerRequest} dosya yükleyebilirsiniz.`,
        "TOO_MANY_FILES",
      );
    }

    const preparedFiles = files.map((file) =>
      prepareUploadFile(file, env.publicConfig),
    );

    const targetFolder = await ensureUploadFolder(deviceId, uploaderName);
    const sessions = new Array(preparedFiles.length);
    let nextIndex = 0;

    async function worker() {
      while (true) {
        const currentIndex = nextIndex;
        nextIndex += 1;

        if (currentIndex >= preparedFiles.length) {
          return;
        }

        const file = preparedFiles[currentIndex];
        sessions[currentIndex] = {
          driveFileName: file.driveFileName,
          mimeType: file.mimeType,
          originalName: file.originalName,
          sessionUrl: await createResumableUploadSession(targetFolder.id, file),
          size: file.size,
        };
      }
    }

    await Promise.all(
      Array.from(
        { length: Math.min(SESSION_CREATION_CONCURRENCY, preparedFiles.length) },
        () => worker(),
      ),
    );

    const response: UploadSessionResponse = {
      deviceFolderId: targetFolder.id,
      deviceId,
      folderUrl: targetFolder.webViewLink || buildDriveFolderUrl(targetFolder.id),
      sessions,
    };

    return NextResponse.json(response);
  } catch (error) {
    return createErrorResponse(error);
  }
}
