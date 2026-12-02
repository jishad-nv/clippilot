import {
  ALLOWED_VIDEO_EXTENSIONS,
  ALLOWED_VIDEO_MIME_TYPES,
  ASPECT_RATIOS,
  CAPTION_LANGUAGES,
  CAPTION_STYLES,
  CLIP_COUNT_OPTIONS,
  TARGET_PLATFORMS,
  VIDEO_TYPES,
  type AspectRatio,
  type CaptionStyle,
  type JobStatus,
  type ProjectConfigInput,
} from '../types/models.ts';

export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const MAX_ID_LENGTH = 128;
export const MAX_PROJECT_NAME_LENGTH = 160;
export const MAX_FILENAME_LENGTH = 260;
export const MAX_USER_NAME_LENGTH = 120;
export const MIN_CLIP_DURATION_SECONDS = 5;
export const MAX_CLIP_DURATION_SECONDS = 600;
export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export const ALLOWED_GEMINI_MODEL_PATTERN = /^[a-zA-Z0-9._\-]{3,100}$/;

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

export function isValidEntityId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= MAX_ID_LENGTH && ID_PATTERN.test(id);
}

export function isValidGeminiModelName(model: string): boolean {
  if (typeof model !== 'string') return false;
  const trimmed = model.trim();
  const deprecated = [
    'gemini-1.5-flash',
    'gemini-1.5-pro',
    'gemini-pro',
    'gemini-2.0-flash',
    'gemini-2.0-pro',
    'gemini-2.0-flash-thinking',
  ];
  if (deprecated.includes(trimmed.toLowerCase())) return false;
  return ALLOWED_GEMINI_MODEL_PATTERN.test(trimmed);
}

export function sanitizeProjectNameFromFilename(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^/.]+$/, '').trim();
  const normalized = withoutExtension.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const base = normalized || 'Untitled Video Project';
  return base.slice(0, MAX_PROJECT_NAME_LENGTH);
}

export function validateVideoFile(
  file: { name: string; size: number; type: string },
  maxUploadSizeBytes: number
): FileValidationResult {
  if (!file.name || file.name.trim().length === 0) {
    return { valid: false, error: 'Selected file has an empty filename.' };
  }
  if (file.name.length > MAX_FILENAME_LENGTH) {
    return {
      valid: false,
      error: `Filename exceeds the ${MAX_FILENAME_LENGTH}-character limit.`,
    };
  }

  const lowerName = file.name.toLowerCase();
  const hasAllowedExtension = ALLOWED_VIDEO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasAllowedMime =
    file.type === '' || (ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(file.type.toLowerCase());

  if (!hasAllowedExtension || !hasAllowedMime) {
    return {
      valid: false,
      error: 'Unsupported video format. Please choose an MP4, MOV, WEBM, or M4V file.',
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, error: 'The selected video file appears to be empty (0 bytes).' };
  }

  if (file.size > maxUploadSizeBytes) {
    return {
      valid: false,
      error: `File size (${formatFileSize(file.size)}) exceeds the configured maximum of ${formatFileSize(maxUploadSizeBytes)}.`,
    };
  }

  return { valid: true };
}

export function validateProjectConfig(config: ProjectConfigInput): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const trimmedName = config.projectName.trim();

  if (!trimmedName) {
    errors.push('Project name is required.');
  } else if (trimmedName.length > MAX_PROJECT_NAME_LENGTH) {
    errors.push(`Project name must be ${MAX_PROJECT_NAME_LENGTH} characters or fewer.`);
  }

  if (!(VIDEO_TYPES as readonly string[]).includes(config.videoType)) {
    errors.push('Select a valid video type.');
  }

  if (!(TARGET_PLATFORMS as readonly string[]).includes(config.targetPlatform)) {
    errors.push('Select a valid target platform.');
  }

  if (
    !Number.isFinite(config.clipDuration) ||
    config.clipDuration < MIN_CLIP_DURATION_SECONDS ||
    config.clipDuration > MAX_CLIP_DURATION_SECONDS
  ) {
    errors.push(`Clip duration must be between ${MIN_CLIP_DURATION_SECONDS} and ${MAX_CLIP_DURATION_SECONDS} seconds.`);
  }

  if (!(ASPECT_RATIOS as readonly string[]).includes(config.aspectRatio)) {
    errors.push('Select a valid aspect ratio.');
  }

  if (!(CAPTION_LANGUAGES as readonly string[]).includes(config.captionLanguage)) {
    errors.push('Select a valid caption language.');
  }

  if (
    config.captionStyle !== undefined &&
    !(CAPTION_STYLES as readonly string[]).includes(config.captionStyle)
  ) {
    errors.push('Select a valid caption style.');
  }

  if (config.geminiModel !== undefined && !isValidGeminiModelName(config.geminiModel)) {
    errors.push('Select a valid supported Gemini model identifier.');
  }

  if (!(CLIP_COUNT_OPTIONS as readonly string[]).includes(config.numberOfClips)) {
    errors.push('Select a valid clip count option.');
  }

  return { valid: errors.length === 0, errors };
}

export function normalizeCaptionStyle(style?: string): CaptionStyle {
  if (style && (CAPTION_STYLES as readonly string[]).includes(style)) {
    return style as CaptionStyle;
  }
  return 'Minimal White';
}

export function isActiveJobStatus(status: JobStatus | string): boolean {
  return [
    'Queued',
    'Preprocessing',
    'Transcribing',
    'Analyzing',
    'Selecting Clips',
    'Rendering',
    'Uploading Results',
    'queued_phase2',
    'pending',
    'processing',
  ].includes(status);
}

export function isTerminalJobStatus(status: JobStatus | string): boolean {
  return ['Completed', 'completed', 'Failed', 'failed', 'Cancelled', 'cancelled'].includes(status);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  return `${value >= 100 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(secs)}`;
  }
  return `${pad(minutes)}:${pad(secs)}`;
}

export function getTargetResolutionForAspectRatio(aspectRatio: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '9:16 Vertical':
      return { width: 1080, height: 1920 };
    case '16:9 Landscape':
      return { width: 1920, height: 1080 };
    case '1:1 Square':
      return { width: 1080, height: 1080 };
  }
}

export function generateSafeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
  return `${prefix}_${randomPart}`.replace(/[^a-zA-Z0-9_\-]/g, '_');
}
