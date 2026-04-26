export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
export const DRIVE_FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
export const DEVICE_ID_STORAGE_KEY = "dugunproje.deviceId";
export const GOOGLE_UPLOAD_CHUNK_ALIGNMENT = 256 * 1024;

export const DEFAULT_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];

export const DEFAULT_VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
];

export const FALLBACK_MIME_BY_EXTENSION: Record<string, string> = {
  heic: "image/heic",
  heif: "image/heif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  mov: "video/quicktime",
  mp4: "video/mp4",
  png: "image/png",
  webm: "video/webm",
  webp: "image/webp",
};

export const ACCEPTED_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".heic",
  ".heif",
  ".mp4",
  ".mov",
  ".webm",
];

export const DEFAULT_MAX_FILES_PER_REQUEST = 200;
export const DEFAULT_MAX_IMAGE_SIZE_MB = 25;
export const DEFAULT_MAX_VIDEO_SIZE_MB = 250;
export const DEFAULT_UPLOAD_CHUNK_SIZE_MB = 8;
