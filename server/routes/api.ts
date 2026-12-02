import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import JSZip from 'jszip';
import {
  ASPECT_RATIOS,
  CAPTION_STYLES,
  EXPORT_PRESETS,
  EXPORT_QUALITIES,
  SUPPORTED_GEMINI_MODELS,
  type AdminAiSettings,
  type AspectRatio,
  type CaptionStyle,
  type CaptionStyleConfig,
  type ExportPreset,
  type ExportQuality,
  type ProjectConfigInput,
  type StorageProvider,
  type SubtitleCue,
} from '../../src/types/models.ts';
import {
  isValidEntityId,
  normalizeCaptionStyle,
  validateProjectConfig,
  validateVideoFile,
} from '../../src/utils/validation.ts';
import {
  checkCloudStorageStatus,
  getGcsClient,
  getUploadConfig,
} from '../config/uploadConfig.ts';
import {
  requireVerifiedUser,
  type AuthenticatedRequest,
} from '../middleware/authMiddleware.ts';
import {
  getAdminAiSettings,
  isAdminEmail,
  updateAdminAiSettings,
} from '../services/adminSettingsService.ts';
import {
  generateClipAssistantResponse,
  generateClipContentSuggestions,
} from '../services/clipAssistantService.ts';
import {
  isGeminiConfigured,
  resolveGeminiModel,
} from '../services/geminiClient.ts';
import {
  cancelUserJob,
  deleteAllUserBackendData,
  deleteProjectBackendData,
  enqueueAnalysisJob,
  enqueueExportJob,
  getProcessingMode,
  getUserJob,
  getUserProjectTranscript,
  listUserExports,
  listUserJobs,
  rerenderSingleClip,
  retryExportJob,
  retryUserJob,
} from '../services/jobManager.ts';
import { buildPhase2PipelinePlan } from '../services/phase2Architecture.ts';
import {
  isAllowedRemoteMediaUrl,
  isSafeFileName,
  isValidArtifactCategory,
  resolveArtifactFilePath,
  verifyArtifactSignature,
} from '../services/storageService.ts';
import {
  inspectYouTubeVideo,
  verifyAuthorizedMediaSource,
  YouTubeInspectError,
} from '../services/youtubeService.ts';

export const apiRouter = Router();

function checkFfmpegBinaryAvailable(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

apiRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'clippilot-api',
    phase: 'phase-3-studio',
    ffmpegAvailable: checkFfmpegBinaryAvailable(),
    aiEngineConfigured: isGeminiConfigured(),
  });
});

apiRouter.get('/config/upload', async (_req, res) => {
  try {
    const config = await getUploadConfig();
    res.json(config);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load upload configuration.',
    });
  }
});

apiRouter.post('/youtube/inspect', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    if (!uid || !isValidEntityId(uid)) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const { url } = req.body as { url?: string };
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'A YouTube video URL is required.' });
      return;
    }

    const metadata = await inspectYouTubeVideo(url);
    res.json({ metadata });
  } catch (error) {
    if (error instanceof YouTubeInspectError) {
      res.status(error.statusCode).json({
        code: error.code,
        error: error.message,
      });
      return;
    }
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to inspect YouTube video metadata.',
    });
  }
});

apiRouter.post('/youtube/verify-source', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    if (!uid || !isValidEntityId(uid)) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const { projectId, sourceUrl } = req.body as {
      projectId?: string;
      sourceUrl?: string;
    };

    if (!projectId || !isValidEntityId(projectId)) {
      res.status(400).json({ error: 'Valid projectId is required.' });
      return;
    }
    if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) {
      res.status(400).json({ error: 'An authorized Cloud Storage source URL is required.' });
      return;
    }

    const uploadConfig = await getUploadConfig();
    const verification = await verifyAuthorizedMediaSource({
      uid,
      projectId,
      sourceUrl,
      maxUploadSizeBytes: uploadConfig.maxUploadSizeBytes,
    });
    res.json({ verification });
  } catch (error) {
    if (error instanceof YouTubeInspectError) {
      res.status(error.statusCode).json({
        code: error.code,
        error: error.message,
      });
      return;
    }
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to verify authorized video source.',
    });
  }
});

apiRouter.post('/uploads/session', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    if (!uid || !isValidEntityId(uid)) {
      res.status(401).json({ error: 'Invalid user identity.' });
      return;
    }

    const { projectId, fileName, fileSize, contentType } = req.body as {
      projectId?: string;
      fileName?: string;
      fileSize?: number;
      contentType?: string;
    };

    if (!projectId || !isValidEntityId(projectId)) {
      res.status(400).json({ error: 'Valid projectId is required.' });
      return;
    }

    if (typeof fileName !== 'string' || typeof fileSize !== 'number') {
      res.status(400).json({ error: 'fileName and fileSize are required.' });
      return;
    }

    const uploadConfig = await getUploadConfig();
    const validation = validateVideoFile(
      {
        name: fileName,
        size: fileSize,
        type: typeof contentType === 'string' ? contentType : '',
      },
      uploadConfig.maxUploadSizeBytes
    );

    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const storageStatus = await checkCloudStorageStatus();
    if (!storageStatus.configured) {
      res.status(503).json({
        code: 'STORAGE_NOT_CONFIGURED',
        error: storageStatus.message,
        storage: storageStatus,
      });
      return;
    }

    const safeBaseName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `users/${uid}/projects/${projectId}/${safeBaseName}`;

    if (storageStatus.provider === 'gcs') {
      const storage = getGcsClient();
      const bucket = storage.bucket(storageStatus.bucketName);
      const file = bucket.file(storagePath);
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;

      const [resumableUri] = await file.createResumableUpload({
        origin,
        metadata: {
          contentType: contentType || 'video/mp4',
        },
      });

      res.json({
        provider: 'gcs',
        bucketName: storageStatus.bucketName,
        storagePath,
        resumableUploadUri: resumableUri,
        publicObjectUrl: `https://storage.googleapis.com/${storageStatus.bucketName}/${storagePath}`,
      });
      return;
    }

    res.json({
      provider: 'firebase_storage',
      bucketName: storageStatus.bucketName,
      storagePath,
      resumableUploadUri: null,
    });
  } catch (error) {
    res.status(500).json({
      code: 'UPLOAD_SESSION_ERROR',
      error:
        error instanceof Error
          ? error.message
          : 'Failed to create cloud storage upload session.',
    });
  }
});

apiRouter.post('/projects/:projectId/analyze', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { projectId } = req.params;
    if (!uid || !isValidEntityId(uid)) {
      res.status(401).json({ error: 'Invalid user identity.' });
      return;
    }
    if (!projectId || !isValidEntityId(projectId)) {
      res.status(400).json({ error: 'Invalid projectId.' });
      return;
    }

    const body = req.body as ProjectConfigInput & {
      jobId?: string;
      originalFileName?: string;
      originalVideoUrl?: string;
      storagePath?: string;
      storageProvider?: StorageProvider;
    };

    const validation = validateProjectConfig(body);
    if (!validation.valid) {
      res.status(400).json({
        error: validation.errors[0],
        errors: validation.errors,
      });
      return;
    }

    if (
      typeof body.originalVideoUrl !== 'string' ||
      !body.originalVideoUrl.trim() ||
      typeof body.storagePath !== 'string' ||
      !body.storagePath.trim()
    ) {
      res.status(400).json({
        error: 'Uploaded video storagePath and originalVideoUrl are required before starting AI analysis.',
      });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        code: 'GEMINI_NOT_CONFIGURED',
        error:
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets and retry.',
      });
      return;
    }

    if (!checkFfmpegBinaryAvailable()) {
      res.status(503).json({
        code: 'FFMPEG_UNAVAILABLE',
        error: 'FFmpeg binary is unavailable on the processing worker.',
      });
      return;
    }

    const adminSettings = await getAdminAiSettings();
    const storageProvider: StorageProvider =
      body.storageProvider === 'gcs' ? 'gcs' : 'firebase_storage';

    const { duplicate, job } = await enqueueAnalysisJob({
      jobId: body.jobId,
      projectId,
      userId: uid,
      originalFileName: (body.originalFileName || `${body.projectName}.mp4`).slice(0, 260),
      originalVideoUrl: body.originalVideoUrl.trim(),
      storagePath: body.storagePath.trim(),
      storageProvider,
      config: {
        projectName: body.projectName.trim(),
        videoType: body.videoType,
        targetPlatform: body.targetPlatform,
        clipDuration: body.clipDuration,
        aspectRatio: body.aspectRatio,
        captionsEnabled: body.captionsEnabled,
        captionLanguage: body.captionLanguage,
        captionStyle: normalizeCaptionStyle(body.captionStyle),
        geminiModel: resolveGeminiModel(body.geminiModel || adminSettings.defaultModel),
        numberOfClips: body.numberOfClips,
      },
    });

    const pipelinePlan = buildPhase2PipelinePlan(projectId, body);
    res.status(202).json({
      accepted: true,
      duplicate,
      status: job.status,
      workerActive: true,
      processingMode: job.processingMode,
      message: duplicate
        ? 'An active AI analysis job is already running for this project.'
        : job.processingMode === 'cloud_tasks'
          ? 'Video queued for distributed Cloud Tasks AI analysis and FFmpeg rendering.'
          : 'Video queued for asynchronous AI analysis and FFmpeg rendering (Development Async Worker). You can leave this page and return later.',
      job,
      pipelinePlan,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to start AI analysis job.',
    });
  }
});

apiRouter.get('/jobs', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const jobs = await listUserJobs(uid);
    res.json({ jobs, processingMode: getProcessingMode() });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list processing jobs.',
    });
  }
});

apiRouter.get('/jobs/:jobId', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { jobId } = req.params;
    if (!uid || !jobId || !isValidEntityId(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = await getUserJob(uid, jobId);
    if (!job) {
      res.status(404).json({ error: 'Processing job not found.' });
      return;
    }
    res.json({ job });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load job status.',
    });
  }
});

apiRouter.post('/jobs/:jobId/retry', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { jobId } = req.params;
    if (!uid || !jobId || !isValidEntityId(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = await retryUserJob(uid, jobId);
    res.status(202).json({ accepted: true, job });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to retry job.',
    });
  }
});

apiRouter.post('/jobs/:jobId/cancel', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { jobId } = req.params;
    if (!uid || !jobId || !isValidEntityId(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = await cancelUserJob(uid, jobId);
    res.json({ cancelled: true, job });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to cancel job.',
    });
  }
});

apiRouter.get('/projects/:projectId/transcript', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { projectId } = req.params;
    if (!uid || !projectId || !isValidEntityId(projectId)) {
      res.status(400).json({ error: 'Invalid projectId.' });
      return;
    }
    const transcript = await getUserProjectTranscript(uid, projectId);
    if (!transcript) {
      res.status(404).json({ error: 'Transcript not available for this project yet.' });
      return;
    }
    res.json({ transcript });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load project transcript.',
    });
  }
});

apiRouter.post('/projects/:projectId/clips/:clipId/rerender', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { projectId, clipId } = req.params;
    if (!uid || !projectId || !clipId || !isValidEntityId(projectId) || !isValidEntityId(clipId)) {
      res.status(400).json({ error: 'Valid projectId and clipId are required.' });
      return;
    }

    const body = req.body as {
      originalFileName?: string;
      originalVideoUrl?: string;
      storagePath?: string;
      storageProvider?: StorageProvider;
      startTime?: number;
      endTime?: number;
      aspectRatio?: AspectRatio;
      cropXOffset?: number;
      captionsEnabled?: boolean;
      captionStyle?: CaptionStyle;
      captionConfig?: Partial<CaptionStyleConfig>;
      customCues?: SubtitleCue[];
    };

    if (
      typeof body.originalVideoUrl !== 'string' ||
      typeof body.storagePath !== 'string' ||
      typeof body.startTime !== 'number' ||
      typeof body.endTime !== 'number' ||
      body.endTime <= body.startTime
    ) {
      res.status(400).json({ error: 'Valid source video info and startTime < endTime are required.' });
      return;
    }

    const aspectRatio = (ASPECT_RATIOS as readonly string[]).includes(String(body.aspectRatio))
      ? (body.aspectRatio as AspectRatio)
      : '9:16 Vertical';
    const captionStyle = normalizeCaptionStyle(body.captionStyle);
    const cropXOffset =
      typeof body.cropXOffset === 'number' && Number.isFinite(body.cropXOffset)
        ? Math.max(0, Math.min(1, body.cropXOffset))
        : 0.5;

    const rendered = await rerenderSingleClip({
      uid,
      projectId,
      clipId,
      originalFileName: (body.originalFileName || `${projectId}.mp4`).slice(0, 260),
      originalVideoUrl: body.originalVideoUrl.trim(),
      storagePath: body.storagePath.trim(),
      storageProvider: body.storageProvider === 'gcs' ? 'gcs' : 'firebase_storage',
      startTime: body.startTime,
      endTime: body.endTime,
      aspectRatio,
      cropXOffset,
      captionsEnabled: Boolean(body.captionsEnabled),
      captionStyle,
      captionConfig: body.captionConfig,
      customCues: Array.isArray(body.customCues) ? body.customCues : undefined,
    });

    res.json({
      rerendered: true,
      cropXOffset,
      framingMode: 'manual',
      aspectRatio,
      captionStyle,
      ...rendered,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to re-render clip with FFmpeg.',
    });
  }
});

// ==================================================
// PHASE 3: AI CLIP EDITOR ASSISTANT & CONTENT GEN
// ==================================================

apiRouter.post('/projects/:projectId/clips/:clipId/assistant', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { projectId, clipId } = req.params;
    if (!uid || !projectId || !clipId || !isValidEntityId(projectId) || !isValidEntityId(clipId)) {
      res.status(400).json({ error: 'Valid projectId and clipId are required.' });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        code: 'GEMINI_NOT_CONFIGURED',
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const body = req.body as {
      prompt?: string;
      projectName?: string;
      videoType?: string;
      targetPlatform?: string;
      captionLanguage?: string;
      videoDurationSeconds?: number;
      clipTitle?: string;
      clipStartSeconds?: number;
      clipEndSeconds?: number;
      clipAspectRatio?: AspectRatio;
      currentCues?: SubtitleCue[];
      geminiModel?: string;
    };

    if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
      res.status(400).json({ error: 'An assistant prompt or action is required.' });
      return;
    }

    const adminSettings = await getAdminAiSettings();
    const transcript = await getUserProjectTranscript(uid, projectId);
    const response = await generateClipAssistantResponse({
      prompt: body.prompt.trim().slice(0, 600),
      projectName: String(body.projectName || 'Video Project').slice(0, 160),
      videoType: String(body.videoType || 'Podcast').slice(0, 60),
      targetPlatform: String(body.targetPlatform || 'YouTube Shorts').slice(0, 60),
      captionLanguage: String(body.captionLanguage || 'English').slice(0, 40),
      videoDurationSeconds: Number(body.videoDurationSeconds) || 0,
      clipTitle: String(body.clipTitle || 'Clip').slice(0, 160),
      clipStartSeconds: Math.max(0, Number(body.clipStartSeconds) || 0),
      clipEndSeconds: Math.max(1, Number(body.clipEndSeconds) || 30),
      clipAspectRatio: (ASPECT_RATIOS as readonly string[]).includes(String(body.clipAspectRatio))
        ? (body.clipAspectRatio as AspectRatio)
        : '9:16 Vertical',
      currentCues: Array.isArray(body.currentCues) ? body.currentCues : [],
      transcript,
      geminiModel: body.geminiModel || adminSettings.defaultModel,
    });

    res.json({ suggestion: response });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'AI Clip Assistant failed to analyze clip.',
    });
  }
});

apiRouter.post('/projects/:projectId/clips/:clipId/content', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { projectId, clipId } = req.params;
    if (!uid || !projectId || !clipId || !isValidEntityId(projectId) || !isValidEntityId(clipId)) {
      res.status(400).json({ error: 'Valid projectId and clipId are required.' });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        code: 'GEMINI_NOT_CONFIGURED',
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const body = req.body as {
      projectName?: string;
      videoType?: string;
      targetPlatform?: string;
      captionLanguage?: string;
      clipTitle?: string;
      clipStartSeconds?: number;
      clipEndSeconds?: number;
      geminiModel?: string;
    };

    const adminSettings = await getAdminAiSettings();
    const transcript = await getUserProjectTranscript(uid, projectId);
    const content = await generateClipContentSuggestions({
      projectName: String(body.projectName || 'Video Project').slice(0, 160),
      videoType: String(body.videoType || 'Podcast').slice(0, 60),
      targetPlatform: String(body.targetPlatform || 'YouTube Shorts').slice(0, 60),
      captionLanguage: String(body.captionLanguage || 'English').slice(0, 40),
      clipTitle: String(body.clipTitle || 'Clip').slice(0, 160),
      clipStartSeconds: Math.max(0, Number(body.clipStartSeconds) || 0),
      clipEndSeconds: Math.max(1, Number(body.clipEndSeconds) || 30),
      transcript,
      geminiModel: body.geminiModel || adminSettings.defaultModel,
    });

    res.json({ content });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to generate AI clip content suggestions.',
    });
  }
});

// ==================================================
// PHASE 3: ASYNC VIDEO EXPORT SYSTEM & BULK ZIP
// ==================================================

apiRouter.post('/projects/:projectId/clips/:clipId/export', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { projectId, clipId } = req.params;
    if (!uid || !projectId || !clipId || !isValidEntityId(projectId) || !isValidEntityId(clipId)) {
      res.status(400).json({ error: 'Valid projectId and clipId are required.' });
      return;
    }

    if (!checkFfmpegBinaryAvailable()) {
      res.status(503).json({ error: 'FFmpeg binary is unavailable on the server.' });
      return;
    }

    const body = req.body as {
      exportId?: string;
      clipTitle?: string;
      originalFileName?: string;
      originalVideoUrl?: string;
      storagePath?: string;
      storageProvider?: StorageProvider;
      startTime?: number;
      endTime?: number;
      cropXOffset?: number;
      preset?: ExportPreset;
      quality?: ExportQuality;
      captionsEnabled?: boolean;
      captionStyle?: CaptionStyle;
      captionConfig?: Partial<CaptionStyleConfig>;
      customCues?: SubtitleCue[];
      sourceWidth?: number;
      sourceHeight?: number;
      customCrf?: number;
      customFps?: number;
    };

    if (
      typeof body.originalVideoUrl !== 'string' ||
      typeof body.storagePath !== 'string' ||
      typeof body.startTime !== 'number' ||
      typeof body.endTime !== 'number' ||
      body.endTime <= body.startTime
    ) {
      res.status(400).json({ error: 'Valid source video info and startTime < endTime are required.' });
      return;
    }

    const preset = (EXPORT_PRESETS as readonly string[]).includes(String(body.preset))
      ? (body.preset as ExportPreset)
      : 'YouTube Shorts';
    const quality = (EXPORT_QUALITIES as readonly string[]).includes(String(body.quality))
      ? (body.quality as ExportQuality)
      : 'High Quality';

    const job = await enqueueExportJob({
      exportId: body.exportId,
      userId: uid,
      projectId,
      clipId,
      clipTitle: (body.clipTitle || 'Clip Export').slice(0, 160),
      originalFileName: (body.originalFileName || `${projectId}.mp4`).slice(0, 260),
      originalVideoUrl: body.originalVideoUrl.trim(),
      storagePath: body.storagePath.trim(),
      storageProvider: body.storageProvider === 'gcs' ? 'gcs' : 'firebase_storage',
      startTime: body.startTime,
      endTime: body.endTime,
      cropXOffset: typeof body.cropXOffset === 'number' ? Math.max(0, Math.min(1, body.cropXOffset)) : 0.5,
      preset,
      quality,
      captionsEnabled: body.captionsEnabled !== false,
      captionStyle: normalizeCaptionStyle(body.captionStyle),
      captionConfig: body.captionConfig,
      customCues: Array.isArray(body.customCues) ? body.customCues : undefined,
      sourceWidth: body.sourceWidth,
      sourceHeight: body.sourceHeight,
      customCrf: body.customCrf,
      customFps: body.customFps,
    });

    res.status(202).json({ accepted: true, exportJob: job });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to enqueue export job.',
    });
  }
});

apiRouter.get('/exports', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const exportsList = await listUserExports(uid);
    res.json({ exports: exportsList });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list export jobs.',
    });
  }
});

apiRouter.post('/exports/:exportId/retry', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { exportId } = req.params;
    if (!uid || !exportId || !isValidEntityId(exportId)) {
      res.status(400).json({ error: 'Invalid exportId.' });
      return;
    }
    const exportJob = await retryExportJob(uid, exportId);
    res.status(202).json({ accepted: true, exportJob });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to retry export job.',
    });
  }
});

apiRouter.post('/clips/bulk-zip', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    if (!uid || !isValidEntityId(uid)) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = req.body as {
      clips?: Array<{
        clipId: string;
        projectId: string;
        title?: string;
        videoUrl?: string;
        subtitleSrtUrl?: string;
      }>;
    };

    const items = Array.isArray(body.clips) ? body.clips.slice(0, 30) : [];
    if (items.length === 0) {
      res.status(400).json({ error: 'Select at least one completed clip to export as ZIP.' });
      return;
    }

    const zip = new JSZip();
    let filesAdded = 0;

    for (const item of items) {
      if (!isValidEntityId(item.clipId) || !isValidEntityId(item.projectId)) continue;
      const safeTitle = (item.title || item.clipId)
        .replace(/[^a-zA-Z0-9._\-\s]/g, '')
        .trim()
        .replace(/\s+/g, '_')
        .slice(0, 60) || item.clipId;
      const baseName = `${safeTitle}_${item.clipId.slice(-6)}`;

      const localClipPath = resolveArtifactFilePath(uid, item.projectId, 'clips', `${item.clipId}.mp4`);
      if (fs.existsSync(localClipPath)) {
        zip.file(`${baseName}.mp4`, fs.createReadStream(localClipPath));
        filesAdded++;
      } else if (item.videoUrl && isAllowedRemoteMediaUrl(item.videoUrl)) {
        const resp = await fetch(item.videoUrl);
        if (resp.ok) {
          const buf = Buffer.from(await resp.arrayBuffer());
          zip.file(`${baseName}.mp4`, buf);
          filesAdded++;
        }
      }

      const localSrtPath = resolveArtifactFilePath(uid, item.projectId, 'subtitles', `${item.clipId}.srt`);
      if (fs.existsSync(localSrtPath)) {
        zip.file(`${baseName}.srt`, fs.createReadStream(localSrtPath));
      }
    }

    if (filesAdded === 0) {
      res.status(404).json({
        error: 'No rendered MP4 clip files were found for the selected items. Ensure clips finished rendering first.',
      });
      return;
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="clippilot-clips-${Date.now()}.zip"`);

    const zipStream = zip.generateNodeStream({
      type: 'nodebuffer',
      streamFiles: true,
      compression: 'STORE',
    });
    zipStream.pipe(res);
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to create ZIP archive.',
      });
    }
  }
});

// ==================================================
// PHASE 3: PROJECT & ACCOUNT CLEANUP + ADMIN AI SETTINGS
// ==================================================

apiRouter.delete('/projects/:projectId/artifacts', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    const { projectId } = req.params;
    if (!uid || !projectId || !isValidEntityId(uid) || !isValidEntityId(projectId)) {
      res.status(400).json({ error: 'Valid projectId is required.' });
      return;
    }
    await deleteProjectBackendData(uid, projectId);
    res.json({ deleted: true, projectId });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete project artifacts.',
    });
  }
});

apiRouter.delete('/account/data', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.user?.uid;
    if (!uid || !isValidEntityId(uid)) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    await deleteAllUserBackendData(uid);
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to purge user backend artifacts.',
    });
  }
});

apiRouter.get('/admin/ai-settings', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    const settings = await getAdminAiSettings();
    const isAdmin = isAdminEmail(req.user?.email, req.user?.emailVerified);
    res.json({
      isAdmin,
      settings,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load AI configuration.',
    });
  }
});

apiRouter.put('/admin/ai-settings', requireVerifiedUser, async (req: AuthenticatedRequest, res) => {
  try {
    if (!isAdminEmail(req.user?.email, req.user?.emailVerified)) {
      res.status(403).json({
        error: 'Administrator privileges are required to modify AI engine settings.',
      });
      return;
    }

    const updates = req.body as Partial<AdminAiSettings>;
    const saved = await updateAdminAiSettings({
      adminEmail: req.user?.email || 'admin',
      updates,
    });
    res.json({ updated: true, settings: saved });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid AI settings update.',
    });
  }
});

// Authenticated + HMAC-signed artifact streamer with HTTP Range support
apiRouter.get('/artifacts/:projectId/:category/:fileName', (req, res) => {
  try {
    const { projectId, category, fileName } = req.params;
    const uid = typeof req.query.uid === 'string' ? req.query.uid : '';
    const exp = typeof req.query.exp === 'string' ? req.query.exp : '';
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    if (
      !isValidEntityId(uid) ||
      !isValidEntityId(projectId) ||
      !isValidArtifactCategory(category) ||
      !isSafeFileName(fileName)
    ) {
      res.status(400).json({ error: 'Invalid artifact request.' });
      return;
    }

    if (!verifyArtifactSignature({ uid, projectId, category, fileName, exp, sig })) {
      res.status(403).json({ error: 'Invalid or expired artifact signature.' });
      return;
    }

    const filePath = resolveArtifactFilePath(uid, projectId, category, fileName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Artifact file not found.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const ext = path.extname(fileName).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.mp3': 'audio/mpeg',
      '.json': 'application/json; charset=utf-8',
      '.srt': 'application/x-subrip; charset=utf-8',
      '.vtt': 'text/vtt; charset=utf-8',
    };
    const contentType = mimeMap[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', contentType);

    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    }

    const range = req.headers.range;
    if (range && ext === '.mp4') {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
        if (start >= stat.size || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
          return;
        }
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': contentType,
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', stat.size);
    fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to stream artifact.',
    });
  }
});

apiRouter.get('/architecture/phase2', requireVerifiedUser, async (_req, res) => {
  const settings = await getAdminAiSettings();
  res.json({
    phase: 3,
    aiEngineConfigured: isGeminiConfigured(),
    geminiModel: settings.defaultModel,
    transcribeModel: settings.transcribeModel,
    enabledModels: settings.enabledModels,
    ffmpegWorkerConfigured: checkFfmpegBinaryAvailable(),
    processingMode: getProcessingMode(),
    supportedAspectRatios: [...ASPECT_RATIOS],
    supportedCaptionLanguages: ['English', 'Malayalam', 'Hindi', 'Other'],
    supportedCaptionStyles: [...CAPTION_STYLES],
    supportedModels: [
      ...SUPPORTED_GEMINI_MODELS.filter((m) =>
        settings.enabledModels.includes(m.id)
      ).map((m) => ({
        id: m.id as string,
        label: m.label as string,
        description: m.description as string,
      })),
      ...settings.enabledModels
        .filter((id) => !SUPPORTED_GEMINI_MODELS.some((m) => m.id === id))
        .map((id) => ({
          id,
          label: id,
          description: 'Custom administrator-enabled Gemini model.',
        })),
    ],
  });
});
