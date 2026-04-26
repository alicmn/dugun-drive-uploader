type ChunkUploadResponse = {
  rangeHeader: string | null;
  responseText: string;
  status: number;
};

type UploadChunkOptions = {
  chunk: Blob;
  contentRange: string;
  mimeType: string;
  onProgress: (loadedBytes: number, totalBytes: number) => void;
  sessionUrl: string;
  totalBytes: number;
  uploadedBeforeChunk: number;
};

type UploadToDriveSessionOptions = {
  chunkSize: number;
  file: File;
  mimeType: string;
  onProgress: (loadedBytes: number, totalBytes: number) => void;
  sessionUrl: string;
};

function parseGoogleRangeHeader(rangeHeader: string | null): number | null {
  if (!rangeHeader) {
    return null;
  }

  const match = rangeHeader.match(/bytes=0-(\d+)/i);

  if (!match) {
    return null;
  }

  const lastReceivedByte = Number(match[1]);

  return Number.isFinite(lastReceivedByte) ? lastReceivedByte + 1 : null;
}

function parseUploadError(responseText: string): string {
  if (!responseText.trim()) {
    return "Google Drive yükleme isteğini reddetti.";
  }

  try {
    const parsed = JSON.parse(responseText) as {
      error?: string | { message?: string };
    };
    const errorValue = parsed.error;

    if (typeof errorValue === "string" && errorValue.trim()) {
      return errorValue;
    }

    if (
      errorValue &&
      typeof errorValue === "object" &&
      typeof errorValue.message === "string" &&
      errorValue.message.trim()
    ) {
      return errorValue.message;
    }

    return "Google Drive yüklemesi başarısız oldu.";
  } catch {
    return responseText;
  }
}

function uploadChunk(options: UploadChunkOptions): Promise<ChunkUploadResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.open("PUT", "/api/upload/chunk", true);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-Drive-Upload-Content-Range", options.contentRange);
    xhr.setRequestHeader("X-Drive-Upload-Mime-Type", options.mimeType);
    xhr.setRequestHeader("X-Drive-Upload-Session-Url", options.sessionUrl);

    xhr.upload.onprogress = (event) => {
      const loadedChunkBytes = event.lengthComputable ? event.loaded : 0;
      const loadedBytes = Math.min(
        options.uploadedBeforeChunk + loadedChunkBytes,
        options.totalBytes,
      );

      options.onProgress(loadedBytes, options.totalBytes);
    };

    xhr.onload = () => {
      resolve({
        rangeHeader: xhr.getResponseHeader("Range"),
        responseText: xhr.responseText ?? "",
        status: xhr.status,
      });
    };

    xhr.onerror = () => {
      reject(new Error("Dosya yüklenemedi. Yerel yükleme isteği başarısız oldu."));
    };

    xhr.onabort = () => {
      reject(new Error("Yükleme iptal edildi."));
    };

    xhr.send(options.chunk);
  });
}

export async function uploadFileToDriveSession(
  options: UploadToDriveSessionOptions,
): Promise<void> {
  const { chunkSize, file, mimeType, onProgress, sessionUrl } = options;

  if (chunkSize <= 0) {
    throw new Error("Geçersiz parça boyutu.");
  }

  let uploadedBytes = 0;

  onProgress(0, file.size);

  while (uploadedBytes < file.size) {
    const nextOffset = Math.min(uploadedBytes + chunkSize, file.size);
    const chunk = file.slice(uploadedBytes, nextOffset);
    const response = await uploadChunk({
      chunk,
      contentRange: `bytes ${uploadedBytes}-${nextOffset - 1}/${file.size}`,
      mimeType,
      onProgress,
      sessionUrl,
      totalBytes: file.size,
      uploadedBeforeChunk: uploadedBytes,
    });

    if (response.status === 200 || response.status === 201) {
      onProgress(file.size, file.size);
      return;
    }

    if (response.status === 308) {
      uploadedBytes = parseGoogleRangeHeader(response.rangeHeader) ?? nextOffset;
      onProgress(uploadedBytes, file.size);
      continue;
    }

    throw new Error(parseUploadError(response.responseText));
  }
}
