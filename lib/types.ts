export type MediaKind = "image" | "video";

export type PublicConfig = {
  acceptAttribute: string;
  acceptedImageMimeTypes: string[];
  acceptedMimeTypes: string[];
  acceptedVideoMimeTypes: string[];
  maxFilesPerRequest: number;
  maxImageSizeBytes: number;
  maxVideoSizeBytes: number;
  uploadChunkSizeBytes: number;
};

export type ConfigResponse = PublicConfig & {
  service: {
    directBrowserUpload: boolean;
    mode: "oauth-refresh-token";
  };
};

export type ApiErrorResponse = {
  code?: string;
  error: string;
};

export type UploadRequestFile = {
  name: string;
  size: number;
  type?: string | null;
};

export type UploadSessionRequest = {
  deviceId: string;
  files: UploadRequestFile[];
  uploaderName?: string;
};

export type NormalizedUploadFile = {
  mediaKind: MediaKind;
  mimeType: string;
  originalName: string;
  size: number;
};

export type PreparedUploadFile = NormalizedUploadFile & {
  driveFileName: string;
};

export type UploadSessionItem = {
  driveFileName: string;
  mimeType: string;
  originalName: string;
  sessionUrl: string;
  size: number;
};

export type UploadSessionResponse = {
  deviceFolderId: string;
  deviceId: string;
  folderUrl: string;
  sessions: UploadSessionItem[];
};

export type HealthResponse = {
  configured: boolean;
  error?: string;
  folderUrl?: string;
  parentFolderId?: string;
  parentFolderName?: string;
  status: "error" | "ok";
};
