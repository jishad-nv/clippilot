export type YouTubeUrlKind = 'watch' | 'shorts' | 'short_link' | 'embed' | 'live';

export interface YouTubeUrlParseResult {
  valid: boolean;
  videoId: string | null;
  canonicalUrl: string | null;
  urlKind: YouTubeUrlKind | null;
  error?: string;
}

export interface AuthorizedCloudSourceParseResult {
  valid: boolean;
  normalizedUrl?: string;
  provider?: 'gcs' | 'firebase_storage';
  host?: string;
  bucket?: string;
  objectPath?: string;
  fileName?: string;
  safeDisplayLabel?: string;
  error?: string;
}

const YOUTUBE_VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

export function isValidYouTubeVideoId(videoId: string): boolean {
  return typeof videoId === 'string' && YOUTUBE_VIDEO_ID_PATTERN.test(videoId.trim());
}

export function extractYouTubeVideoId(rawInput: string): YouTubeUrlParseResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      videoId: null,
      canonicalUrl: null,
      urlKind: null,
      error: 'Paste a YouTube video URL to import metadata.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      videoId: null,
      canonicalUrl: null,
      urlKind: null,
      error: 'Enter a valid full URL starting with https:// (for example, https://www.youtube.com/watch?v=...).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      videoId: null,
      canonicalUrl: null,
      urlKind: null,
      error: 'Only http:// or https:// YouTube URLs are supported.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      valid: false,
      videoId: null,
      canonicalUrl: null,
      urlKind: null,
      error: 'URL must be a valid youtube.com or youtu.be video link.',
    };
  }

  let candidateId: string | null = null;
  let urlKind: YouTubeUrlKind | null = null;

  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    candidateId = segments[0] || null;
    urlKind = 'short_link';
  } else {
    if (segments[0] === 'shorts' && segments[1]) {
      candidateId = segments[1];
      urlKind = 'shorts';
    } else if (segments[0] === 'embed' && segments[1]) {
      candidateId = segments[1];
      urlKind = 'embed';
    } else if (segments[0] === 'live' && segments[1]) {
      candidateId = segments[1];
      urlKind = 'live';
    } else if (parsed.pathname === '/watch' || segments[0] === 'watch') {
      candidateId = parsed.searchParams.get('v');
      urlKind = 'watch';
    } else if (parsed.searchParams.get('v')) {
      candidateId = parsed.searchParams.get('v');
      urlKind = 'watch';
    }
  }

  if (!candidateId || !isValidYouTubeVideoId(candidateId)) {
    return {
      valid: false,
      videoId: null,
      canonicalUrl: null,
      urlKind: null,
      error:
        'Could not extract a valid 11-character YouTube video ID. Supported formats: watch?v=, youtu.be/, and /shorts/.',
    };
  }

  const videoId = candidateId.trim();
  return {
    valid: true,
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    urlKind,
  };
}

export function parseIso8601DurationSeconds(isoDuration: string): number {
  if (typeof isoDuration !== 'string' || !isoDuration.trim()) return 0;
  const match =
    /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(isoDuration.trim());
  if (!match) return 0;
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const minutes = Number(match[3] || 0);
  const seconds = Number(match[4] || 0);
  const total = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total > 0 ? Math.round(total) : 0;
}

const ALLOWED_CLOUD_HOST_SUFFIXES = [
  '.firebasestorage.app',
  '.storage.googleapis.com',
];

const ALLOWED_CLOUD_EXACT_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
]);

export function parseAuthorizedCloudSourceUrl(rawUrl: string): AuthorizedCloudSourceParseResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a Cloud Storage video URL or gs:// object URI.' };
  }

  if (trimmed.startsWith('gs://')) {
    const remainder = trimmed.slice(5);
    const slashIdx = remainder.indexOf('/');
    if (slashIdx <= 0 || slashIdx === remainder.length - 1) {
      return { valid: false, error: 'Invalid gs:// URI. Expected format: gs://bucket-name/path/to/video.mp4' };
    }
    const bucket = remainder.slice(0, slashIdx).trim();
    const objectPath = remainder.slice(slashIdx + 1).trim();
    if (!/^[a-z0-9._\-]{3,63}$/.test(bucket) || objectPath.includes('..') || objectPath.startsWith('/')) {
      return { valid: false, error: 'Invalid gs:// bucket or object path.' };
    }
    const fileName = objectPath.split('/').pop() || 'source.mp4';
    return {
      valid: true,
      normalizedUrl: `gs://${bucket}/${objectPath}`,
      provider: 'gcs',
      host: 'storage.googleapis.com',
      bucket,
      objectPath,
      fileName,
      safeDisplayLabel: `gs://${bucket}/${fileName}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid https:// Cloud Storage URL or gs:// URI.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only HTTPS Cloud Storage URLs or gs:// URIs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Credentials embedded in URLs are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isAllowlistedHost =
    ALLOWED_CLOUD_EXACT_HOSTS.has(host) ||
    ALLOWED_CLOUD_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));

  if (!isAllowlistedHost) {
    return {
      valid: false,
      error:
        'Only authorized Google Cloud Storage (storage.googleapis.com, gs://) or Firebase Storage (firebasestorage.googleapis.com) video URLs are supported.',
    };
  }

  const decodedPath = decodeURIComponent(parsed.pathname);
  if (decodedPath.includes('..')) {
    return { valid: false, error: 'Invalid object path.' };
  }

  const isFirebase = host === 'firebasestorage.googleapis.com' || host.endsWith('.firebasestorage.app');
  let bucket = '';
  let objectPath = '';

  if (host === 'storage.googleapis.com') {
    const parts = decodedPath.split('/').filter(Boolean);
    bucket = parts[0] || '';
    objectPath = parts.slice(1).join('/');
  } else if (host.endsWith('.storage.googleapis.com')) {
    bucket = host.replace(/\.storage\.googleapis\.com$/, '');
    objectPath = decodedPath.replace(/^\/+/, '');
  } else if (host === 'firebasestorage.googleapis.com') {
    const match = /^\/v0\/b\/([^/]+)\/o\/(.+)$/.exec(decodedPath);
    if (match) {
      bucket = match[1];
      objectPath = match[2];
    }
  } else {
    bucket = host;
    objectPath = decodedPath.replace(/^\/+/, '');
  }

  if (!bucket || !objectPath) {
    return { valid: false, error: 'Cloud Storage URL must point to a specific video file object.' };
  }

  const fileName = objectPath.split('/').pop() || 'video.mp4';
  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    provider: isFirebase ? 'firebase_storage' : 'gcs',
    host,
    bucket,
    objectPath,
    fileName,
    safeDisplayLabel: `${host}/${fileName}`,
  };
}
