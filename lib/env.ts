import {
  ACCEPTED_EXTENSIONS,
  DEFAULT_IMAGE_MIME_TYPES,
  DEFAULT_MAX_FILES_PER_REQUEST,
  DEFAULT_MAX_IMAGE_SIZE_MB,
  DEFAULT_MAX_VIDEO_SIZE_MB,
  DEFAULT_UPLOAD_CHUNK_SIZE_MB,
  DEFAULT_VIDEO_MIME_TYPES,
  GOOGLE_UPLOAD_CHUNK_ALIGNMENT,
} from "@/lib/constants";
import { AppError } from "@/lib/errors";
import type { PublicConfig } from "@/lib/types";

type ServerEnv = {
  googleDriveParentFolderId: string;
  googleOauthClientId: string;
  googleOauthClientSecret: string;
  googleOauthRefreshToken: string;
  publicConfig: PublicConfig;
};

let cachedServerEnv: ServerEnv | null = null;

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function parseCsv(
  rawValue: string | undefined,
  fallback: string[],
  variableName: string,
): string[] {
  if (!rawValue) {
    return fallback;
  }

  const values = rawValue
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  if (values.length === 0) {
    throw new AppError(500, `${variableName} boş bırakılamaz.`, "INVALID_ENV");
  }

  return unique(values);
}

function parsePositiveInteger(
  rawValue: string | undefined,
  fallback: number,
  variableName: string,
): number {
  if (!rawValue) {
    return fallback;
  }

  const parsed = Number(rawValue);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AppError(
      500,
      `${variableName} pozitif tam sayı olmalıdır.`,
      "INVALID_ENV",
    );
  }

  return parsed;
}

function parseMegabytes(
  rawValue: string | undefined,
  fallback: number,
  variableName: string,
): number {
  if (!rawValue) {
    return Math.round(fallback * 1024 * 1024);
  }

  const parsed = Number(rawValue);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new AppError(
      500,
      `${variableName} pozitif sayı olmalıdır.`,
      "INVALID_ENV",
    );
  }

  return Math.round(parsed * 1024 * 1024);
}

function parseChunkSize(rawValue: string | undefined): number {
  const sizeInBytes = parseMegabytes(
    rawValue,
    DEFAULT_UPLOAD_CHUNK_SIZE_MB,
    "UPLOAD_CHUNK_SIZE_MB",
  );

  if (sizeInBytes % GOOGLE_UPLOAD_CHUNK_ALIGNMENT !== 0) {
    throw new AppError(
      500,
      "UPLOAD_CHUNK_SIZE_MB değeri 256 KB katı olmalıdır.",
      "INVALID_ENV",
    );
  }

  return sizeInBytes;
}

function requireString(value: string | undefined, variableName: string): string {
  const normalized = value?.trim();

  if (!normalized) {
    throw new AppError(500, `${variableName} tanımlanmadı.`, "MISSING_ENV");
  }

  return normalized;
}

export function getPublicUploadConfig(): PublicConfig {
  const acceptedImageMimeTypes = parseCsv(
    process.env.ALLOWED_IMAGE_MIME_TYPES,
    DEFAULT_IMAGE_MIME_TYPES,
    "ALLOWED_IMAGE_MIME_TYPES",
  );
  const acceptedVideoMimeTypes = parseCsv(
    process.env.ALLOWED_VIDEO_MIME_TYPES,
    DEFAULT_VIDEO_MIME_TYPES,
    "ALLOWED_VIDEO_MIME_TYPES",
  );

  return {
    acceptAttribute: unique([
      ...ACCEPTED_EXTENSIONS,
      ...acceptedImageMimeTypes,
      ...acceptedVideoMimeTypes,
    ]).join(","),
    acceptedImageMimeTypes,
    acceptedMimeTypes: unique([
      ...acceptedImageMimeTypes,
      ...acceptedVideoMimeTypes,
    ]),
    acceptedVideoMimeTypes,
    maxFilesPerRequest: parsePositiveInteger(
      process.env.MAX_FILES_PER_REQUEST,
      DEFAULT_MAX_FILES_PER_REQUEST,
      "MAX_FILES_PER_REQUEST",
    ),
    maxImageSizeBytes: parseMegabytes(
      process.env.MAX_IMAGE_SIZE_MB,
      DEFAULT_MAX_IMAGE_SIZE_MB,
      "MAX_IMAGE_SIZE_MB",
    ),
    maxVideoSizeBytes: parseMegabytes(
      process.env.MAX_VIDEO_SIZE_MB,
      DEFAULT_MAX_VIDEO_SIZE_MB,
      "MAX_VIDEO_SIZE_MB",
    ),
    uploadChunkSizeBytes: parseChunkSize(process.env.UPLOAD_CHUNK_SIZE_MB),
  };
}

export function getServerEnv(): ServerEnv {
  if (cachedServerEnv) {
    return cachedServerEnv;
  }

  cachedServerEnv = {
    googleDriveParentFolderId: requireString(
      process.env.GOOGLE_DRIVE_PARENT_FOLDER_ID,
      "GOOGLE_DRIVE_PARENT_FOLDER_ID",
    ),
    googleOauthClientId: requireString(
      process.env.GOOGLE_OAUTH_CLIENT_ID,
      "GOOGLE_OAUTH_CLIENT_ID",
    ),
    googleOauthClientSecret: requireString(
      process.env.GOOGLE_OAUTH_CLIENT_SECRET,
      "GOOGLE_OAUTH_CLIENT_SECRET",
    ),
    googleOauthRefreshToken: requireString(
      process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
      "GOOGLE_OAUTH_REFRESH_TOKEN",
    ),
    publicConfig: getPublicUploadConfig(),
  };

  return cachedServerEnv;
}
