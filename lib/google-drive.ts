import { DRIVE_FOLDER_MIME_TYPE, DRIVE_SCOPE } from "@/lib/constants";
import { AppError } from "@/lib/errors";
import { getServerEnv } from "@/lib/env";
import type { PreparedUploadFile } from "@/lib/types";

type DriveFolder = {
  id: string;
  mimeType?: string;
  name: string;
  webViewLink?: string;
};

type CachedToken = {
  accessToken: string;
  expiresAt: number;
};

let cachedToken: CachedToken | null = null;

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function slugifyFolderSegment(input: string): string {
  const normalized = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-_ ]+/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();

  return normalized.slice(0, 40) || "anonymous";
}

async function readGoogleError(response: Response): Promise<never> {
  const responseText = await response.text();
  let message = "Google Drive isteği başarısız oldu.";

  if (responseText.trim()) {
    try {
      const parsed = JSON.parse(responseText) as {
        error?: { message?: string };
      };
      message = parsed.error?.message || message;
    } catch {
      message = responseText;
    }
  }

  throw new AppError(502, message, "GOOGLE_DRIVE_ERROR");
}

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now()) {
    return cachedToken.accessToken;
  }

  const env = getServerEnv();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    body: new URLSearchParams({
      client_id: env.googleOauthClientId,
      client_secret: env.googleOauthClientSecret,
      grant_type: "refresh_token",
      refresh_token: env.googleOauthRefreshToken,
      scope: DRIVE_SCOPE,
    }),
    cache: "no-store",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    method: "POST",
  });

  if (!response.ok) {
    await readGoogleError(response);
  }

  const payload = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };

  if (!payload.access_token) {
    throw new AppError(
      502,
      "Google token yanıtında access token bulunamadı.",
      "GOOGLE_AUTH_ERROR",
    );
  }

  const expiresInMs = Math.max((payload.expires_in ?? 3600) - 60, 60) * 1000;
  cachedToken = {
    accessToken: payload.access_token,
    expiresAt: Date.now() + expiresInMs,
  };

  return payload.access_token;
}

async function driveRequest(
  path: string,
  init?: Omit<RequestInit, "headers"> & {
    headers?: HeadersInit;
  },
): Promise<Response> {
  const accessToken = await getAccessToken();
  const response = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...init?.headers,
    },
  });

  if (!response.ok) {
    await readGoogleError(response);
  }

  return response;
}

async function uploadDriveRequest(
  path: string,
  init?: Omit<RequestInit, "headers"> & {
    headers?: HeadersInit;
  },
): Promise<Response> {
  const accessToken = await getAccessToken();
  const response = await fetch(`https://www.googleapis.com/upload/drive/v3/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...init?.headers,
    },
  });

  if (!response.ok) {
    await readGoogleError(response);
  }

  return response;
}

async function findFolder(parentId: string, folderName: string): Promise<DriveFolder | null> {
  const query = [
    `'${escapeDriveQueryValue(parentId)}' in parents`,
    `name='${escapeDriveQueryValue(folderName)}'`,
    `mimeType='${DRIVE_FOLDER_MIME_TYPE}'`,
    "trashed=false",
  ].join(" and ");

  const searchParams = new URLSearchParams({
    fields: "files(id,name,mimeType,webViewLink)",
    includeItemsFromAllDrives: "true",
    q: query,
    supportsAllDrives: "true",
  });

  const response = await driveRequest(`files?${searchParams.toString()}`);
  const payload = (await response.json()) as {
    files?: DriveFolder[];
  };

  return payload.files?.[0] ?? null;
}

async function createFolder(parentId: string, folderName: string): Promise<DriveFolder> {
  const response = await driveRequest("files?supportsAllDrives=true", {
    body: JSON.stringify({
      mimeType: DRIVE_FOLDER_MIME_TYPE,
      name: folderName,
      parents: [parentId],
    }),
    headers: {
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  return (await response.json()) as DriveFolder;
}

async function ensureFolder(parentId: string, folderName: string): Promise<DriveFolder> {
  const existingFolder = await findFolder(parentId, folderName);

  if (existingFolder) {
    return existingFolder;
  }

  return createFolder(parentId, folderName);
}

export function buildDriveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${folderId}`;
}

export async function getParentFolderInfo(): Promise<DriveFolder> {
  const env = getServerEnv();
  const response = await driveRequest(
    `files/${encodeURIComponent(env.googleDriveParentFolderId)}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`,
  );
  const folder = (await response.json()) as DriveFolder;

  if (folder.mimeType !== DRIVE_FOLDER_MIME_TYPE) {
    throw new AppError(
      500,
      "GOOGLE_DRIVE_PARENT_FOLDER_ID bir Drive klasörünü göstermiyor.",
      "INVALID_PARENT_FOLDER",
    );
  }

  return folder;
}

export async function ensureUploadFolder(
  deviceId: string,
  uploaderName?: string,
): Promise<DriveFolder> {
  const env = getServerEnv();
  const deviceFolder = await ensureFolder(
    env.googleDriveParentFolderId,
    `device-${deviceId}`,
  );

  if (!uploaderName) {
    return deviceFolder;
  }

  return ensureFolder(
    deviceFolder.id,
    `uploader-${slugifyFolderSegment(uploaderName)}`,
  );
}

export async function createResumableUploadSession(
  folderId: string,
  file: PreparedUploadFile,
): Promise<string> {
  const response = await uploadDriveRequest("files?uploadType=resumable&supportsAllDrives=true", {
    body: JSON.stringify({
      mimeType: file.mimeType,
      name: file.driveFileName,
      parents: [folderId],
    }),
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(file.size),
      "X-Upload-Content-Type": file.mimeType,
    },
    method: "POST",
  });

  const sessionUrl = response.headers.get("Location");

  if (!sessionUrl) {
    throw new AppError(
      502,
      "Google Drive yükleme oturumu adresi döndürmedi.",
      "MISSING_SESSION_URL",
    );
  }

  return sessionUrl;
}
