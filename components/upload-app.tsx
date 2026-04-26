"use client";

import { useEffect, useRef, useState } from "react";

import { uploadFileToDriveSession } from "@/lib/browser-upload";
import { getOrCreateDeviceId } from "@/lib/device-id";
import type {
  ApiErrorResponse,
  ConfigResponse,
  HealthResponse,
  UploadSessionResponse,
} from "@/lib/types";

const MAX_PARALLEL_UPLOADS = 7;
const MAX_VISIBLE_QUEUE_ITEMS = 7;

type SelectedFile = {
  file: File;
  id: string;
  progress: number;
  previewKind: "image" | "video" | null;
  previewUrl: string | null;
  status: "done" | "error" | "pending" | "uploading";
  statusText: string;
};

type NoticeState = {
  href?: string;
  kind: "error" | "ok";
  linkLabel?: string;
  text: string;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

async function readJsonResponse<T>(response: Response): Promise<T> {
  const rawText = await response.text();

  if (!rawText) {
    return {} as T;
  }

  return JSON.parse(rawText) as T;
}

function getApiErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "Beklenmedik bir hata oluştu.";
}

function getModeLabel(mode: ConfigResponse["service"]["mode"] | undefined): string {
  if (mode === "oauth-refresh-token") {
    return "OAuth yenileme jetonu";
  }

  return "Bilinmiyor";
}

function buildSelectedFiles(files: File[]): SelectedFile[] {
  return files.map((file) => {
    const previewKind =
      file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : null;

    return {
      file,
      id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      progress: 0,
      previewKind,
      previewUrl: previewKind ? URL.createObjectURL(file) : null,
      status: "pending",
      statusText: "Sırada",
    };
  });
}

function revokePreviewUrls(files: SelectedFile[]) {
  for (const file of files) {
    if (file.previewUrl) {
      URL.revokeObjectURL(file.previewUrl);
    }
  }
}

export function UploadApp() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [isBooting, setIsBooting] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const [showCompletedGallery, setShowCompletedGallery] = useState(false);
  const [uploaderName, setUploaderName] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedFilesRef = useRef<SelectedFile[]>([]);

  useEffect(() => {
    selectedFilesRef.current = selectedFiles;
  }, [selectedFiles]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const [configResponse, healthResponse] = await Promise.all([
          fetch("/api/config", { cache: "no-store" }),
          fetch("/api/health", { cache: "no-store" }),
        ]);

        const configPayload = await readJsonResponse<ConfigResponse | ApiErrorResponse>(
          configResponse,
        );
        const healthPayload = await readJsonResponse<HealthResponse | ApiErrorResponse>(
          healthResponse,
        );

        if (!cancelled) {
          if (!configResponse.ok) {
            throw new Error(
              "error" in configPayload
                ? configPayload.error
                : "Yükleme ayarları alınamadı.",
            );
          }

          setConfig(configPayload as ConfigResponse);
          setHealth(
            healthResponse.ok
              ? (healthPayload as HealthResponse)
              : {
                  configured: false,
                  error:
                    "error" in healthPayload
                      ? healthPayload.error
                      : "Drive bağlantısı doğrulanamadı.",
                  status: "error",
                },
          );
        }
      } catch (error) {
        if (!cancelled) {
          setNotice({
            kind: "error",
            text: getApiErrorMessage(error),
          });
        }
      } finally {
        if (!cancelled) {
          setIsBooting(false);
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      revokePreviewUrls(selectedFilesRef.current);
    },
    [],
  );

  function resetSelection() {
    setShowCompletedGallery(false);
    setSelectedFiles((currentFiles) => {
      revokePreviewUrls(currentFiles);
      return [];
    });
    setNotice(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function updateSelectedFile(
    id: string,
    updater: (current: SelectedFile) => SelectedFile,
  ) {
    setSelectedFiles((currentFiles) =>
      currentFiles.map((currentFile) =>
        currentFile.id === id ? updater(currentFile) : currentFile,
      ),
    );
  }

  function handleFileSelection(event: React.ChangeEvent<HTMLInputElement>) {
    const incomingFiles = Array.from(event.target.files ?? []);

    if (incomingFiles.length === 0) {
      return;
    }

    if (isUploading) {
      setNotice({
        kind: "error",
        text: "Yükleme devam ederken yeni dosya seçemezsiniz.",
      });

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      return;
    }

    const nextSelectedFiles = buildSelectedFiles(incomingFiles);

    setShowCompletedGallery(false);
    setSelectedFiles((currentFiles) => {
      revokePreviewUrls(currentFiles);
      return nextSelectedFiles;
    });

    setNotice(null);
    void startUpload(nextSelectedFiles);
  }

  async function startUpload(filesToUpload: SelectedFile[]) {
    if (!config) {
      setNotice({
        kind: "error",
        text: "Yükleme ayarlari henuz hazir degil.",
      });
      return;
    }

    const activeConfig = config;
    setShowCompletedGallery(false);

    if (filesToUpload.length === 0) {
      setNotice({
        kind: "error",
        text: "Once en az bir dosya secin.",
      });
      return;
    }

    if (filesToUpload.length > config.maxFilesPerRequest) {
      setNotice({
        kind: "error",
        text: `Bir seferde en fazla ${config.maxFilesPerRequest} dosya secebilirsiniz.`,
      });
      return;
    }

    const filesSnapshot = filesToUpload.map((selectedFile) => ({ ...selectedFile }));

    setSelectedFiles((currentFiles) =>
      currentFiles.map((currentFile) => ({
        ...currentFile,
        progress: 0,
        status: "pending",
        statusText: "Sırada",
      })),
    );
    setIsUploading(true);
    setNotice(null);

    try {
      const deviceId = getOrCreateDeviceId();
      const sessionResponse = await fetch("/api/upload/session", {
        body: JSON.stringify({
          deviceId,
          files: filesSnapshot.map(({ file }) => ({
            name: file.name,
            size: file.size,
            type: file.type || null,
          })),
          uploaderName,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      const sessionPayload = await readJsonResponse<
        ApiErrorResponse | UploadSessionResponse
      >(sessionResponse);

      if (!sessionResponse.ok) {
        throw new Error(
          "error" in sessionPayload
            ? sessionPayload.error
            : "Yükleme oturumu oluşturulamadı.",
        );
      }

      const uploadPlan = sessionPayload as UploadSessionResponse;
      const failedUploads: string[] = [];
      let nextIndex = 0;

      async function worker() {
        while (true) {
          const currentIndex = nextIndex;
          nextIndex += 1;

          if (currentIndex >= filesSnapshot.length) {
            return;
          }

          const selectedFile = filesSnapshot[currentIndex];
          const session = uploadPlan.sessions[currentIndex];

          if (!session) {
            failedUploads.push(selectedFile.file.name);
            updateSelectedFile(selectedFile.id, (currentFile) => ({
              ...currentFile,
              status: "error",
              statusText: "Yukleme oturumu eksik",
            }));
            continue;
          }

          updateSelectedFile(selectedFile.id, (currentFile) => ({
            ...currentFile,
            progress: 0,
            status: "uploading",
            statusText: "Yukleniyor...",
          }));

          try {
            await uploadFileToDriveSession({
              chunkSize: activeConfig.uploadChunkSizeBytes,
              file: selectedFile.file,
              mimeType: session.mimeType,
              onProgress: (loadedBytes, totalBytes) => {
                const percent =
                  totalBytes === 0 ? 0 : Math.round((loadedBytes / totalBytes) * 100);

                updateSelectedFile(selectedFile.id, (currentFile) => ({
                  ...currentFile,
                  progress: percent,
                  status: "uploading",
                  statusText: `%${percent} yuklendi`,
                }));
              },
              sessionUrl: session.sessionUrl,
            });

            updateSelectedFile(selectedFile.id, (currentFile) => ({
              ...currentFile,
              progress: 100,
              status: "done",
              statusText: "Drive'a yuklendi",
            }));
          } catch (error) {
            failedUploads.push(selectedFile.file.name);
            updateSelectedFile(selectedFile.id, (currentFile) => ({
              ...currentFile,
              status: "error",
              statusText: getApiErrorMessage(error),
            }));
          }
        }
      }

      await Promise.all(
        Array.from(
          { length: Math.min(MAX_PARALLEL_UPLOADS, filesSnapshot.length) },
          () => worker(),
        ),
      );

      const successfulUploads = filesSnapshot.length - failedUploads.length;
      setShowCompletedGallery(successfulUploads > 0);

      if (failedUploads.length === 0) {
        setNotice({
          href: uploadPlan.folderUrl,
          kind: "ok",
          linkLabel: "Klasoru ac",
          text: `${successfulUploads} dosyanin tamami basariyla yuklendi.`,
        });
      } else if (successfulUploads > 0) {
        setNotice({
          href: uploadPlan.folderUrl,
          kind: "error",
          linkLabel: "Klasoru ac",
          text: `${successfulUploads} dosya yuklendi, ${failedUploads.length} dosya hata verdi.`,
        });
      } else {
        setNotice({
          kind: "error",
          text: "Hicbir dosya yuklenemedi.",
        });
      }
    } catch (error) {
      setNotice({
        kind: "error",
        text: getApiErrorMessage(error),
      });
    } finally {
      setIsUploading(false);
    }
  }

  const healthReady = health?.status === "ok";
  const pendingCount = selectedFiles.filter((file) => file.status === "pending").length;
  const uploadingCount = selectedFiles.filter((file) => file.status === "uploading").length;
  const completedCount = selectedFiles.filter((file) => file.status === "done").length;
  const failedCount = selectedFiles.filter((file) => file.status === "error").length;
  const completedFiles = selectedFiles.filter((file) => file.status === "done");
  const queueFiles = selectedFiles.filter(
    (file) => file.status === "pending" || file.status === "uploading",
  );
  const visibleQueueFiles = queueFiles.slice(0, MAX_VISIBLE_QUEUE_ITEMS);
  const hiddenQueueCount = Math.max(queueFiles.length - visibleQueueFiles.length, 0);
  return (
    <main className="page-shell">
      <section className="hero">
        <div className="hero-copy">
          <h1>Düğünümüze hoş geldiniz</h1>
          <div className="hero-names">Ayşe &amp; Hasan</div>
        </div>

        <div className="hero-card">
          <span className="hero-card-label">Drive durumu</span>
          <div className={`health-badge ${healthReady ? "ok" : "error"}`}>
            {healthReady ? "Bağlı" : "Kurulum gerekli"}
          </div>
          <h2>
            {healthReady
              ? health?.parentFolderName || "Drive klasörü hazır"
              : "Google Drive henüz hazır değil"}
          </h2>
          <p>
            {healthReady
              ? `Yüklemeler ${health?.parentFolderId} kimlikli ana klasör altına yazılacak.`
              : health?.error ||
                "Google OAuth değişkenlerini ve hedef klasör kimliğini tanımlayın."}
          </p>
          {health?.folderUrl ? (
            <div className="meta-list">
              <div className="meta-item">
                <span>Ana klasör</span>
                <strong>
                  <a
                    className="subtle-link"
                    href={health.folderUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Drive klasorunu ac
                  </a>
                </strong>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="grid">
        <div className="panel stack">
          <h2>Dosya yukle</h2>

          <div className="upload-warning" role="alert">
            Yukleme sirasinda bu sayfayi acik tutun. Telefonu kilitlerseniz veya
            uygulamadan cikarsaniz yukleme durabilir.
          </div>

          {notice ? (
            <div className={`banner ${notice.kind}`}>
              <span>{notice.text}</span>
              {notice.href ? (
                <a
                  className="banner-link"
                  href={notice.href}
                  rel="noreferrer"
                  target="_blank"
                >
                  {notice.linkLabel || "Aç"}
                </a>
              ) : null}
            </div>
          ) : null}

          <div>
            <label className="label" htmlFor="uploader-name">
              Ad soyad
            </label>
            <input
              className="text-input"
              disabled={isUploading}
              id="uploader-name"
              maxLength={80}
              onChange={(event) => setUploaderName(event.target.value)}
              placeholder="Istege bagli"
              type="text"
              value={uploaderName}
            />
          </div>

          <div>
            <label className="label" htmlFor="media-files">
              Dosyalar
            </label>
            <input
              accept={config?.acceptAttribute}
              className="file-input"
              disabled={isBooting || isUploading || !healthReady}
              id="media-files"
              multiple
              onChange={handleFileSelection}
              ref={fileInputRef}
              type="file"
            />
            <div className="hint">
              {config
                ? `Bir secimde en fazla ${config.maxFilesPerRequest} dosya gonderebilirsin.`
                : "Yukleme kurallari aliniyor..."}
            </div>
          </div>

          <div className="actions">
            <button
              className="button secondary"
              disabled={isUploading || selectedFiles.length === 0}
              onClick={resetSelection}
              type="button"
            >
              Listeyi temizle
            </button>
          </div>
        </div>

        <aside className="stack">
          <div className="panel">
            <h2>Kurallar</h2>
            <div className="stats">
              <div className="stat">
                <span className="stat-label">Fotoğraf limiti</span>
                <strong>{config ? formatBytes(config.maxImageSizeBytes) : "..."}</strong>
              </div>
              <div className="stat">
                <span className="stat-label">Video limiti</span>
                <strong>{config ? formatBytes(config.maxVideoSizeBytes) : "..."}</strong>
              </div>
              <div className="stat">
                <span className="stat-label">Eşzamanlı yükleme</span>
                <strong>{MAX_PARALLEL_UPLOADS} dosya</strong>
              </div>
              <div className="stat">
                <span className="stat-label">Tek seçim limiti</span>
                <strong>{config?.maxFilesPerRequest ?? "..."}</strong>
              </div>
            </div>
            <div className="meta-list">
              <div className="meta-item">
                <span>Yükleme modu</span>
                <strong>{getModeLabel(config?.service.mode)}</strong>
              </div>
              <div className="meta-item">
                <span>Parça boyutu</span>
                <strong>{config ? formatBytes(config.uploadChunkSizeBytes) : "..."}</strong>
              </div>
            </div>
          </div>

          <div className="panel">
            <h2>Kuyruk</h2>
            <div className="queue-summary">
              <div className="queue-pill">Toplam: {selectedFiles.length}</div>
              <div className="queue-pill">Sırada: {pendingCount}</div>
              <div className="queue-pill">Yükleniyor: {uploadingCount}</div>
              <button
                aria-pressed={showCompletedGallery}
                className={`queue-pill queue-pill-button${
                  completedCount > 0 && !isUploading ? " is-ready" : ""
                }${showCompletedGallery ? " is-active" : ""}`}
                disabled={isUploading || completedCount === 0}
                onClick={() => setShowCompletedGallery((current) => !current)}
                type="button"
              >
                Yuklenenleri gor: {completedCount}
              </button>
              <div className="queue-pill">Hata: {failedCount}</div>
            </div>

            {completedCount > 0 ? (
              <div className={`completed-summary${isUploading ? " is-disabled" : ""}`}>
                <div>
                  <strong>Yuklenen dosyalar hazir</strong>
                  <div className="completed-summary-text">
                    {completedCount} dosya yuklendi. Istersen simdi kontrol edebilirsin.
                  </div>
                </div>
                <div className="completed-summary-actions">
                  <button
                    className={`completed-summary-button${showCompletedGallery ? " is-active" : ""}`}
                    disabled={isUploading}
                    onClick={() => setShowCompletedGallery((current) => !current)}
                    type="button"
                  >
                    {showCompletedGallery ? "Galeriyi gizle" : "Yuklenenleri gor"}
                  </button>
                  {notice?.href ? (
                    <a
                      className="completed-summary-link"
                      href={notice.href}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Drive klasorunu ac
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}

            {selectedFiles.length === 0 ? (
              <div className="empty-state">
                Henüz dosya seçilmedi. Kuyruğu görmek için dosyalarını seç.
              </div>
            ) : showCompletedGallery ? (
              <div className="completed-gallery-wrap">
                <div className="completed-gallery-title">Yuklenen dosyalar</div>
                <div className="completed-gallery">
                {completedFiles.map((selectedFile) => (
                  <div className="completed-card" key={selectedFile.id}>
                    <div className="completed-card-preview">
                      {selectedFile.previewUrl && selectedFile.previewKind === "image" ? (
                        <>
                          {/* Blob preview icin img gerekli */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img alt={selectedFile.file.name} src={selectedFile.previewUrl} />
                        </>
                      ) : selectedFile.previewUrl && selectedFile.previewKind === "video" ? (
                        <video
                          controls
                          muted
                          playsInline
                          preload="metadata"
                          src={selectedFile.previewUrl}
                        />
                      ) : (
                        <div className="file-preview-fallback">Dosya</div>
                      )}
                    </div>
                    <div className="completed-card-name">{selectedFile.file.name}</div>
                  </div>
                ))}
              </div>
              </div>
            ) : visibleQueueFiles.length === 0 ? (
              <div className="empty-state">
                Kuyruk tamamlandı. {completedCount} dosya yüklendi, {failedCount} dosya
                hata verdi.
              </div>
            ) : (
              <>
                <div className="file-list">
                  {visibleQueueFiles.map((selectedFile) => (
                    <div className="file-row" key={selectedFile.id}>
                      <div className="file-row-top">
                        <div className="file-row-main">
                          <div className="file-preview">
                            {selectedFile.previewUrl && selectedFile.previewKind === "image" ? (
                              <>
                                {/* Blob preview icin img gerekli */}
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img alt={selectedFile.file.name} src={selectedFile.previewUrl} />
                              </>
                            ) : selectedFile.previewUrl &&
                              selectedFile.previewKind === "video" ? (
                              <video muted playsInline preload="metadata" src={selectedFile.previewUrl} />
                            ) : (
                              <div className="file-preview-fallback">Dosya</div>
                            )}
                          </div>
                          <div>
                            <p className="file-row-name">{selectedFile.file.name}</p>
                            <div className="file-row-meta">
                              {formatBytes(selectedFile.file.size)}
                              {selectedFile.file.type ? ` - ${selectedFile.file.type}` : ""}
                            </div>
                          </div>
                        </div>
                        <div className={`status-text ${selectedFile.status}`}>
                          {selectedFile.statusText}
                        </div>
                      </div>
                      <div className="progress-track" aria-hidden="true">
                        <div
                          className="progress-fill"
                          style={{ width: `${selectedFile.progress}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {hiddenQueueCount > 0 ? (
                  <div className="queue-note">
                    Ekranda en fazla {MAX_VISIBLE_QUEUE_ITEMS} dosya gösteriliyor. Kuyrukta{" "}
                    {hiddenQueueCount} dosya daha bekliyor.
                  </div>
                ) : null}
              </>
            )}
          </div>
        </aside>
      </section>
    </main>
  );
}
