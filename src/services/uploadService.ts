import { getDownloadURL, ref, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import { auth, storage } from '../lib/firebase';
import type {
  AdminAiSettings,
  AiAssistantResponse,
  AiContentSuggestions,
  AspectRatio,
  AuthorizedSourceVerification,
  BackendJobSnapshot,
  CaptionStyle,
  CaptionStyleConfig,
  ExportJobSnapshot,
  ExportPreset,
  ExportQuality,
  Phase2PipelinePlan,
  ProcessingMode,
  ProjectConfigInput,
  StorageProvider,
  SubtitleCue,
  UploadConfigResponse,
  VideoTranscript,
  YouTubeVideoMetadata,
} from '../types/models';

export interface UploadProgressState {
  bytesTransferred: number;
  totalBytes: number;
  percentage: number;
}

export interface UploadResult {
  downloadUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
}

export interface ActiveUploadHandle {
  cancel: () => void;
  promise: Promise<UploadResult>;
}

export interface Phase2ArchitectureStatus {
  phase: number;
  aiEngineConfigured: boolean;
  geminiModel: string;
  transcribeModel: string;
  enabledModels?: string[];
  ffmpegWorkerConfigured: boolean;
  processingMode: ProcessingMode;
  supportedAspectRatios: AspectRatio[];
  supportedCaptionLanguages: string[];
  supportedCaptionStyles: CaptionStyle[];
  supportedModels: Array<{ id: string; label: string; description: string }>;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  let token = '';
  if (currentUser) {
    try {
      token = await currentUser.getIdToken();
    } catch {
      // ignore
    }
  }
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function fetchUploadConfig(): Promise<UploadConfigResponse> {
  const response = await fetch('/api/config/upload');
  if (!response.ok) {
    throw new Error('Unable to load backend upload configuration.');
  }
  return (await response.json()) as UploadConfigResponse;
}

export async function fetchPhase2Architecture(): Promise<Phase2ArchitectureStatus> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/architecture/phase2', { headers });
  if (!response.ok) {
    throw new Error('Unable to load AI engine configuration.');
  }
  return (await response.json()) as Phase2ArchitectureStatus;
}

export function probeVideoDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
    };

    const timeoutId = window.setTimeout(() => {
      cleanup();
      resolve(0);
    }, 8000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timeoutId);
      const duration = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      cleanup();
      resolve(duration);
    };

    video.onerror = () => {
      window.clearTimeout(timeoutId);
      cleanup();
      resolve(0);
    };

    video.src = objectUrl;
  });
}

function mapStorageError(error: unknown): Error {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';
  const message = error instanceof Error ? error.message : String(error);

  if (code === 'storage/canceled') {
    return new Error('Upload cancelled by user.');
  }
  if (code === 'storage/unauthorized') {
    return new Error(
      'Cloud Storage access denied (storage/unauthorized). Enable Firebase Storage rules for authenticated users in your Firebase Console.'
    );
  }
  if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
    return new Error(
      'Cloud Storage bucket is not provisioned yet. Enable Storage in the Firebase Console or configure GCS_BUCKET_NAME on the backend.'
    );
  }
  if (code === 'storage/retry-limit-exceeded') {
    return new Error(
      'Cloud Storage upload timed out. Check your connection or verify Firebase Storage is enabled and CORS allows this origin.'
    );
  }
  if (code === 'storage/unknown' || message.toLowerCase().includes('cors')) {
    return new Error(
      'Cloud Storage is not configured or reachable from this browser origin. Enable Firebase Storage & CORS in Firebase Console, or configure GCS_BUCKET_NAME on the backend.'
    );
  }
  return new Error(message || 'Video upload failed.');
}

async function uploadChunksToGcsResumable(
  resumableUri: string,
  file: File,
  chunkSizeBytes: number,
  onProgress: (progress: UploadProgressState) => void,
  signal: AbortSignal
): Promise<void> {
  const totalBytes = file.size;
  let offset = 0;

  while (offset < totalBytes) {
    if (signal.aborted) {
      throw new Error('Upload cancelled by user.');
    }
    const end = Math.min(offset + chunkSizeBytes, totalBytes);
    const chunkBlob = file.slice(offset, end);

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', resumableUri, true);
      xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');
      xhr.setRequestHeader('Content-Range', `bytes ${offset}-${end - 1}/${totalBytes}`);

      const abortListener = () => {
        xhr.abort();
        reject(new Error('Upload cancelled by user.'));
      };
      signal.addEventListener('abort', abortListener, { once: true });

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const uploaded = Math.min(offset + event.loaded, totalBytes);
          onProgress({
            bytesTransferred: uploaded,
            totalBytes,
            percentage: Math.round((uploaded / totalBytes) * 100),
          });
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', abortListener);
        if (xhr.status === 200 || xhr.status === 201 || xhr.status === 308) {
          resolve();
        } else {
          reject(new Error(`Cloud Storage returned HTTP ${xhr.status} during chunk upload.`));
        }
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', abortListener);
        reject(new Error('Network or CORS error while streaming chunk to Cloud Storage.'));
      };

      xhr.send(chunkBlob);
    });

    offset = end;
    onProgress({
      bytesTransferred: offset,
      totalBytes,
      percentage: Math.round((offset / totalBytes) * 100),
    });
  }
}

export function startResumableVideoUpload(params: {
  projectId: string;
  file: File;
  chunkSizeBytes: number;
  onProgress: (progress: UploadProgressState) => void;
}): ActiveUploadHandle {
  const abortController = new AbortController();
  let firebaseTask: UploadTask | null = null;
  let cancelled = false;

  const cancel = () => {
    cancelled = true;
    abortController.abort();
    if (firebaseTask) {
      firebaseTask.cancel();
    }
  };

  const promise = (async (): Promise<UploadResult> => {
    const headers = await getAuthHeaders();

    const sessionRes = await fetch('/api/uploads/session', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        projectId: params.projectId,
        fileName: params.file.name,
        fileSize: params.file.size,
        contentType: params.file.type || 'video/mp4',
      }),
      signal: abortController.signal,
    });

    const sessionData = (await sessionRes.json()) as {
      provider?: StorageProvider;
      storagePath?: string;
      resumableUploadUri?: string | null;
      publicObjectUrl?: string;
      error?: string;
      code?: string;
    };

    if (!sessionRes.ok || !sessionData.storagePath || !sessionData.provider) {
      throw new Error(
        sessionData.error ||
          'Cloud storage is not configured on the backend. Please configure Firebase Storage or GCS_BUCKET_NAME.'
      );
    }

    if (cancelled) {
      throw new Error('Upload cancelled by user.');
    }

    if (sessionData.provider === 'gcs' && sessionData.resumableUploadUri) {
      await uploadChunksToGcsResumable(
        sessionData.resumableUploadUri,
        params.file,
        params.chunkSizeBytes,
        params.onProgress,
        abortController.signal
      );

      return {
        downloadUrl: sessionData.publicObjectUrl || sessionData.storagePath,
        storagePath: sessionData.storagePath,
        storageProvider: 'gcs',
      };
    }

    const storageRef = ref(storage, sessionData.storagePath);
    firebaseTask = uploadBytesResumable(storageRef, params.file, {
      contentType: params.file.type || 'video/mp4',
    });

    return await new Promise<UploadResult>((resolve, reject) => {
      if (!firebaseTask) {
        reject(new Error('Failed to initialize Firebase Storage upload task.'));
        return;
      }

      let lastBytes = 0;
      const stallTimer = window.setTimeout(() => {
        if (lastBytes === 0 && !cancelled) {
          firebaseTask?.cancel();
          reject(
            new Error(
              'Cloud Storage upload did not receive a response. Ensure Firebase Storage is initialized in your Firebase Console and bucket CORS is configured.'
            )
          );
        }
      }, 20000);

      firebaseTask.on(
        'state_changed',
        (snapshot) => {
          lastBytes = snapshot.bytesTransferred;
          if (snapshot.bytesTransferred > 0) {
            window.clearTimeout(stallTimer);
          }
          const percentage =
            snapshot.totalBytes > 0
              ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
              : 0;
          params.onProgress({
            bytesTransferred: snapshot.bytesTransferred,
            totalBytes: snapshot.totalBytes,
            percentage,
          });
        },
        (err) => {
          window.clearTimeout(stallTimer);
          reject(mapStorageError(err));
        },
        async () => {
          window.clearTimeout(stallTimer);
          try {
            const downloadUrl = await getDownloadURL(firebaseTask!.snapshot.ref);
            resolve({
              downloadUrl,
              storagePath: sessionData.storagePath!,
              storageProvider: 'firebase_storage',
            });
          } catch (urlError) {
            reject(mapStorageError(urlError));
          }
        }
      );
    });
  })();

  return { cancel, promise };
}

export async function startPhase2VideoAnalysis(params: {
  projectId: string;
  jobId: string;
  originalFileName: string;
  originalVideoUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
  config: ProjectConfigInput;
}): Promise<{
  accepted: boolean;
  duplicate: boolean;
  message: string;
  processingMode: ProcessingMode;
  job: BackendJobSnapshot;
  pipelinePlan: Phase2PipelinePlan;
}> {
  const headers = await getAuthHeaders();

  const res = await fetch(`/api/projects/${encodeURIComponent(params.projectId)}/analyze`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...params.config,
      jobId: params.jobId,
      originalFileName: params.originalFileName,
      originalVideoUrl: params.originalVideoUrl,
      storagePath: params.storagePath,
      storageProvider: params.storageProvider,
    }),
  });

  const data = (await res.json()) as {
    accepted?: boolean;
    duplicate?: boolean;
    message?: string;
    processingMode?: ProcessingMode;
    job?: BackendJobSnapshot;
    pipelinePlan?: Phase2PipelinePlan;
    error?: string;
  };

  if (!res.ok || !data.job || !data.pipelinePlan) {
    throw new Error(data.error || 'Failed to start AI video analysis.');
  }

  return {
    accepted: Boolean(data.accepted),
    duplicate: Boolean(data.duplicate),
    message: data.message || 'Queued for AI video analysis.',
    processingMode: data.processingMode || data.job.processingMode,
    job: data.job,
    pipelinePlan: data.pipelinePlan,
  };
}

export async function fetchBackendJobs(): Promise<{
  jobs: BackendJobSnapshot[];
  processingMode: ProcessingMode;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/jobs', { headers });
  if (!res.ok) {
    throw new Error('Unable to fetch processing jobs.');
  }
  return (await res.json()) as { jobs: BackendJobSnapshot[]; processingMode: ProcessingMode };
}

export async function retryBackendJob(jobId: string): Promise<BackendJobSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    headers,
  });
  const data = (await res.json()) as { job?: BackendJobSnapshot; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || 'Unable to retry job.');
  }
  return data.job;
}

export async function cancelBackendJob(jobId: string): Promise<BackendJobSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers,
  });
  const data = (await res.json()) as { job?: BackendJobSnapshot; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || 'Unable to cancel job.');
  }
  return data.job;
}

export async function fetchProjectTranscript(projectId: string): Promise<VideoTranscript | null> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/transcript`, { headers });
  if (res.status === 404) return null;
  const data = (await res.json()) as { transcript?: VideoTranscript; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load transcript.');
  }
  return data.transcript || null;
}

export async function rerenderClipRequest(params: {
  projectId: string;
  clipId: string;
  originalFileName: string;
  originalVideoUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
  startTime: number;
  endTime: number;
  aspectRatio: AspectRatio;
  cropXOffset: number;
  captionsEnabled: boolean;
  captionStyle: CaptionStyle;
  captionConfig?: Partial<CaptionStyleConfig>;
  customCues?: SubtitleCue[];
}): Promise<{
  videoUrl: string;
  thumbnailUrl: string;
  subtitleSrtUrl: string;
  subtitleVttUrl: string;
  width: number;
  height: number;
  fps: number;
  cropXOffset: number;
  framingMode: 'manual';
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/projects/${encodeURIComponent(params.projectId)}/clips/${encodeURIComponent(params.clipId)}/rerender`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    }
  );
  const data = (await res.json()) as {
    videoUrl?: string;
    thumbnailUrl?: string;
    subtitleSrtUrl?: string;
    subtitleVttUrl?: string;
    width?: number;
    height?: number;
    fps?: number;
    cropXOffset?: number;
    framingMode?: 'manual';
    error?: string;
  };
  if (!res.ok || !data.videoUrl) {
    throw new Error(data.error || 'Failed to re-render clip with FFmpeg.');
  }
  return {
    videoUrl: data.videoUrl,
    thumbnailUrl: data.thumbnailUrl || '',
    subtitleSrtUrl: data.subtitleSrtUrl || '',
    subtitleVttUrl: data.subtitleVttUrl || '',
    width: data.width || 1080,
    height: data.height || 1920,
    fps: data.fps || 30,
    cropXOffset: data.cropXOffset ?? params.cropXOffset,
    framingMode: 'manual',
  };
}

// ==================================================
// PHASE 3 API CLIENTS
// ==================================================

export async function askClipAssistant(params: {
  projectId: string;
  clipId: string;
  prompt: string;
  projectName: string;
  videoType: string;
  targetPlatform: string;
  captionLanguage: string;
  videoDurationSeconds: number;
  clipTitle: string;
  clipStartSeconds: number;
  clipEndSeconds: number;
  clipAspectRatio: AspectRatio;
  currentCues: SubtitleCue[];
  geminiModel?: string;
}): Promise<AiAssistantResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/projects/${encodeURIComponent(params.projectId)}/clips/${encodeURIComponent(params.clipId)}/assistant`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    }
  );
  const data = (await res.json()) as { suggestion?: AiAssistantResponse; error?: string };
  if (!res.ok || !data.suggestion) {
    throw new Error(data.error || 'AI assistant request failed.');
  }
  return data.suggestion;
}

export async function generateClipContent(params: {
  projectId: string;
  clipId: string;
  projectName: string;
  videoType: string;
  targetPlatform: string;
  captionLanguage: string;
  clipTitle: string;
  clipStartSeconds: number;
  clipEndSeconds: number;
  geminiModel?: string;
}): Promise<AiContentSuggestions> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/projects/${encodeURIComponent(params.projectId)}/clips/${encodeURIComponent(params.clipId)}/content`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    }
  );
  const data = (await res.json()) as { content?: AiContentSuggestions; error?: string };
  if (!res.ok || !data.content) {
    throw new Error(data.error || 'Failed to generate AI clip content suggestions.');
  }
  return data.content;
}

export async function startClipExport(params: {
  exportId?: string;
  projectId: string;
  clipId: string;
  clipTitle: string;
  originalFileName: string;
  originalVideoUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
  startTime: number;
  endTime: number;
  cropXOffset: number;
  preset: ExportPreset;
  quality: ExportQuality;
  captionsEnabled: boolean;
  captionStyle: CaptionStyle;
  captionConfig?: Partial<CaptionStyleConfig>;
  customCues?: SubtitleCue[];
  sourceWidth?: number;
  sourceHeight?: number;
  customCrf?: number;
  customFps?: number;
}): Promise<ExportJobSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/projects/${encodeURIComponent(params.projectId)}/clips/${encodeURIComponent(params.clipId)}/export`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    }
  );
  const data = (await res.json()) as { exportJob?: ExportJobSnapshot; error?: string };
  if (!res.ok || !data.exportJob) {
    throw new Error(data.error || 'Failed to queue clip export.');
  }
  return data.exportJob;
}

export async function fetchBackendExports(): Promise<ExportJobSnapshot[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/exports', { headers });
  if (!res.ok) {
    throw new Error('Unable to load export jobs.');
  }
  const data = (await res.json()) as { exports?: ExportJobSnapshot[] };
  return data.exports || [];
}

export async function retryBackendExport(exportId: string): Promise<ExportJobSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/exports/${encodeURIComponent(exportId)}/retry`, {
    method: 'POST',
    headers,
  });
  const data = (await res.json()) as { exportJob?: ExportJobSnapshot; error?: string };
  if (!res.ok || !data.exportJob) {
    throw new Error(data.error || 'Failed to retry export.');
  }
  return data.exportJob;
}

export async function downloadClipsBulkZip(
  clips: Array<{ clipId: string; projectId: string; title: string; videoUrl: string }>
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/clips/bulk-zip', {
    method: 'POST',
    headers,
    body: JSON.stringify({ clips }),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Failed to package clips ZIP archive.');
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `clippilot-clips-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function deleteBackendProjectArtifacts(projectId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/artifacts`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to remove backend project artifacts.');
  }
}

export async function deleteBackendAccountData(): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/account/data', {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to delete backend storage files.');
  }
}

export async function fetchAdminAiSettings(): Promise<{
  isAdmin: boolean;
  settings: AdminAiSettings;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/ai-settings', { headers });
  const data = (await res.json()) as {
    isAdmin?: boolean;
    settings?: AdminAiSettings;
    error?: string;
  };
  if (!res.ok || !data.settings) {
    throw new Error(data.error || 'Unable to fetch AI configuration.');
  }
  return {
    isAdmin: Boolean(data.isAdmin),
    settings: data.settings,
  };
}

export async function saveAdminAiSettings(
  updates: Partial<AdminAiSettings>
): Promise<AdminAiSettings> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/ai-settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify(updates),
  });
  const data = (await res.json()) as { settings?: AdminAiSettings; error?: string };
  if (!res.ok || !data.settings) {
    throw new Error(data.error || 'Unable to update AI configuration.');
  }
  return data.settings;
}

export async function inspectYouTubeUrl(url: string): Promise<YouTubeVideoMetadata> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/youtube/inspect', {
    method: 'POST',
    headers,
    body: JSON.stringify({ url }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    metadata?: YouTubeVideoMetadata;
    error?: string;
  };
  if (!res.ok || !data.metadata) {
    throw new Error(data.error || 'Unable to retrieve YouTube video information.');
  }
  return data.metadata;
}

export async function verifyAuthorizedSource(params: {
  projectId: string;
  sourceUrl: string;
}): Promise<AuthorizedSourceVerification> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/youtube/verify-source', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    source?: AuthorizedSourceVerification;
    error?: string;
  };
  if (!res.ok || !data.source) {
    throw new Error(data.error || 'Unable to verify authorized cloud storage video source.');
  }
  return data.source;
}

