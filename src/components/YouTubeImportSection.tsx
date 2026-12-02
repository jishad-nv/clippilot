import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FileVideo,
  Film,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react';
import { ClipPreviewModal } from './ClipPreviewModal';
import { ProcessingStatusPanel } from './ProcessingStatusPanel';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspace } from '../contexts/WorkspaceContext';
import {
  createJobDoc,
  createProjectDoc,
  updateProjectDoc,
} from '../services/firestoreService';
import {
  inspectYouTubeUrl,
  probeVideoDuration,
  startPhase2VideoAnalysis,
  startResumableVideoUpload,
  verifyAuthorizedSource,
  type ActiveUploadHandle,
  type UploadProgressState,
} from '../services/uploadService';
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
  type AuthorizedSourceType,
  type AuthorizedSourceVerification,
  type BackendJobSnapshot,
  type CaptionLanguage,
  type CaptionStyle,
  type ClipCountOption,
  type JobStatus,
  type StorageProvider,
  type TargetPlatform,
  type VideoClip,
  type VideoType,
  type YouTubeVideoMetadata,
} from '../types/models';
import {
  formatDuration,
  formatFileSize,
  generateSafeId,
  validateProjectConfig,
  validateVideoFile,
} from '../utils/validation';
import { extractYouTubeVideoId, parseAuthorizedCloudSourceUrl } from '../utils/youtube';

type YouTubeWorkflowStage =
  | 'idle'
  | 'Validating URL'
  | 'Retrieving video information'
  | 'Checking video access'
  | 'Preparing authorized video source'
  | 'Analyzing video'
  | 'Generating clips'
  | 'Rendering videos'
  | 'Completed';

const YOUTUBE_WORKFLOW_STEPS: Exclude<YouTubeWorkflowStage, 'idle'>[] = [
  'Validating URL',
  'Retrieving video information',
  'Checking video access',
  'Preparing authorized video source',
  'Analyzing video',
  'Generating clips',
  'Rendering videos',
  'Completed',
];

type SourceMethodTab = 'owner_file_upload' | 'cloud_storage_url';
type UploadPhase = 'idle' | 'probing' | 'uploading' | 'uploaded' | 'error' | 'cancelled';

interface PreparedProjectSource {
  projectId: string;
  originalFileName: string;
  originalVideoUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
  fileSize: number;
  durationSeconds: number;
  authorizedSourceType: AuthorizedSourceType;
  authorizedSourceLabel: string;
}

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

function mapJobStatusToWorkflowStage(status: JobStatus): Exclude<YouTubeWorkflowStage, 'idle'> {
  switch (status) {
    case 'Completed':
    case 'completed':
      return 'Completed';
    case 'Rendering':
    case 'Uploading Results':
      return 'Rendering videos';
    case 'Selecting Clips':
      return 'Generating clips';
    case 'Uploaded':
    case 'Queued':
    case 'queued_phase2':
    case 'pending':
    case 'Preprocessing':
    case 'Transcribing':
    case 'Analyzing':
    case 'processing':
      return 'Analyzing video';
    default:
      return 'Preparing authorized video source';
  }
}

function getOutputResolutionLabel(aspectRatio: AspectRatio): string {
  if (aspectRatio === '1:1 Square') return '1080 × 1080';
  if (aspectRatio === '16:9 Landscape') return '1920 × 1080';
  return '1080 × 1920';
}

export const YouTubeImportSection: React.FC = () => {
  const { user, profile } = useAuth();
  const {
    uploadConfig,
    backendJobs,
    clips,
    phase2Engine,
    refreshJobs,
    retryJob,
    cancelJob,
  } = useWorkspace();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadHandleRef = useRef<ActiveUploadHandle | null>(null);
  const prefsHydratedRef = useRef(false);

  // YouTube URL & Metadata State
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [inspectStage, setInspectStage] = useState<YouTubeWorkflowStage>('idle');
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [youtubeMeta, setYoutubeMeta] = useState<YouTubeVideoMetadata | null>(null);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);

  // Authorized Video Source State
  const [sourceTab, setSourceTab] = useState<SourceMethodTab>('owner_file_upload');
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [probedFileDuration, setProbedFileDuration] = useState<number>(0);
  const [uploadPhase, setUploadPhase] = useState<UploadPhase>('idle');
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState>({
    bytesTransferred: 0,
    totalBytes: 0,
    percentage: 0,
  });

  // Cloud Storage URL Verification State
  const [cloudSourceUrl, setCloudSourceUrl] = useState('');
  const [verifyingCloudSource, setVerifyingCloudSource] = useState(false);
  const [verifiedCloudSource, setVerifiedCloudSource] =
    useState<AuthorizedSourceVerification | null>(null);
  const [reservedProjectId, setReservedProjectId] = useState<string>(() => generateSafeId('proj'));

  const [sourceError, setSourceError] = useState<string | null>(null);
  const [preparedSource, setPreparedSource] = useState<PreparedProjectSource | null>(null);

  // Shorts Generation Configuration (Defaults tailored for YouTube Shorts)
  const [projectName, setProjectName] = useState('');
  const [videoType, setVideoType] = useState<VideoType>('Podcast');
  const [targetPlatform, setTargetPlatform] = useState<TargetPlatform>('YouTube Shorts');
  const [clipDurationPreset, setClipDurationPreset] = useState<number | 'custom'>(30);
  const [customClipDuration, setCustomClipDuration] = useState<number>(30);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16 Vertical');
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(true);
  const [captionLanguage, setCaptionLanguage] = useState<CaptionLanguage>('English');
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>('Minimal White');
  const [geminiModel, setGeminiModel] = useState<string>(SUPPORTED_GEMINI_MODELS[0].id);
  const [numberOfClips, setNumberOfClips] = useState<ClipCountOption>('5');

  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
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
    if (prefs.defaultCaptionLanguage) {
      setCaptionLanguage(prefs.defaultCaptionLanguage);
    }
    if (prefs.defaultCaptionStyle) {
      setCaptionStyle(prefs.defaultCaptionStyle);
    }
  }, [profile?.preferences]);

  const maxUploadBytes = uploadConfig?.maxUploadSizeBytes ?? 2048 * 1024 * 1024;
  const chunkSizeBytes = uploadConfig?.chunkSizeBytes ?? 8 * 1024 * 1024;
  const effectiveClipDuration =
    clipDurationPreset === 'custom' ? customClipDuration : clipDurationPreset;

  const activeBackendJob: BackendJobSnapshot | null =
    backendJobs.find((j) => activeJobId && j.jobId === activeJobId) ||
    (preparedSource ? backendJobs.find((j) => j.projectId === preparedSource.projectId) : undefined) ||
    null;

  const generatedClips = preparedSource
    ? clips.filter((c) => c.projectId === preparedSource.projectId)
    : activeBackendJob?.clips
      ? activeBackendJob.clips.map((c) => ({ ...c, createdAt: null }))
      : [];

  const currentWorkflowStage: YouTubeWorkflowStage = activeBackendJob
    ? mapJobStatusToWorkflowStage(activeBackendJob.status)
    : inspectStage;

  const currentStageIndex =
    currentWorkflowStage === 'idle'
      ? -1
      : YOUTUBE_WORKFLOW_STEPS.indexOf(currentWorkflowStage);

  const handleImportYouTubeUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setInspectError(null);
    setSourceError(null);
    setFormErrors([]);
    setThumbnailFailed(false);
    setYoutubeMeta(null);
    setPreparedSource(null);
    setActiveJobId(null);
    setInspectStage('Validating URL');

    const parsed = extractYouTubeVideoId(youtubeUrlInput);
    if (!parsed.valid || !parsed.canonicalUrl) {
      setInspectStage('idle');
      setInspectError(parsed.error || 'Enter a valid YouTube video URL.');
      return;
    }

    setInspectStage('Retrieving video information');
    try {
      const metadata = await inspectYouTubeUrl(youtubeUrlInput);
      setInspectStage('Checking video access');
      setYoutubeMeta(metadata);
      setProjectName(metadata.title.slice(0, 160));
      setReservedProjectId(generateSafeId('proj'));
      setInspectStage('Preparing authorized video source');
    } catch (err) {
      setInspectStage('idle');
      setInspectError(
        err instanceof Error
          ? err.message
          : 'Unable to retrieve YouTube video metadata. Check the URL and video privacy settings.'
      );
    }
  };

  const handleFileSelection = async (file: File) => {
    setSourceError(null);
    setFormErrors([]);
    setPreparedSource(null);
    setActiveJobId(null);

    const validation = validateVideoFile(
      { name: file.name, size: file.size, type: file.type },
      maxUploadBytes
    );
    if (!validation.valid) {
      setSelectedFile(null);
      setUploadPhase('error');
      setSourceError(validation.error || 'Invalid video file.');
      return;
    }

    setSelectedFile(file);
    setUploadProgress({
      bytesTransferred: 0,
      totalBytes: file.size,
      percentage: 0,
    });
    setUploadPhase('probing');

    const durationSeconds = await probeVideoDuration(file);
    setProbedFileDuration(durationSeconds);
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

  const handleVerifyCloudUrl = async () => {
    if (!youtubeMeta) return;
    setSourceError(null);
    setPreparedSource(null);

    const parsedCloud = parseAuthorizedCloudSourceUrl(cloudSourceUrl);
    if (!parsedCloud.valid) {
      setVerifiedCloudSource(null);
      setSourceError(parsedCloud.error || 'Invalid Cloud Storage source URL.');
      return;
    }

    setVerifyingCloudSource(true);
    try {
      const source = await verifyAuthorizedSource({
        projectId: reservedProjectId,
        sourceUrl: cloudSourceUrl.trim(),
      });
      setVerifiedCloudSource(source);
    } catch (err) {
      setVerifiedCloudSource(null);
      setSourceError(
        err instanceof Error ? err.message : 'Unable to verify Cloud Storage video source.'
      );
    } finally {
      setVerifyingCloudSource(false);
    }
  };

  const prepareOwnerUploadSource = async (): Promise<PreparedProjectSource | null> => {
    if (!user || !youtubeMeta || !selectedFile) return null;

    if (uploadConfig && !uploadConfig.storage.configured) {
      setUploadPhase('error');
      setSourceError(uploadConfig.storage.message);
      return null;
    }

    setUploadPhase('uploading');
    const projectId = reservedProjectId || generateSafeId('proj');
    const handle = startResumableVideoUpload({
      projectId,
      file: selectedFile,
      chunkSizeBytes,
      onProgress: (progress) => setUploadProgress(progress),
    });
    uploadHandleRef.current = handle;

    try {
      const result = await handle.promise;
      setUploadPhase('uploaded');
      const duration =
        probedFileDuration > 0
          ? probedFileDuration
          : youtubeMeta.durationAvailable
            ? youtubeMeta.durationSeconds
            : 0;

      return {
        projectId,
        originalFileName: selectedFile.name.slice(0, 260),
        originalVideoUrl: result.downloadUrl,
        storagePath: result.storagePath,
        storageProvider: result.storageProvider,
        fileSize: selectedFile.size,
        durationSeconds: duration,
        authorizedSourceType: 'owner_file_upload',
        authorizedSourceLabel: selectedFile.name.slice(0, 260),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setUploadPhase(msg.toLowerCase().includes('cancelled') ? 'cancelled' : 'error');
      setSourceError(msg);
      return null;
    } finally {
      uploadHandleRef.current = null;
    }
  };

  const handleAnalyzeYouTubeProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !youtubeMeta) return;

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

    if (sourceTab === 'owner_file_upload' && !selectedFile && !preparedSource) {
      setSourceError(
        'Attach your authorized MP4/MOV/WEBM/M4V source video file or switch to Connect Authorized Cloud Storage.'
      );
      return;
    }

    if (sourceTab === 'cloud_storage_url' && !verifiedCloudSource && !preparedSource) {
      setSourceError('Verify your authorized Firebase Storage or Cloud Storage URL before running analysis.');
      return;
    }

    setFormErrors([]);
    setSourceError(null);
    setAnalyzing(true);

    try {
      let source = preparedSource;
      if (!source) {
        if (sourceTab === 'owner_file_upload') {
          source = await prepareOwnerUploadSource();
        } else if (verifiedCloudSource) {
          const fallbackSize =
            verifiedCloudSource.fileSize > 0 ? verifiedCloudSource.fileSize : 1;
          source = {
            projectId: reservedProjectId,
            originalFileName: verifiedCloudSource.fileName.slice(0, 260),
            originalVideoUrl: verifiedCloudSource.authorizedVideoUrl,
            storagePath: verifiedCloudSource.storagePath,
            storageProvider: verifiedCloudSource.storageProvider,
            fileSize: fallbackSize,
            durationSeconds: youtubeMeta.durationAvailable ? youtubeMeta.durationSeconds : 0,
            authorizedSourceType: 'cloud_storage_url',
            authorizedSourceLabel: verifiedCloudSource.safeDisplayLabel.slice(0, 260),
          };
        }

        if (!source) {
          setAnalyzing(false);
          return;
        }

        await createProjectDoc({
          projectId: source.projectId,
          userId: user.uid,
          projectName: configInput.projectName,
          originalFileName: source.originalFileName,
          originalVideoUrl: source.originalVideoUrl,
          storagePath: source.storagePath,
          storageProvider: source.storageProvider,
          fileSize: source.fileSize,
          duration: source.durationSeconds,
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
          sourceType: 'youtube_import',
          youtubeUrl: youtubeMeta.canonicalUrl.slice(0, 512),
          youtubeVideoId: youtubeMeta.videoId.slice(0, 32),
          youtubeTitle: youtubeMeta.title.slice(0, 200),
          youtubeChannelName: youtubeMeta.channelName.slice(0, 120),
          youtubeThumbnailUrl: youtubeMeta.thumbnailUrl.slice(0, 2048),
          thumbnailUrl: youtubeMeta.thumbnailUrl.slice(0, 2048),
          authorizedSourceType: source.authorizedSourceType,
          authorizedSourceLabel: source.authorizedSourceLabel,
        });

        setPreparedSource(source);
      } else {
        await updateProjectDoc(source.projectId, configInput);
      }

      const jobId = generateSafeId('job');
      await createJobDoc({
        jobId,
        projectId: source.projectId,
        userId: user.uid,
        status: 'Queued',
        progress: 2,
        errorMessage: '',
        stageMessage: 'Queued for AI video analysis and YouTube Shorts clipping.',
        geminiModel: configInput.geminiModel,
        attemptCount: 1,
        clipsGeneratedCount: 0,
      });

      await updateProjectDoc(source.projectId, { projectStatus: 'Queued' });

      const response = await startPhase2VideoAnalysis({
        projectId: source.projectId,
        jobId,
        originalFileName: source.originalFileName,
        originalVideoUrl: source.originalVideoUrl,
        storagePath: source.storagePath,
        storageProvider: source.storageProvider,
        config: configInput,
      });

      setActiveJobId(response.job.jobId);
      setInspectStage('Analyzing video');
      await refreshJobs();
    } catch (err) {
      setSourceError(
        err instanceof Error ? err.message : 'Unable to start YouTube Shorts analysis.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const resetFileSelection = () => {
    uploadHandleRef.current?.cancel();
    setSelectedFile(null);
    setProbedFileDuration(0);
    setUploadPhase('idle');
    setUploadProgress({ bytesTransferred: 0, totalBytes: 0, percentage: 0 });
    setSourceError(null);
    setPreparedSource(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const canAnalyze =
    Boolean(youtubeMeta) &&
    ((sourceTab === 'owner_file_upload' && Boolean(selectedFile)) ||
      (sourceTab === 'cloud_storage_url' && Boolean(verifiedCloudSource)));

  return (
    <div className="space-y-6">
      {/* Step 1: YouTube URL Import Card */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17]">
              <Youtube className="h-5 w-5 text-[#38BDF8]" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Create Shorts from YouTube
              </h2>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                Paste a standard YouTube, Shorts, or youtu.be link to inspect real video metadata and attach an authorized source.
              </p>
            </div>
          </div>
          <span className="font-mono-tabular text-[11px] text-[#94A3B8]">
            watch?v= · youtu.be/ · /shorts/
          </span>
        </div>

        <form onSubmit={handleImportYouTubeUrl} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              id="youtube-url-input"
              type="url"
              aria-label="YouTube video URL"
              value={youtubeUrlInput}
              onChange={(e) => setYoutubeUrlInput(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
              className="min-h-[44px] w-full rounded-lg border border-white/15 bg-[#0B0D17] py-2.5 pl-10 pr-4 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#8B5CF6] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={
              inspectStage === 'Validating URL' ||
              inspectStage === 'Retrieving video information'
            }
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-5 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {inspectStage === 'Validating URL' ||
            inspectStage === 'Retrieving video information' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Youtube className="h-4 w-4 text-[#38BDF8]" />
            )}
            Import Video
          </button>
        </form>

        {/* Truthful 8-Step Import & Pipeline State Tracker */}
        {currentStageIndex >= 0 && (
          <div className="mt-5 border-t border-white/10 pt-5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#F8FAFC]">
                Current stage: <span className="text-[#38BDF8]">{currentWorkflowStage}</span>
              </span>
              <span className="font-mono-tabular text-[#94A3B8]">
                Step {currentStageIndex + 1} of {YOUTUBE_WORKFLOW_STEPS.length}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {YOUTUBE_WORKFLOW_STEPS.map((stage, idx) => {
                const isDone =
                  currentWorkflowStage === 'Completed' || idx < currentStageIndex;
                const isCurrent =
                  currentWorkflowStage !== 'Completed' && idx === currentStageIndex;
                return (
                  <div
                    key={stage}
                    className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium leading-snug transition-colors ${
                      isCurrent
                        ? 'border-[#38BDF8]/60 bg-[#38BDF8]/10 text-[#F8FAFC]'
                        : isDone
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-white/10 bg-[#0B0D17] text-[#94A3B8]'
                    }`}
                  >
                    {stage}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {inspectError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <p className="font-semibold text-[#F8FAFC]">Could not retrieve YouTube video</p>
                <p className="mt-1 leading-relaxed text-rose-200/90">{inspectError}</p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Verified YouTube Metadata Preview + Compliant Access Notice */}
      {youtubeMeta && (
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6 space-y-5">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0B0D17] sm:w-64">
              {youtubeMeta.thumbnailUrl && !thumbnailFailed ? (
                <img
                  src={youtubeMeta.thumbnailUrl}
                  alt={youtubeMeta.title}
                  referrerPolicy="no-referrer"
                  onError={() => setThumbnailFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#161B2E] to-[#0B0D17]">
                  <Film className="h-8 w-8 text-[#38BDF8]" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#38BDF8]">
                <span className="font-medium">
                  {youtubeMeta.metadataSource === 'youtube_data_api'
                    ? 'YouTube Data API v3'
                    : 'YouTube oEmbed'}
                </span>
                <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                <span className="font-mono-tabular text-[#94A3B8]">
                  ID {youtubeMeta.videoId}
                </span>
                {youtubeMeta.ageRestricted && (
                  <>
                    <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                    <span className="text-amber-300">Age-restricted</span>
                  </>
                )}
              </div>

              <h3 className="font-display text-lg font-semibold leading-snug text-[#F8FAFC]">
                {youtubeMeta.title}
              </h3>

              <p className="text-xs text-[#94A3B8]">
                <span>{youtubeMeta.channelName || 'Unknown channel'}</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono-tabular text-[#F8FAFC]">
                  {youtubeMeta.durationAvailable
                    ? `Duration ${formatDuration(youtubeMeta.durationSeconds)}`
                    : 'Duration unavailable via oEmbed'}
                </span>
              </p>

              <a
                href={youtubeMeta.canonicalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:underline"
              >
                <span className="truncate">{youtubeMeta.canonicalUrl}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>
          </div>

          <div className="rounded-lg border border-[#38BDF8]/25 bg-[#0B0D17] p-4 text-xs leading-relaxed text-[#94A3B8]">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
              <div>
                <p className="font-semibold text-[#F8FAFC]">
                  Authorized Video Source Required for AI Analysis & Rendering
                </p>
                <p className="mt-1">{youtubeMeta.accessNotice}</p>
              </div>
            </div>
          </div>

          {/* Step 3: Attach Authorized Source */}
          <div className="space-y-4 border-t border-white/10 pt-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Prepare Authorized Video Source
                </h3>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  Attach the original master file you own or verify a private Cloud Storage video object.
                </p>
              </div>

              <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0D17] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab('owner_file_upload');
                    setSourceError(null);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    sourceTab === 'owner_file_upload'
                      ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Upload Creator File
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab('cloud_storage_url');
                    setSourceError(null);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    sourceTab === 'cloud_storage_url'
                      ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Authorized Cloud Storage
                </button>
              </div>
            </div>

            {sourceTab === 'owner_file_upload' ? (
              !selectedFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors ${
                    dragActive
                      ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
                      : 'border-white/15 bg-[#0B0D17] hover:border-white/30'
                  }`}
                >
                  <UploadCloud className="h-8 w-8 text-[#38BDF8]" />
                  <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">
                    Drop your authorized master video file here
                  </p>
                  <p className="mt-1 text-xs text-[#94A3B8]">
                    MP4, MOV, WEBM, or M4V up to {formatFileSize(maxUploadBytes)} · Streams via resumable upload
                  </p>
                  <input
                    ref={fileInputRef}
                    id="youtube-authorized-file-input"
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
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] transition-colors cursor-pointer"
                  >
                    Select Master File
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 bg-[#0B0D17] p-4 space-y-3">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#121626]">
                        <FileVideo className="h-5 w-5 text-[#38BDF8]" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                          {selectedFile.name}
                        </p>
                        <p className="mt-0.5 font-mono-tabular text-xs text-[#94A3B8]">
                          {formatFileSize(selectedFile.size)}
                          <span aria-hidden="true"> · </span>
                          {uploadPhase === 'probing'
                            ? 'Probing duration...'
                            : probedFileDuration > 0
                              ? `Duration ${formatDuration(probedFileDuration)}`
                              : 'Ready to stream'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {uploadPhase === 'uploading' && (
                        <button
                          type="button"
                          onClick={() => uploadHandleRef.current?.cancel()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      )}
                      {(uploadPhase === 'error' || uploadPhase === 'cancelled') && (
                        <button
                          type="button"
                          onClick={() => void prepareOwnerUploadSource()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Retry
                        </button>
                      )}
                      {uploadPhase !== 'uploading' && (
                        <button
                          type="button"
                          onClick={resetFileSelection}
                          className="rounded-lg border border-white/10 bg-[#121626] px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                        >
                          Change File
                        </button>
                      )}
                    </div>
                  </div>

                  {(uploadPhase === 'uploading' || uploadPhase === 'uploaded') && (
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#F8FAFC]">
                          {uploadPhase === 'uploaded'
                            ? 'Authorized file uploaded to storage'
                            : 'Uploading authorized file...'}
                        </span>
                        <span className="font-mono-tabular text-[#38BDF8]">
                          {uploadProgress.percentage}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#121626]">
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
              )
            ) : (
              <div className="rounded-xl border border-white/10 bg-[#0B0D17] p-4 space-y-3">
                <label
                  htmlFor="authorized-cloud-url-input"
                  className="block text-xs font-medium text-[#94A3B8]"
                >
                  Google Cloud Storage (<code className="text-[#38BDF8]">gs://</code>) or Firebase Storage HTTPS Video URL
                </label>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Cloud className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                    <input
                      id="authorized-cloud-url-input"
                      type="text"
                      value={cloudSourceUrl}
                      onChange={(e) => {
                        setCloudSourceUrl(e.target.value);
                        setVerifiedCloudSource(null);
                      }}
                      placeholder="gs://your-bucket/users/<uid>/master.mp4 or https://storage.googleapis.com/..."
                      className="min-h-[40px] w-full rounded-lg border border-white/15 bg-[#121626] py-2 pl-9 pr-3 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#8B5CF6] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={verifyingCloudSource || !cloudSourceUrl.trim()}
                    onClick={() => void handleVerifyCloudUrl()}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-4 py-2 text-xs font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {verifyingCloudSource ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    Verify Source
                  </button>
                </div>

                {verifiedCloudSource && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span className="truncate font-medium">
                        Verified: {verifiedCloudSource.safeDisplayLabel}
                      </span>
                    </div>
                    {verifiedCloudSource.fileSize > 0 && (
                      <span className="font-mono-tabular shrink-0 text-emerald-300">
                        {formatFileSize(verifiedCloudSource.fileSize)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {sourceError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{sourceError}</span>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Step 4: YouTube Shorts Generation Settings */}
      {youtubeMeta && (
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Shorts Generation Settings
              </h2>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                Configure duration, Shorts count, vertical framing, captions, and MP4 output parameters.
              </p>
            </div>
            <span className="font-mono-tabular text-xs text-[#38BDF8]">
              MP4 · H.264 · AAC · {getOutputResolutionLabel(aspectRatio)}
            </span>
          </div>

          {formErrors.length > 0 && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
            >
              <ul className="list-disc space-y-1 pl-4">
                {formErrors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <form onSubmit={handleAnalyzeYouTubeProject} className="mt-5 space-y-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="yt-project-name" className="block text-xs font-medium text-[#94A3B8]">
                  Project Name
                </label>
                <input
                  id="yt-project-name"
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  maxLength={160}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="yt-video-type" className="block text-xs font-medium text-[#94A3B8]">
                  Video Category
                </label>
                <select
                  id="yt-video-type"
                  value={videoType}
                  onChange={(e) => setVideoType(e.target.value as VideoType)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                >
                  {VIDEO_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {/* Clip Duration Presets */}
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
                    <label htmlFor="yt-custom-duration" className="text-xs text-[#94A3B8]">
                      Seconds (5–600):
                    </label>
                    <input
                      id="yt-custom-duration"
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

              {/* Number of Shorts */}
              <div>
                <label htmlFor="yt-number-of-shorts" className="block text-xs font-medium text-[#94A3B8]">
                  Number of Shorts
                </label>
                <select
                  id="yt-number-of-shorts"
                  value={numberOfClips}
                  onChange={(e) => setNumberOfClips(e.target.value as ClipCountOption)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                >
                  {CLIP_COUNT_OPTIONS.map((count) => (
                    <option key={count} value={count}>
                      {count === 'Let AI decide' ? 'Let AI decide' : `${count} Shorts`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="yt-aspect-ratio" className="block text-xs font-medium text-[#94A3B8]">
                  Aspect Ratio
                </label>
                <select
                  id="yt-aspect-ratio"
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

              <div>
                <label htmlFor="yt-target-platform" className="block text-xs font-medium text-[#94A3B8]">
                  Target Platform
                </label>
                <select
                  id="yt-target-platform"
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

              <div>
                <label htmlFor="yt-caption-language" className="block text-xs font-medium text-[#94A3B8]">
                  Caption Language
                </label>
                <select
                  id="yt-caption-language"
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

              <div>
                <label htmlFor="yt-caption-style" className="block text-xs font-medium text-[#94A3B8]">
                  Caption Style Preset
                </label>
                <select
                  id="yt-caption-style"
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

              <div>
                <label htmlFor="yt-gemini-model" className="block text-xs font-medium text-[#94A3B8]">
                  Gemini Analysis Model
                </label>
                <select
                  id="yt-gemini-model"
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

            <div className="flex flex-col justify-between gap-4 border-t border-white/10 pt-5 sm:flex-row sm:items-center">
              <p className="text-xs text-[#94A3B8]">
                {canAnalyze
                  ? 'Authorized video source ready. Analyze Video extracts spoken highlights, generates captions, and renders MP4 Shorts.'
                  : 'Attach your creator video file or verify an authorized Cloud Storage URL above to enable analysis.'}
              </p>

              <button
                type="submit"
                disabled={!canAnalyze || analyzing || uploadPhase === 'uploading'}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-6 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {analyzing || uploadPhase === 'uploading' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4 text-[#38BDF8]" />
                )}
                Analyze Video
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

      {/* Generated YouTube Shorts Results */}
      {generatedClips.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Generated YouTube Shorts ({generatedClips.length})
              </h2>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                Preview, refine in Clip Editor, or download MP4 Shorts linked to your imported YouTube project.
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
                    {preparedSource && (
                      <Link
                        to={`/dashboard/editor?projectId=${encodeURIComponent(preparedSource.projectId)}&clipId=${encodeURIComponent(clip.clipId)}`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#121626] px-3 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#38BDF8]/60"
                      >
                        <Scissors className="h-3.5 w-3.5 text-[#38BDF8]" />
                        Edit
                      </Link>
                    )}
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
          projectName={projectName || youtubeMeta?.title || 'ClipPilot Project'}
          sourceVideoUrl={preparedSource?.originalVideoUrl}
          onClose={() => setPreviewClip(null)}
        />
      )}
    </div>
  );
};
