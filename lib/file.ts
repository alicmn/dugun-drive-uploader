import { FALLBACK_MIME_BY_EXTENSION } from "@/lib/constants";
import { AppError } from "@/lib/errors";
import type {
  MediaKind,
  NormalizedUploadFile,
  PreparedUploadFile,
  PublicConfig,
  UploadRequestFile,
} from "@/lib/types";

const DEVICE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{7,63}$/;

function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-_ ]+/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
}

function getFileExtension(fileName: string): string {
  const segments = fileName.split(".");

  if (segments.length < 2) {
    return "";
  }

  return segments.at(-1)?.trim().toLowerCase() ?? "";
}

function getBaseName(fileName: string): string {
  const extension = getFileExtension(fileName);

  if (!extension) {
    return fileName;
  }

  return fileName.slice(0, -(extension.length + 1));
}

function resolveMimeType(
  fileName: string,
  reportedMimeType: string | undefined | null,
  allowedMimeTypes: string[],
): string | null {
  const normalizedReported = reportedMimeType?.trim().toLowerCase();

  if (normalizedReported && allowedMimeTypes.includes(normalizedReported)) {
    return normalizedReported;
  }

  const extension = getFileExtension(fileName);
  const inferredMimeType = FALLBACK_MIME_BY_EXTENSION[extension];

  if (inferredMimeType && allowedMimeTypes.includes(inferredMimeType)) {
    return inferredMimeType;
  }

  return null;
}

function formatTimestamp(date: Date): string {
  const pad = (value: number) => value.toString().padStart(2, "0");

  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    "-",
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join("");
}

export function getMediaKindFromMimeType(mimeType: string): MediaKind | null {
  if (mimeType.startsWith("image/")) {
    return "image";
  }

  if (mimeType.startsWith("video/")) {
    return "video";
  }

  return null;
}

export function sanitizeDeviceId(rawDeviceId: string): string {
  const normalized = rawDeviceId.trim().toLowerCase();

  if (!DEVICE_ID_PATTERN.test(normalized)) {
    throw new AppError(
      400,
      "deviceId geçersiz. Sadece küçük harf, rakam, tire ve alt çizgi kullanın.",
      "INVALID_DEVICE_ID",
    );
  }

  return normalized;
}

export function sanitizeUploaderName(rawValue?: string | null): string | undefined {
  if (!rawValue) {
    return undefined;
  }

  const normalized = rawValue
    .trim()
    .replace(/[\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ");

  if (!normalized) {
    return undefined;
  }

  if (normalized.length > 80) {
    throw new AppError(
      400,
      "Yükleyici adı en fazla 80 karakter olabilir.",
      "INVALID_UPLOADER_NAME",
    );
  }

  return normalized;
}

export function buildDriveFileName(originalName: string): string {
  const extension = getFileExtension(originalName);
  const safeBaseName = slugify(getBaseName(originalName)).slice(0, 60) || "file";
  const uniqueSuffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  const timestamp = formatTimestamp(new Date());
  const safeExtension = extension ? `.${extension.replace(/[^a-z0-9]+/g, "")}` : "";

  return `${timestamp}-${uniqueSuffix}-${safeBaseName}${safeExtension}`;
}

export function validateUploadCandidate(
  file: UploadRequestFile,
  config: PublicConfig,
): NormalizedUploadFile {
  const originalName = file.name?.trim();

  if (!originalName) {
    throw new AppError(400, "Dosya adı boş olamaz.", "INVALID_FILE_NAME");
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new AppError(400, `${originalName}: boş dosya yüklenemez.`, "EMPTY_FILE");
  }

  const mimeType = resolveMimeType(originalName, file.type, config.acceptedMimeTypes);

  if (!mimeType) {
    throw new AppError(
      400,
      `${originalName}: desteklenmeyen dosya türü.`,
      "INVALID_MIME_TYPE",
    );
  }

  const mediaKind = getMediaKindFromMimeType(mimeType);

  if (!mediaKind) {
    throw new AppError(
      400,
      `${originalName}: sadece fotoğraf ve video yüklenebilir.`,
      "INVALID_MEDIA_KIND",
    );
  }

  const maxSize =
    mediaKind === "image" ? config.maxImageSizeBytes : config.maxVideoSizeBytes;

  if (file.size > maxSize) {
    throw new AppError(
      400,
      `${originalName}: ${mediaKind === "image" ? "fotoğraf" : "video"} boyutu sınırı aşıldı.`,
      "FILE_TOO_LARGE",
    );
  }

  return {
    mediaKind,
    mimeType,
    originalName,
    size: file.size,
  };
}

export function prepareUploadFile(
  file: UploadRequestFile,
  config: PublicConfig,
): PreparedUploadFile {
  const normalized = validateUploadCandidate(file, config);

  return {
    ...normalized,
    driveFileName: buildDriveFileName(normalized.originalName),
  };
}
