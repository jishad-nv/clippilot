import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileVideo,
  Film,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react';
import { ClipPreviewModal } from '../../components/ClipPreviewModal';
import { ProcessingStatusPanel } from '../../components/ProcessingStatusPanel';
import { YouTubeImportSection } from '../../components/YouTubeImportSection';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import {
  createJobDoc,
  createProjectDoc,
  updateProjectDoc,
} from '../../services/firestoreService';
import {
  probeVideoDuration,
  startPhase2VideoAnalysis,
  startResumableVideoUpload,
  type ActiveUploadHandle,
  type UploadProgressState,
} from '../../services/uploadService';
import {
  ASPECT_RATIOS,
  CAPTION_LANGUAGES,
  CAPTION_STYLES,
  CLIP_COUNT_OPTIONS,
  CLIP_DURATION_PRESETS,
  SUPPORTED_GEMINI_MODELS,
  TARGET_PLATFORMS,
  VIDEO_TYPES,
  type AspectRatio,
  type CaptionLanguage,
  type CaptionStyle,
  type ClipCountOption,
  type Phase2PipelinePlan,
  type StorageProvider,
  type TargetPlatform,
  type VideoClip,
  type VideoType,
} from '../../types/models';
import {
  formatDuration,
  formatFileSize,
  generateSafeId,
  sanitizeProjectNameFromFilename,
  validateProjectConfig,
  validateVideoFile,
} from '../../utils/validation';

type UploadPhase = 'idle' | 'probing' | 'uploading' | 'uploaded' | 'error' | 'cancelled';

interface UploadedProjectMeta {
  projectId: string;
  originalFileName: string;
  originalVideoUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
}

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

export const NewProjectPage: React.FC = () => {
  const { user, profile } = useAuth();
  const {
    uploadConfig,
    reloadUploadConfig,
    backendJobs,
    clips,
    phase2Engine,
    refreshJobs,
    retryJob,
    cancelJob,
  } = useWorkspace();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadHandleRef = useRef<ActiveUploadHandle | null>(null);

  const [importMode, setImportMode] = useState<'upload' | 'youtube'>('upload');
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [uploadPhase, setUploadPhase] = useState<UploadPhase>('idle');
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState>({
    bytesTransferred: 0,
    totalBytes: 0,
    percentage: 0,
  });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedMeta, setUploadedMeta] = useState<UploadedProjectMeta | null>(null);

  // Project Configuration State
  const [projectName, setProjectName] = useState('');
  const [videoType, setVideoType] = useState<VideoType>('Podcast');
  const [targetPlatform, setTargetPlatform] = useState<TargetPlatform>('YouTube Shorts');
  const [clipDurationPreset, setClipDurationPreset] = useState<number | 'custom'>(30);
  const [customClipDuration, setCustomClipDuration] = useState<number>(45);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16 Vertical');
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(true);
  const [captionLanguage, setCaptionLanguage] = useState<CaptionLanguage>('English');
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>('Minimal White');
  const [geminiModel, setGeminiModel] = useState<string>(SUPPORTED_GEMINI_MODELS[0].id);
  const [numberOfClips, setNumberOfClips] = useState<ClipCountOption>('5');
  const prefsHydratedRef = useRef(false);

  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [phase2Plan, setPhase2Plan] = useState<Phase2PipelinePlan | null>(null);
  const [phase2Message, setPhase2Message] = useState<string | null>(null);
  const [previewClip, setPreviewClip] = useState<VideoClip | null>(null);

  useEffect(() => {
    if (phase2Engine?.geminiModel) {
      setGeminiModel((prev) => prev || phase2Engine.geminiModel);
    }
  }, [phase2Engine?.geminiModel]);

  useEffect(() => {
    if (prefsHydratedRef.current || !profile?.preferences) return;
    prefsHydratedRef.current = true;
    const prefs = profile.preferences;
    if (CLIP_DURATION_PRESETS.includes(prefs.defaultClipDuration as 15 | 30 | 45 | 60)) {
      setClipDurationPreset(prefs.defaultClipDuration);
    }
    if (prefs.defaultCaptionLanguage) {
      setCaptionLanguage(prefs.defaultCaptionLanguage);
    }
    if (prefs.defaultCaptionStyle) {
      setCaptionStyle(prefs.defaultCaptionStyle);
    }
    if (prefs.defaultExportFormat === 'YouTube Shorts') {
      setTargetPlatform('YouTube Shorts');
      setAspectRatio('9:16 Vertical');
    } else if (prefs.defaultExportFormat === 'Instagram Reels') {
      setTargetPlatform('Instagram Reels');
      setAspectRatio('9:16 Vertical');
    } else if (prefs.defaultExportFormat === 'Square') {
      setTargetPlatform('Instagram Reels');
      setAspectRatio('1:1 Square');
    } else if (prefs.defaultExportFormat === 'Landscape') {
      setAspectRatio('16:9 Landscape');
    }
  }, [profile?.preferences]);

  const effectiveClipDuration =
    clipDurationPreset === 'custom' ? customClipDuration : clipDurationPreset;

  const maxUploadBytes = uploadConfig?.maxUploadSizeBytes ?? 2048 * 1024 * 1024;
  const chunkSizeBytes = uploadConfig?.chunkSizeBytes ?? 8 * 1024 * 1024;

  const activeBackendJob =
    backendJobs.find((j) => activeJobId && j.jobId === activeJobId) ||
    (uploadedMeta ? backendJobs.find((j) => j.projectId === uploadedMeta.projectId) : undefined) ||
    null;

  const generatedClips = uploadedMeta
    ? clips.filter((c) => c.projectId === uploadedMeta.projectId)
    : activeBackendJob?.clips
      ? activeBackendJob.clips.map((c) => ({ ...c, createdAt: null }))
      : [];

  const handleFileSelection = async (file: File) => {
    setUploadError(null);
    setFormErrors([]);
    setPhase2Plan(null);
    setPhase2Message(null);
    setUploadedMeta(null);
    setActiveJobId(null);

    const validation = validateVideoFile(
      { name: file.name, size: file.size, type: file.type },
      maxUploadBytes
    );
    if (!validation.valid) {
      setSelectedFile(null);
      setUploadPhase('error');
      setUploadError(validation.error || 'Invalid video file.');
      return;
    }

    setSelectedFile(file);
    setProjectName(sanitizeProjectNameFromFilename(file.name));
    setUploadProgress({
      bytesTransferred: 0,
      totalBytes: file.size,
      percentage: 0,
    });
    setUploadPhase('probing');

    const durationSeconds = await probeVideoDuration(file);
    setVideoDuration(durationSeconds);
    setUploadPhase('idle');
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileSelection(file);
    }
  };

  const runCloudUpload = async (): Promise<UploadedProjectMeta | null> => {
    if (!selectedFile || !user) return null;

    if (uploadConfig && !uploadConfig.storage.configured) {
      setUploadPhase('error');
      setUploadError(uploadConfig.storage.message);
      return null;
    }

    const configInput = {
      projectName: projectName.trim(),
      videoType,
      targetPlatform,
      clipDuration: effectiveClipDuration,
      aspectRatio,
      captionsEnabled,
      captionLanguage,
      captionStyle,
      geminiModel,
      numberOfClips,
    };

    const configValidation = validateProjectConfig(configInput);
    if (!configValidation.valid) {
      setFormErrors(configValidation.errors);
      return null;
    }

    setFormErrors([]);
    setUploadError(null);
    setUploadPhase('uploading');

    const projectId = generateSafeId('proj');
    const handle = startResumableVideoUpload({
      projectId,
      file: selectedFile,
      chunkSizeBytes,
      onProgress: (progress) => {
        setUploadProgress(progress);
      },
    });
    uploadHandleRef.current = handle;

    try {
      const result = await handle.promise;
      const originalFileName = selectedFile.name.slice(0, 260);
      await createProjectDoc({
        projectId,
        userId: user.uid,
        projectName: configInput.projectName,
        originalFileName,
        originalVideoUrl: result.downloadUrl,
        storagePath: result.storagePath,
        storageProvider: result.storageProvider,
        fileSize: selectedFile.size,
        duration: videoDuration,
        videoType: configInput.videoType,
        targetPlatform: configInput.targetPlatform,
        clipDuration: configInput.clipDuration,
        aspectRatio: configInput.aspectRatio,
        captionsEnabled: configInput.captionsEnabled,
        captionLanguage: configInput.captionLanguage,
        captionStyle: configInput.captionStyle,
        geminiModel: configInput.geminiModel,
        numberOfClips: configInput.numberOfClips,
        projectStatus: 'uploaded',
        sourceType: 'file_upload',
        authorizedSourceType: 'owner_file_upload',
        authorizedSourceLabel: originalFileName,
      });

      const meta: UploadedProjectMeta = {
        projectId,
        originalFileName,
        originalVideoUrl: result.downloadUrl,
        storagePath: result.storagePath,
        storageProvider: result.storageProvider,
      };
      setUploadedMeta(meta);
      setUploadPhase('uploaded');
      return meta;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      if (msg.toLowerCase().includes('cancelled')) {
        setUploadPhase('cancelled');
      } else {
        setUploadPhase('error');
      }
      setUploadError(msg);
      return null;
    } finally {
      uploadHandleRef.current = null;
    }
  };

  const handleCancelUpload = () => {
    uploadHandleRef.current?.cancel();
  };

  const handleRetryUpload = () => {
    void runCloudUpload();
  };

  const handleResetFile = () => {
    uploadHandleRef.current?.cancel();
    setSelectedFile(null);
    setVideoDuration(0);
    setUploadPhase('idle');
    setUploadProgress({ bytesTransferred: 0, totalBytes: 0, percentage: 0 });
    setUploadError(null);
    setUploadedMeta(null);
    setActiveJobId(null);
    setPhase2Plan(null);
    setPhase2Message(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleAnalyzeVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedFile) return;

    const configInput = {
      projectName: projectName.trim(),
      videoType,
      targetPlatform,
      clipDuration: effectiveClipDuration,
      aspectRatio,
      captionsEnabled,
      captionLanguage,
      captionStyle,
      geminiModel,
      numberOfClips,
    };

    const validation = validateProjectConfig(configInput);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }
    setFormErrors([]);
    setAnalyzing(true);
    setUploadError(null);

    try {
      let meta = uploadedMeta;
      if (!meta) {
        meta = await runCloudUpload();
      } else {
        await updateProjectDoc(meta.projectId, configInput);
      }

      if (!meta) {
        setAnalyzing(false);
        return;
      }

      const jobId = generateSafeId('job');
      await createJobDoc({
        jobId,
        projectId: meta.projectId,
        userId: user.uid,
        status: 'Queued',
        progress: 2,
        errorMessage: '',
        stageMessage: 'Queued for AI video analysis and clipping.',
        geminiModel: configInput.geminiModel,
        attemptCount: 1,
        clipsGeneratedCount: 0,
      });

      await updateProjectDoc(meta.projectId, { projectStatus: 'Queued' });

      const response = await startPhase2VideoAnalysis({
        projectId: meta.projectId,
        jobId,
        originalFileName: meta.originalFileName,
        originalVideoUrl: meta.originalVideoUrl,
        storagePath: meta.storagePath,
        storageProvider: meta.storageProvider,
        config: configInput,
      });

      setActiveJobId(response.job.jobId);
      setPhase2Plan(response.pipelinePlan);
      setPhase2Message(response.message);
      await refreshJobs();
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to start AI video analysis.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            New Project & Video Import
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Upload a video from your device or import a YouTube video link to generate Shorts with Gemini AI and FFmpeg.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void reloadUploadConfig()}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#121626] px-3.5 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Check Storage Config
        </button>
      </div>

      {/* Source Selection Tabs: Option 1 Upload Video vs Option 2 Import from YouTube */}
      <div
        role="tablist"
        aria-label="Video import options"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={importMode === 'upload'}
          onClick={() => setImportMode('upload')}
          className={`flex items-start gap-3.5 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
            importMode === 'upload'
              ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
              : 'border-white/10 bg-[#121626] hover:border-white/25'
          }`}
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17]">
            <UploadCloud className="h-5 w-5 text-[#38BDF8]" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-[#F8FAFC]">
              Option 1: Upload Video
            </p>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Upload MP4, MOV, WEBM, or M4V files directly from your device.
            </p>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={importMode === 'youtube'}
          onClick={() => setImportMode('youtube')}
          className={`flex items-start gap-3.5 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
            importMode === 'youtube'
              ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
              : 'border-white/10 bg-[#121626] hover:border-white/25'
          }`}
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17]">
            <Youtube className="h-5 w-5 text-[#38BDF8]" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-[#F8FAFC]">
              Option 2: Import from YouTube
            </p>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Create Shorts from a YouTube URL with real metadata and authorized source access.
            </p>
          </div>
        </button>
      </div>

      {/* Explicit Storage Configuration Warning if Backend Reports Unconfigured */}
      {uploadConfig && !uploadConfig.storage.configured && (
        <div
          role="alert"
          className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-5 text-sm text-amber-200"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold text-[#F8FAFC]">Cloud Storage Setup Required</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-100/90">
                {uploadConfig.storage.message}
              </p>
            </div>
          </div>
        </div>
      )}

      {importMode === 'youtube' ? (
        <YouTubeImportSection />
      ) : (
        <>

      {/* Upload Dropzone */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              1. Select Source Video
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Supported formats: MP4, MOV, WEBM, M4V · Max size:{' '}
              <span className="font-mono-tabular text-[#F8FAFC]">
                {formatFileSize(maxUploadBytes)}
              </span>
            </p>
          </div>
          {uploadConfig && (
            <span className="text-xs text-[#94A3B8]">
              Storage:{' '}
              <span className="text-[#38BDF8]">
                {uploadConfig.storage.provider === 'gcs'
                  ? 'Google Cloud Storage'
                  : uploadConfig.storage.provider === 'firebase_storage'
                    ? 'Firebase Storage'
                    : 'Not Configured'}
              </span>
            </span>
          )}
        </div>

        {!selectedFile ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`mt-5 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
              dragActive
                ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
                : 'border-white/15 bg-[#0B0D17] hover:border-white/30'
            }`}
          >
            <UploadCloud className="h-10 w-10 text-[#38BDF8]" />
            <p className="mt-4 text-sm font-semibold text-[#F8FAFC]">
              Drag and drop your video file here
            </p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Streams directly from disk via resumable upload without loading into browser memory.
            </p>
            <input
              ref={fileInputRef}
              id="video-file-input"
              type="file"
              accept=".mp4,.mov,.webm,.m4v,video/mp4,video/quicktime,video/webm,video/x-m4v"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelection(file);
              }}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-5 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] transition-colors cursor-pointer"
            >
              Browse Files
            </button>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-white/10 bg-[#0B0D17] p-5">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#121626] border border-white/10">
                  <FileVideo className="h-5 w-5 text-[#38BDF8]" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                    {selectedFile.name}
                  </p>
                  <p className="mt-1 font-mono-tabular text-xs text-[#94A3B8]">
                    {formatFileSize(selectedFile.size)}
                    <span aria-hidden="true"> · </span>
                    {uploadPhase === 'probing'
                      ? 'Reading duration...'
                      : videoDuration > 0
                        ? `Duration ${formatDuration(videoDuration)}`
                        : 'Duration unavailable'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {uploadPhase === 'idle' && (
                  <button
                    type="button"
                    onClick={() => void runCloudUpload()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#0B0D17] hover:bg-[#38BDF8]/90 transition-colors cursor-pointer"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    Start Upload
                  </button>
                )}

                {uploadPhase === 'uploading' && (
                  <button
                    type="button"
                    onClick={handleCancelUpload}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel Upload
                  </button>
                )}

                {(uploadPhase === 'error' || uploadPhase === 'cancelled') && (
                  <button
                    type="button"
                    onClick={handleRetryUpload}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Upload
                  </button>
                )}

                {uploadPhase !== 'uploading' && (
                  <button
                    type="button"
                    onClick={handleResetFile}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#121626] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    Change File
                  </button>
                )}
              </div>
            </div>

            {/* Real Resumable Upload Progress */}
            {(uploadPhase === 'uploading' || uploadPhase === 'uploaded') && (
              <div className="mt-5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#F8FAFC]">
                    {uploadPhase === 'uploaded'
                      ? 'Uploaded to cloud storage'
                      : 'Uploading video stream...'}
                  </span>
                  <span className="font-mono-tabular text-[#38BDF8]">
                    {formatFileSize(uploadProgress.bytesTransferred)} /{' '}
                    {formatFileSize(uploadProgress.totalBytes)} ({uploadProgress.percentage}%)
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#121626]">
                  <div
                    className={`h-full transition-all duration-150 ${
                      uploadPhase === 'uploaded' ? 'bg-emerald-400' : 'bg-[#8B5CF6]'
                    }`}
                    style={{ width: `${uploadProgress.percentage}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {uploadError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <p className="font-semibold">Action could not complete</p>
                <p className="mt-1 text-xs leading-relaxed text-rose-200/90">{uploadError}</p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Project Settings Form (Shown after selecting a valid video) */}
      {selectedFile && (
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="border-b border-white/10 pb-4">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              2. AI Analysis & Render Configuration
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Configure Gemini highlight detection, caption styling, and FFmpeg output specs.
            </p>
          </div>

          {formErrors.length > 0 && (
            <div
              role="alert"
              className="mt-5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
            >
              <ul className="list-disc space-y-1 pl-4">
                {formErrors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <form onSubmit={handleAnalyzeVideo} className="mt-6 space-y-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="project-name" className="block text-xs font-medium text-[#94A3B8]">
                  Project Name
                </label>
                <input
                  id="project-name"
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  maxLength={160}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="video-type" className="block text-xs font-medium text-[#94A3B8]">
                  Video Type
                </label>
                <select
                  id="video-type"
                  value={videoType}
                  onChange={(e) => setVideoType(e.target.value as VideoType)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                >
                  {VIDEO_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="target-platform" className="block text-xs font-medium text-[#94A3B8]">
                  Target Platform
                </label>
                <select
                  id="target-platform"
                  value={targetPlatform}
                  onChange={(e) => setTargetPlatform(e.target.value as TargetPlatform)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                >
                  {TARGET_PLATFORMS.map((platform) => (
                    <option key={platform} value={platform}>
                      {platform}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="aspect-ratio" className="block text-xs font-medium text-[#94A3B8]">
                  Aspect Ratio
                </label>
                <select
                  id="aspect-ratio"
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                >
                  {ASPECT_RATIOS.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}
                    </option>
                  ))}
                </select>
              </div>

              {/* Clip Duration */}
              <div>
                <span className="block text-xs font-medium text-[#94A3B8]">Clip Duration</span>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {CLIP_DURATION_PRESETS.map((seconds) => (
                    <button
                      key={seconds}
                      type="button"
                      onClick={() => setClipDurationPreset(seconds)}
                      className={`rounded-lg border px-3 py-2 font-mono-tabular text-xs font-medium transition-colors cursor-pointer ${
                        clipDurationPreset === seconds
                          ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                          : 'border-white/15 bg-[#0B0D17] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {seconds}s
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setClipDurationPreset('custom')}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      clipDurationPreset === 'custom'
                        ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                        : 'border-white/15 bg-[#0B0D17] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Custom
                  </button>
                </div>
                {clipDurationPreset === 'custom' && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <label htmlFor="custom-duration" className="text-xs text-[#94A3B8]">
                      Seconds (5–600):
                    </label>
                    <input
                      id="custom-duration"
                      type="number"
                      min={5}
                      max={600}
                      value={customClipDuration}
                      onChange={(e) => setCustomClipDuration(Number(e.target.value))}
                      className="w-24 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-1.5 font-mono-tabular text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Number of Clips */}
              <div>
                <label htmlFor="number-of-clips" className="block text-xs font-medium text-[#94A3B8]">
                  Number of Clips
                </label>
                <select
                  id="number-of-clips"
                  value={numberOfClips}
                  onChange={(e) => setNumberOfClips(e.target.value as ClipCountOption)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                >
                  {CLIP_COUNT_OPTIONS.map((count) => (
                    <option key={count} value={count}>
                      {count === 'Let AI decide' ? 'Let AI decide' : `${count} clips`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Captions Toggle */}
              <div>
                <span className="block text-xs font-medium text-[#94A3B8]">Captions</span>
                <div className="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCaptionsEnabled(true)}
                    className={`flex-1 rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      captionsEnabled
                        ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                        : 'border-white/15 bg-[#0B0D17] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Enable Captions
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaptionsEnabled(false)}
                    className={`flex-1 rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      !captionsEnabled
                        ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                        : 'border-white/15 bg-[#0B0D17] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Disable Captions
                  </button>
                </div>
              </div>

              {/* Caption Language */}
              <div>
                <label htmlFor="caption-language" className="block text-xs font-medium text-[#94A3B8]">
                  Caption Language
                </label>
                <select
                  id="caption-language"
                  disabled={!captionsEnabled}
                  value={captionLanguage}
                  onChange={(e) => setCaptionLanguage(e.target.value as CaptionLanguage)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] disabled:opacity-50 focus:border-[#8B5CF6] focus:outline-none"
                >
                  {CAPTION_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>

              {/* Caption Style */}
              <div>
                <label htmlFor="caption-style" className="block text-xs font-medium text-[#94A3B8]">
                  Caption Style Preset
                </label>
                <select
                  id="caption-style"
                  disabled={!captionsEnabled}
                  value={captionStyle}
                  onChange={(e) => setCaptionStyle(e.target.value as CaptionStyle)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] disabled:opacity-50 focus:border-[#8B5CF6] focus:outline-none"
                >
                  {CAPTION_STYLES.map((style) => (
                    <option key={style} value={style}>
                      {style}
                    </option>
                  ))}
                </select>
              </div>

              {/* Gemini Model */}
              <div>
                <label htmlFor="gemini-model" className="block text-xs font-medium text-[#94A3B8]">
                  Gemini Analysis Model
                </label>
                <select
                  id="gemini-model"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                >
                  {SUPPORTED_GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center">
              <p className="text-xs text-[#94A3B8]">
                {uploadedMeta
                  ? 'Video uploaded and saved. Click "Analyze My Video" to extract, score, cut, and caption clips.'
                  : 'Clicking "Analyze My Video" streams your file to cloud storage first, then runs AI clipping.'}
              </p>

              <button
                type="submit"
                disabled={analyzing || uploadPhase === 'uploading'}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-6 py-3 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {analyzing || uploadPhase === 'uploading' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4 text-[#38BDF8]" />
                )}
                Analyze My Video
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Live Backend Processing Status */}
      {activeBackendJob && (
        <ProcessingStatusPanel
          job={activeBackendJob}
          onRetry={retryJob}
          onCancel={cancelJob}
        />
      )}

      {/* Pipeline Confirmation Details when queued */}
      {phase2Plan && phase2Message && !activeBackendJob && (
        <div className="rounded-xl border border-[#38BDF8]/30 bg-[#121626] p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#38BDF8]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#F8FAFC]">
                AI Analysis & Clipping Started
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{phase2Message}</p>
            </div>
          </div>
        </div>
      )}

      {/* Generated Clips Inline Results */}
      {generatedClips.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Generated Short Clips ({generatedClips.length})
              </h2>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                Rendered MP4 clips with normalized audio, smart framing, and captions.
              </p>
            </div>
            <Link
              to="/dashboard/clips"
              className="text-xs font-semibold text-[#38BDF8] hover:underline"
            >
              Open Full Clips Library
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {generatedClips.map((clip) => {
              const dur = Math.max(0, Math.round(clip.endTime - clip.startTime));
              return (
                <article
                  key={clip.clipId}
                  className="flex flex-col justify-between overflow-hidden rounded-xl border border-white/10 bg-[#0B0D17]"
                >
                  <div>
                    <div className="relative aspect-video w-full overflow-hidden bg-[#121626]">
                      {clip.thumbnailUrl ? (
                        <img
                          src={clip.thumbnailUrl}
                          alt={clip.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#121626] to-[#0B0D17]">
                          <Film className="h-8 w-8 text-[#94A3B8]" />
                        </div>
                      )}
                    </div>

                    <div className="p-4">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono-tabular text-[#38BDF8]">
                          {formatDuration(clip.startTime)} – {formatDuration(clip.endTime)} ({dur}s)
                        </span>
                        <span className="font-mono-tabular font-semibold text-[#F8FAFC]">
                          Score {clip.score}/100
                        </span>
                      </div>

                      <h3 className="mt-2 font-display text-sm font-semibold text-[#F8FAFC]">
                        {clip.title}
                      </h3>

                      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[#94A3B8]">
                        {clip.reason || clip.hook || clip.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border-t border-white/10 px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setPreviewClip(clip)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Preview
                    </button>
                    {clip.renderStatus === 'rendered' && clip.videoUrl ? (
                      <a
                        href={buildDownloadHref(clip.videoUrl)}
                        download={`${clip.clipId}.mp4`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#121626] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/60"
                      >
                        <Download className="h-3.5 w-3.5 text-[#38BDF8]" />
                        MP4
                      </a>
                    ) : (
                      <span className="inline-flex items-center rounded-lg border border-white/10 bg-[#121626] px-2.5 py-2 text-[11px] text-[#94A3B8]">
                        Pending
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {previewClip && (
        <ClipPreviewModal
          clip={previewClip}
          projectName={projectName || 'ClipPilot Project'}
          sourceVideoUrl={uploadedMeta?.originalVideoUrl}
          onClose={() => setPreviewClip(null)}
        />
      )}
        </>
      )}
    </div>
  );
};
