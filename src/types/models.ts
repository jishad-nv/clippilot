export const VIDEO_TYPES = [
  'Podcast',
  'Interview',
  'Gaming',
  'Education',
  'Motivation',
  'Business',
  'General Video',
] as const;

export type VideoType = (typeof VIDEO_TYPES)[number];

export const TARGET_PLATFORMS = ['YouTube Shorts', 'Instagram Reels', 'Both'] as const;
export type TargetPlatform = (typeof TARGET_PLATFORMS)[number];

export const ASPECT_RATIOS = ['9:16 Vertical', '16:9 Landscape', '1:1 Square'] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export const CAPTION_LANGUAGES = ['English', 'Malayalam', 'Hindi', 'Other'] as const;
export type CaptionLanguage = (typeof CAPTION_LANGUAGES)[number];

export const PHASE3_CAPTION_STYLES = [
  'Minimal White',
  'Bold Viral',
  'Podcast Highlight',
  'Modern Gradient',
  'Clean Professional',
] as const;

export const LEGACY_CAPTION_STYLES = [
  'Modern Minimal',
  'Bold Shorts',
  'Highlight Keywords',
  'Podcast Style',
  'Clean Subtitle',
] as const;

export const CAPTION_STYLES = [
  ...PHASE3_CAPTION_STYLES,
  ...LEGACY_CAPTION_STYLES,
] as const;

export type CaptionStyle = (typeof CAPTION_STYLES)[number];

export const CLIP_COUNT_OPTIONS = ['3', '5', '10', '15', 'Let AI decide'] as const;
export type ClipCountOption = (typeof CLIP_COUNT_OPTIONS)[number];

export const CLIP_DURATION_PRESETS = [15, 30, 45, 60] as const;

export const EXPORT_PRESETS = [
  'YouTube Shorts',
  'Instagram Reels',
  'Square',
  'Landscape',
] as const;
export type ExportPreset = (typeof EXPORT_PRESETS)[number];

export const EXPORT_QUALITIES = [
  'High Quality',
  'Standard Quality',
  'Custom Settings',
] as const;
export type ExportQuality = (typeof EXPORT_QUALITIES)[number];

export const SUPPORTED_GEMINI_MODELS = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Default)',
    description: 'Fast multimodal audio, video frame, and JSON analysis.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    description: 'Ultra-low-latency multimodal fallback model.',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    description: 'Advanced reasoning for nuanced editorial selection.',
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Argon',
    description: 'Balanced high-accuracy multimodal reasoning.',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    description: 'Maximum reasoning depth for long complex discussions.',
  },
] as const;

export type SupportedGeminiModelId = (typeof SUPPORTED_GEMINI_MODELS)[number]['id'];

export type ProjectStatus =
  | 'uploaded'
  | 'queued_phase2'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'Uploaded'
  | 'Queued'
  | 'Preprocessing'
  | 'Transcribing'
  | 'Analyzing'
  | 'Selecting Clips'
  | 'Rendering'
  | 'Uploading Results'
  | 'Completed'
  | 'Failed';

export type JobStatus =
  | 'Uploaded'
  | 'Queued'
  | 'Preprocessing'
  | 'Transcribing'
  | 'Analyzing'
  | 'Selecting Clips'
  | 'Rendering'
  | 'Uploading Results'
  | 'Completed'
  | 'Failed'
  | 'Cancelled'
  | 'queued_phase2'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ProcessingMode = 'local_async_worker' | 'cloud_tasks';
export type FramingMode = 'subject_tracked' | 'center_fallback' | 'manual';
export type StorageProvider = 'firebase_storage' | 'gcs';

export const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.m4v'] as const;
export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'video/m4v',
] as const;

export interface UserPreferences {
  defaultClipDuration: number;
  defaultExportFormat: ExportPreset;
  defaultCaptionLanguage: CaptionLanguage;
  defaultCaptionStyle: CaptionStyle;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  profileImage: string;
  preferences?: UserPreferences;
  createdAt: unknown;
  updatedAt?: unknown;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface VideoTranscript {
  language: string;
  segments: TranscriptSegment[];
  durationSeconds?: number;
  provider?: string;
}

export interface SubtitleCue {
  index: number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface CaptionStyleConfig {
  fontSize: number; // relative percentage multiplier (e.g. 80 - 150, 100 = default)
  fontWeight: 'normal' | 'semibold' | 'bold' | 'extrabold';
  primaryColor: string; // hex #RRGGBB
  highlightColor: string; // hex #RRGGBB
  backgroundColor: string; // hex #RRGGBB or 'transparent'
  position: 'bottom' | 'center' | 'top';
  safeMarginPct: number; // vertical margin percentage (5 - 30)
}

export interface VideoProbeMetadata {
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  videoCodec: string;
  audioCodec: string;
  bitrateBps: number;
}

export interface ScoreBreakdown {
  hookStrength: number;
  contentValue: number;
  emotionalImpact: number;
  storyCompleteness: number;
  audioClarity: number;
  visualEngagement: number;
  standaloneContext: number;
}

export interface AiContentSuggestions {
  suggestedTitles: string[];
  description: string;
  hashtags: string[];
  thumbnailText: string;
  hook: string;
  category: string;
}

export interface AiCandidateClip {
  title: string;
  startSeconds: number;
  endSeconds: number;
  score: number;
  hook: string;
  reason: string;
  category: string;
  confidence: number;
  scoreBreakdown?: ScoreBreakdown;
  suggestedTitles?: string[];
  description?: string;
  hashtags?: string[];
  thumbnailText?: string;
}

export type ProjectSourceType = 'file_upload' | 'youtube_import';
export type AuthorizedSourceType = 'owner_file_upload' | 'cloud_storage_url';

export interface YouTubeVideoMetadata {
  videoId: string;
  canonicalUrl: string;
  originalUrl: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationSeconds: number;
  durationAvailable: boolean;
  publishedAt?: string;
  ageRestricted: boolean;
  embeddable: boolean;
  metadataSource: 'youtube_data_api' | 'youtube_oembed';
  directStreamAvailable: false;
  accessNotice: string;
}

export interface AuthorizedSourceVerification {
  verified: boolean;
  storageProvider: StorageProvider;
  storagePath: string;
  authorizedVideoUrl: string;
  fileName: string;
  fileSize: number;
  safeDisplayLabel: string;
}

export interface VideoProject {
  projectId: string;
  userId: string;
  projectName: string;
  originalFileName: string;
  originalVideoUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
  fileSize: number;
  duration: number;
  videoType: VideoType;
  targetPlatform: TargetPlatform;
  clipDuration: number;
  aspectRatio: AspectRatio;
  captionsEnabled: boolean;
  captionLanguage: CaptionLanguage;
  captionStyle?: CaptionStyle;
  geminiModel?: string;
  numberOfClips: ClipCountOption;
  projectStatus: ProjectStatus;
  sourceType?: ProjectSourceType;
  youtubeUrl?: string;
  youtubeVideoId?: string;
  youtubeTitle?: string;
  youtubeChannelName?: string;
  youtubeThumbnailUrl?: string;
  authorizedSourceType?: AuthorizedSourceType;
  authorizedSourceLabel?: string;
  generatedClipIds?: string[];
  audioUrl?: string;
  transcriptUrl?: string;
  thumbnailUrl?: string;
  detectedLanguage?: string;
  videoWidth?: number;
  videoHeight?: number;
  videoFps?: number;
  hasAudio?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface VideoClip {
  clipId: string;
  projectId: string;
  userId: string;
  startTime: number;
  endTime: number;
  originalStartTime?: number;
  originalEndTime?: number;
  title: string;
  description: string;
  score: number;
  hook?: string;
  reason?: string;
  category?: string;
  confidence?: number;
  suggestedTitles?: string[];
  hashtags?: string[];
  thumbnailText?: string;
  videoUrl: string;
  thumbnailUrl: string;
  subtitleSrtUrl?: string;
  subtitleVttUrl?: string;
  captionStyle?: CaptionStyle;
  captionsEnabled?: boolean;
  captionConfig?: CaptionStyleConfig;
  customCues?: SubtitleCue[];
  aspectRatio?: AspectRatio;
  cropXOffset?: number;
  framingMode?: FramingMode;
  width?: number;
  height?: number;
  fps?: number;
  renderStatus?: 'pending' | 'rendered' | 'failed';
  createdAt: unknown;
  updatedAt?: unknown;
}

export interface ProcessingJob {
  jobId: string;
  projectId: string;
  userId: string;
  status: JobStatus;
  progress: number;
  errorMessage: string;
  stageMessage?: string;
  processingMode?: ProcessingMode;
  geminiModel?: string;
  attemptCount?: number;
  clipsGeneratedCount?: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ExportJobSnapshot {
  exportId: string;
  projectId: string;
  clipId: string;
  userId: string;
  clipTitle: string;
  preset: ExportPreset;
  quality: ExportQuality;
  captionsEnabled: boolean;
  captionStyle: CaptionStyle;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  fps: number;
  crf: number;
  status: 'Queued' | 'Preparing' | 'Rendering' | 'Uploading Results' | 'Completed' | 'Failed';
  progress: number;
  stageMessage: string;
  errorMessage: string;
  videoUrl: string;
  subtitleSrtUrl: string;
  subtitleVttUrl: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface AiAssistantResponse {
  explanation: string;
  suggestedStartSeconds?: number;
  suggestedEndSeconds?: number;
  suggestedTitle?: string;
  suggestedTitles?: string[];
  suggestedHook?: string;
  suggestedDescription?: string;
  suggestedHashtags?: string[];
  suggestedThumbnailText?: string;
  suggestedAspectRatio?: AspectRatio;
  suggestedCaptions?: SubtitleCue[];
  confidenceNote?: string;
}

export interface AdminAiSettings {
  defaultModel: string;
  transcribeModel: string;
  enabledModels: string[];
  maxClipsPerJob: number;
  chunkDurationSeconds: number;
  updatedAtIso: string;
  updatedBy?: string;
}

export interface ProjectConfigInput {
  projectName: string;
  videoType: VideoType;
  targetPlatform: TargetPlatform;
  clipDuration: number;
  aspectRatio: AspectRatio;
  captionsEnabled: boolean;
  captionLanguage: CaptionLanguage;
  captionStyle?: CaptionStyle;
  geminiModel?: string;
  numberOfClips: ClipCountOption;
}

export interface StorageHealthStatus {
  configured: boolean;
  provider: StorageProvider | 'unconfigured';
  bucketName: string;
  directGcsEnabled: boolean;
  message: string;
}

export interface UploadConfigResponse {
  maxUploadSizeMb: number;
  maxUploadSizeBytes: number;
  chunkSizeBytes: number;
  allowedExtensions: string[];
  allowedMimeTypes: string[];
  storage: StorageHealthStatus;
}

export interface Phase2PipelinePlan {
  projectId: string;
  targetPlatform: TargetPlatform;
  aspectRatio: AspectRatio;
  clipDurationSeconds: number;
  captionsEnabled: boolean;
  captionLanguage: CaptionLanguage;
  captionStyle: CaptionStyle;
  geminiModel: string;
  requestedClips: ClipCountOption;
  ffmpegFilterChain: string;
  targetResolution: { width: number; height: number };
  aiPipelineStages: string[];
  phase2Ready: boolean;
}

export interface BackendJobSnapshot {
  jobId: string;
  projectId: string;
  userId: string;
  status: JobStatus;
  progress: number;
  stageMessage: string;
  errorMessage: string;
  processingMode: ProcessingMode;
  geminiModel: string;
  attemptCount: number;
  clipsGeneratedCount: number;
  createdAtIso: string;
  updatedAtIso: string;
  projectArtifacts?: {
    durationSeconds: number;
    width: number;
    height: number;
    fps: number;
    hasAudio: boolean;
    detectedLanguage: string;
    audioUrl: string;
    transcriptUrl: string;
    thumbnailUrl: string;
  };
  clips?: Array<{
    clipId: string;
    projectId: string;
    userId: string;
    startTime: number;
    endTime: number;
    originalStartTime?: number;
    originalEndTime?: number;
    title: string;
    description: string;
    score: number;
    hook: string;
    reason: string;
    category: string;
    confidence: number;
    suggestedTitles?: string[];
    hashtags?: string[];
    thumbnailText?: string;
    videoUrl: string;
    thumbnailUrl: string;
    subtitleSrtUrl: string;
    subtitleVttUrl: string;
    captionStyle: CaptionStyle;
    captionsEnabled: boolean;
    aspectRatio: AspectRatio;
    cropXOffset: number;
    framingMode: FramingMode;
    width: number;
    height: number;
    fps: number;
    renderStatus: 'pending' | 'rendered' | 'failed';
  }>;
}
