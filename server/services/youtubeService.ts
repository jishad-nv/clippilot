import path from 'node:path';
import type {
  AuthorizedSourceVerification,
  YouTubeVideoMetadata,
} from '../../src/types/models.ts';
import { isValidEntityId } from '../../src/utils/validation.ts';
import {
  extractYouTubeVideoId,
  parseAuthorizedCloudSourceUrl,
  parseIso8601DurationSeconds,
} from '../../src/utils/youtube.ts';
import { checkCloudStorageStatus, getGcsClient } from '../config/uploadConfig.ts';

const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.m4v'];

interface YouTubeDataApiResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      publishedAt?: string;
      liveBroadcastContent?: string;
      thumbnails?: {
        maxres?: { url?: string };
        standard?: { url?: string };
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
    contentDetails?: {
      duration?: string;
      contentRating?: {
        ytRating?: string;
      };
    };
    status?: {
      privacyStatus?: string;
      uploadStatus?: string;
      rejectionReason?: string;
      embeddable?: boolean;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

interface YouTubeOEmbedResponse {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
}

export class YouTubeInspectError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 400, code = 'YOUTUBE_INSPECT_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function getYouTubeDataApiKey(): string {
  const key = (process.env.YOUTUBE_DATA_API_KEY || '').trim();
  if (!key || key === 'MY_YOUTUBE_DATA_API_KEY') return '';
  return key;
}

function pickBestThumbnailUrl(
  thumbnails?: NonNullable<NonNullable<YouTubeDataApiResponse['items']>[number]['snippet']>['thumbnails'],
  videoId?: string
): string {
  const candidates = [
    thumbnails?.maxres?.url,
    thumbnails?.standard?.url,
    thumbnails?.high?.url,
    thumbnails?.medium?.url,
    thumbnails?.default?.url,
  ];
  for (const url of candidates) {
    if (typeof url === 'string' && url.startsWith('https://')) {
      return url;
    }
  }
  return videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg` : '';
}

export async function inspectYouTubeVideo(rawUrl: string): Promise<YouTubeVideoMetadata> {
  const parsed = extractYouTubeVideoId(rawUrl);
  if (!parsed.valid || !parsed.videoId || !parsed.canonicalUrl) {
    throw new YouTubeInspectError(
      parsed.error || 'Invalid YouTube URL.',
      400,
      'INVALID_YOUTUBE_URL'
    );
  }

  const videoId = parsed.videoId;
  const canonicalUrl = parsed.canonicalUrl;
  const apiKey = getYouTubeDataApiKey();

  if (apiKey) {
    const endpoint = new URL('https://www.googleapis.com/youtube/v3/videos');
    endpoint.searchParams.set('part', 'snippet,contentDetails,status');
    endpoint.searchParams.set('id', videoId);
    endpoint.searchParams.set('key', apiKey);

    let response: Response;
    try {
      response = await fetch(endpoint.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new YouTubeInspectError(
        'Could not reach the official YouTube Data API. Check network connectivity and retry.',
        502,
        'YOUTUBE_API_UNREACHABLE'
      );
    }

    const payload = (await response.json().catch(() => ({}))) as YouTubeDataApiResponse;
    if (!response.ok) {
      const reason = payload.error?.errors?.[0]?.reason || '';
      if (response.status === 403 && reason.toLowerCase().includes('quota')) {
        throw new YouTubeInspectError(
          'YouTube Data API quota exceeded on the server. Try again later or update YOUTUBE_DATA_API_KEY.',
          429,
          'YOUTUBE_QUOTA_EXCEEDED'
        );
      }
      if (response.status === 400 || response.status === 403) {
        throw new YouTubeInspectError(
          'YouTube Data API rejected the server API key or permissions. Verify YOUTUBE_DATA_API_KEY on the server.',
          502,
          'YOUTUBE_API_KEY_INVALID'
        );
      }
      throw new YouTubeInspectError(
        payload.error?.message || `YouTube Data API error (HTTP ${response.status}).`,
        502,
        'YOUTUBE_API_ERROR'
      );
    }

    const item = Array.isArray(payload.items) ? payload.items[0] : undefined;
    if (!item) {
      throw new YouTubeInspectError(
        'This YouTube video could not be found. It may have been deleted, set to private, or the video ID does not exist.',
        404,
        'VIDEO_UNAVAILABLE'
      );
    }

    const privacyStatus = item.status?.privacyStatus || 'public';
    if (privacyStatus === 'private') {
      throw new YouTubeInspectError(
        'This YouTube video is private and cannot be accessed without owner credentials.',
        403,
        'VIDEO_PRIVATE'
      );
    }

    if (item.status?.uploadStatus === 'rejected' || item.status?.uploadStatus === 'failed') {
      throw new YouTubeInspectError(
        `This YouTube video is unavailable (${item.status.rejectionReason || item.status.uploadStatus}).`,
        422,
        'VIDEO_UNAVAILABLE'
      );
    }

    const ageRestricted = item.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted';
    const durationSeconds = parseIso8601DurationSeconds(item.contentDetails?.duration || '');
    const title = (item.snippet?.title || '').trim();
    const channelName = (item.snippet?.channelTitle || '').trim();
    if (!title) {
      throw new YouTubeInspectError(
        'Official YouTube Data API did not return video title metadata for this item.',
        502,
        'METADATA_INCOMPLETE'
      );
    }

    const isLive = item.snippet?.liveBroadcastContent === 'live';
    const accessNotice = ageRestricted
      ? 'This video is marked as age-restricted on YouTube, and YouTube URLs only provide official metadata. To process Shorts with Gemini and FFmpeg, upload the original video file you own or connect an authorized Cloud Storage video.'
      : isLive
        ? 'This URL points to an active live broadcast. Upload a recorded video file or connect an authorized Cloud Storage recording to generate Shorts.'
        : 'Official YouTube metadata retrieved. YouTube URLs alone do not grant video stream extraction—attach your original video file or an authorized Cloud Storage video to run AI clipping and FFmpeg rendering.';

    return {
      videoId,
      canonicalUrl,
      originalUrl: rawUrl.trim(),
      title,
      channelName: channelName || 'YouTube Channel',
      thumbnailUrl: pickBestThumbnailUrl(item.snippet?.thumbnails, videoId),
      durationSeconds,
      durationAvailable: durationSeconds > 0,
      publishedAt: item.snippet?.publishedAt,
      ageRestricted,
      embeddable: item.status?.embeddable !== false,
      metadataSource: 'youtube_data_api',
      directStreamAvailable: false,
      accessNotice,
    };
  }

  // Official YouTube oEmbed fallback when YOUTUBE_DATA_API_KEY is not configured
  const oembedEndpoint = new URL('https://www.youtube.com/oembed');
  oembedEndpoint.searchParams.set('url', canonicalUrl);
  oembedEndpoint.searchParams.set('format', 'json');

  let oembedRes: Response;
  try {
    oembedRes = await fetch(oembedEndpoint.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new YouTubeInspectError(
      'Unable to reach YouTube oEmbed metadata service. Check server connectivity and retry.',
      502,
      'YOUTUBE_OEMBED_UNREACHABLE'
    );
  }

  if (oembedRes.status === 404) {
    throw new YouTubeInspectError(
      'This YouTube video could not be found, has been removed, or is set to private.',
      404,
      'VIDEO_UNAVAILABLE'
    );
  }

  if (oembedRes.status === 401 || oembedRes.status === 403) {
    throw new YouTubeInspectError(
      'Access to this YouTube video metadata is restricted (private, age-restricted, or embedding disabled by the owner). Configure YOUTUBE_DATA_API_KEY on the server for detailed API diagnostics.',
      403,
      'VIDEO_RESTRICTED'
    );
  }

  if (!oembedRes.ok) {
    throw new YouTubeInspectError(
      `YouTube metadata lookup returned HTTP ${oembedRes.status}.`,
      502,
      'YOUTUBE_OEMBED_ERROR'
    );
  }

  const oembedData = (await oembedRes.json().catch(() => ({}))) as YouTubeOEmbedResponse;
  const title = (oembedData.title || '').trim();
  if (!title) {
    throw new YouTubeInspectError(
      'YouTube oEmbed response did not contain a video title.',
      502,
      'METADATA_INCOMPLETE'
    );
  }

  const thumbnailUrl =
    typeof oembedData.thumbnail_url === 'string' && oembedData.thumbnail_url.startsWith('https://')
      ? oembedData.thumbnail_url
      : `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

  return {
    videoId,
    canonicalUrl,
    originalUrl: rawUrl.trim(),
    title,
    channelName: (oembedData.author_name || '').trim() || 'YouTube Creator',
    thumbnailUrl,
    durationSeconds: 0,
    durationAvailable: false,
    ageRestricted: false,
    embeddable: true,
    metadataSource: 'youtube_oembed',
    directStreamAvailable: false,
    accessNotice:
      'Retrieved official YouTube title, channel, and thumbnail via YouTube oEmbed (configure YOUTUBE_DATA_API_KEY on the server to also fetch exact YouTube duration and restriction flags). Because a YouTube URL alone does not provide authorized video stream access, upload your original video file or connect an authorized Cloud Storage source to analyze and render Shorts.',
  };
}

function assertObjectOwnership(objectPath: string, uid: string): void {
  // Block cross-tenant reads inside /users/<otherUid>/...
  const normalized = objectPath.replace(/^\/+/, '');
  if (normalized.startsWith('users/')) {
    const ownerSegment = normalized.split('/')[1] || '';
    if (ownerSegment !== uid) {
      throw new YouTubeInspectError(
        'Access denied: you cannot import a Cloud Storage object belonging to another user.',
        403,
        'UNAUTHORIZED_SOURCE_ACCESS'
      );
    }
  }
}

function isSupportedVideoContentTypeOrName(contentType: string, fileName: string): boolean {
  const lowerType = (contentType || '').toLowerCase();
  if (lowerType.startsWith('video/')) return true;
  if (lowerType === '' || lowerType === 'application/octet-stream') {
    const ext = path.extname(fileName).toLowerCase();
    return ALLOWED_VIDEO_EXTENSIONS.includes(ext);
  }
  return false;
}

export async function verifyAuthorizedMediaSource(params: {
  uid: string;
  projectId: string;
  sourceUrl: string;
  maxUploadSizeBytes: number;
}): Promise<AuthorizedSourceVerification> {
  const { uid, projectId, sourceUrl, maxUploadSizeBytes } = params;
  if (!isValidEntityId(uid) || !isValidEntityId(projectId)) {
    throw new YouTubeInspectError('Invalid user or project identifier.', 400, 'INVALID_ID');
  }

  const parsed = parseAuthorizedCloudSourceUrl(sourceUrl);
  if (!parsed.valid || !parsed.normalizedUrl || !parsed.provider || !parsed.objectPath || !parsed.bucket) {
    throw new YouTubeInspectError(
      parsed.error || 'Invalid authorized Cloud Storage source URL.',
      400,
      'INVALID_SOURCE_URL'
    );
  }

  assertObjectOwnership(parsed.objectPath, uid);
  const safeBaseName = path.basename(parsed.fileName || 'source.mp4').replace(/[^a-zA-Z0-9._-]/g, '_');

  // Case 1: gs://bucket/objectPath -> verify against configured GCS bucket
  if (parsed.normalizedUrl.startsWith('gs://')) {
    const storageStatus = await checkCloudStorageStatus();
    if (storageStatus.provider !== 'gcs' || !storageStatus.bucketName) {
      throw new YouTubeInspectError(
        'gs:// URI verification requires GCS_BUCKET_NAME to be configured on the backend.',
        503,
        'GCS_NOT_CONFIGURED'
      );
    }
    if (parsed.bucket !== storageStatus.bucketName) {
      throw new YouTubeInspectError(
        `Access denied: gs:// bucket "${parsed.bucket}" does not match the workspace's configured GCS bucket.`,
        403,
        'BUCKET_MISMATCH'
      );
    }

    const storage = getGcsClient();
    const file = storage.bucket(parsed.bucket).file(parsed.objectPath);
    let metadata: Record<string, unknown>;
    try {
      const [meta] = await file.getMetadata();
      metadata = meta as Record<string, unknown>;
    } catch {
      throw new YouTubeInspectError(
        'The specified gs:// video object could not be found or read in Google Cloud Storage.',
        404,
        'SOURCE_NOT_FOUND'
      );
    }

    const fileSize = Number(metadata.size || 0);
    const contentType = String(metadata.contentType || '');
    if (!Number.isFinite(fileSize) || fileSize <= 0) {
      throw new YouTubeInspectError('The Cloud Storage video file is empty (0 bytes).', 400, 'EMPTY_SOURCE');
    }
    if (fileSize > maxUploadSizeBytes) {
      throw new YouTubeInspectError(
        'The Cloud Storage video exceeds the configured maximum upload size.',
        400,
        'SOURCE_TOO_LARGE'
      );
    }
    if (!isSupportedVideoContentTypeOrName(contentType, safeBaseName)) {
      throw new YouTubeInspectError(
        `Unsupported Cloud Storage media type (${contentType || 'unknown'}). Provide an MP4, MOV, WEBM, or M4V video.`,
        400,
        'UNSUPPORTED_MEDIA_TYPE'
      );
    }

    return {
      verified: true,
      storageProvider: 'gcs',
      storagePath: parsed.objectPath,
      authorizedVideoUrl: `https://storage.googleapis.com/${parsed.bucket}/${parsed.objectPath}`,
      fileName: safeBaseName,
      fileSize,
      safeDisplayLabel: parsed.safeDisplayLabel || `${parsed.bucket}/${safeBaseName}`,
    };
  }

  // Case 2: HTTPS Cloud Storage URL (Firebase Storage / GCS signed or authorized object URL)
  let headRes: Response;
  try {
    headRes = await fetch(parsed.normalizedUrl, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new YouTubeInspectError(
      'Unable to verify the authorized Cloud Storage video URL. Ensure the URL is reachable directly without redirects and permissions allow read access.',
      502,
      'SOURCE_UNREACHABLE'
    );
  }

  if (!headRes.ok) {
    throw new YouTubeInspectError(
      `Authorized Cloud Storage source returned HTTP ${headRes.status}. Verify read permissions or signed URL expiration.`,
      headRes.status === 403 || headRes.status === 401 ? 403 : 400,
      'SOURCE_ACCESS_DENIED'
    );
  }

  const contentType = headRes.headers.get('content-type') || '';
  const contentLength = Number(headRes.headers.get('content-length') || 0);
  if (!isSupportedVideoContentTypeOrName(contentType, safeBaseName)) {
    throw new YouTubeInspectError(
      `Unsupported content type (${contentType || 'unknown'}). Source URL must point to a valid MP4, MOV, WEBM, or M4V video.`,
      400,
      'UNSUPPORTED_MEDIA_TYPE'
    );
  }
  if (contentLength > maxUploadSizeBytes) {
    throw new YouTubeInspectError(
      'The Cloud Storage video exceeds the configured maximum file size limit.',
      400,
      'SOURCE_TOO_LARGE'
    );
  }

  const estimatedSize = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 1024;
  return {
    verified: true,
    storageProvider: parsed.provider,
    storagePath: `authorized_source/${uid}/${projectId}/${safeBaseName}`,
    authorizedVideoUrl: parsed.normalizedUrl,
    fileName: safeBaseName,
    fileSize: estimatedSize,
    safeDisplayLabel: parsed.safeDisplayLabel || `${parsed.host}/${safeBaseName}`,
  };
}
