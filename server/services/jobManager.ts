import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  AspectRatio,
  BackendJobSnapshot,
  CaptionStyle,
  CaptionStyleConfig,
  ExportJobSnapshot,
  ExportPreset,
  ExportQuality,
  JobStatus,
  ProcessingMode,
  ProjectConfigInput,
  StorageProvider,
  SubtitleCue,
  VideoProbeMetadata,
  VideoTranscript,
} from '../../src/types/models.ts';
import { resolveExportSpec } from '../../src/utils/subtitleHelpers.ts';
import {
  generateSafeId,
  isActiveJobStatus,
  isValidEntityId,
  normalizeCaptionStyle,
} from '../../src/utils/validation.ts';
import { getAdminAiSettings } from './adminSettingsService.ts';
import { selectOptimalClips } from './clipSelectionService.ts';
import { isGeminiConfigured, resolveGeminiModel } from './geminiClient.ts';
import { detectEngagingMoments } from './momentDetectionService.ts';
import {
  deleteAllUserStoredArtifacts,
  deleteProjectStoredArtifacts,
  downloadSourceVideoToDisk,
  persistArtifact,
  signArtifactAccessUrl,
} from './storageService.ts';
import { analyzeSubjectFramingForClip } from './subjectTrackingService.ts';
import { transcribeVideoAudioChunks } from './transcriptionService.ts';
import {
  extractAudioAndChunks,
  extractPreviewFrames,
  extractVideoThumbnail,
  probeVideoMetadata,
} from './videoPreprocessor.ts';
import { renderShortClip } from './videoRenderService.ts';

export interface JobInputPayload {
  jobId?: string;
  projectId: string;
  userId: string;
  originalFileName: string;
  originalVideoUrl: string;
  storagePath: string;
  storageProvider: StorageProvider;
  config: ProjectConfigInput;
}

interface StoredJobRecord extends BackendJobSnapshot {
  input: JobInputPayload;
}

export interface ExportJobInputPayload {
  exportId?: string;
  userId: string;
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
}

interface StoredExportRecord extends ExportJobSnapshot {
  input: ExportJobInputPayload;
}

const JOBS_DIR = path.resolve('/tmp', 'clippilot-jobs');
const EXPORTS_DIR = path.resolve(JOBS_DIR, 'exports');
const WORK_ROOT = path.resolve('/tmp', 'clippilot-work');
const TRANSCRIPTS_DIR = path.resolve(JOBS_DIR, 'transcripts');

const activeQueue: string[] = [];
let workerRunning = false;

const activeExportQueue: string[] = [];
let exportWorkerRunning = false;

function getJobFilePath(jobId: string): string {
  if (!isValidEntityId(jobId)) {
    throw new Error('Invalid jobId.');
  }
  const resolved = path.resolve(JOBS_DIR, `${jobId}.json`);
  if (!resolved.startsWith(JOBS_DIR + path.sep)) {
    throw new Error('Job path escapes confinement directory.');
  }
  return resolved;
}

function getExportFilePath(exportId: string): string {
  if (!isValidEntityId(exportId)) {
    throw new Error('Invalid exportId.');
  }
  const resolved = path.resolve(EXPORTS_DIR, `${exportId}.json`);
  if (!resolved.startsWith(EXPORTS_DIR + path.sep)) {
    throw new Error('Export path escapes confinement directory.');
  }
  return resolved;
}

function getTranscriptFilePath(uid: string, projectId: string): string {
  if (!isValidEntityId(uid) || !isValidEntityId(projectId)) {
    throw new Error('Invalid transcript identifier.');
  }
  const resolved = path.resolve(TRANSCRIPTS_DIR, `${uid}_${projectId}.json`);
  if (!resolved.startsWith(TRANSCRIPTS_DIR + path.sep)) {
    throw new Error('Transcript path escapes confinement directory.');
  }
  return resolved;
}

export function getProcessingMode(): ProcessingMode {
  const hasCloudTasks = Boolean(
    process.env.CLOUD_TASKS_QUEUE?.trim() &&
      process.env.CLOUD_TASKS_LOCATION?.trim() &&
      process.env.WORKER_SERVICE_URL?.trim()
  );
  return hasCloudTasks ? 'cloud_tasks' : 'local_async_worker';
}

async function ensureDirs(): Promise<void> {
  await fsp.mkdir(JOBS_DIR, { recursive: true });
  await fsp.mkdir(EXPORTS_DIR, { recursive: true });
  await fsp.mkdir(TRANSCRIPTS_DIR, { recursive: true });
  await fsp.mkdir(WORK_ROOT, { recursive: true });
}

async function saveJobRecord(record: StoredJobRecord): Promise<void> {
  await ensureDirs();
  record.updatedAtIso = new Date().toISOString();
  const target = getJobFilePath(record.jobId);
  const tmp = `${target}.tmp-${process.pid}`;
  await fsp.writeFile(tmp, JSON.stringify(record, null, 2), 'utf-8');
  await fsp.rename(tmp, target);
}

async function readJobRecord(jobId: string): Promise<StoredJobRecord | null> {
  try {
    const filePath = getJobFilePath(jobId);
    const raw = await fsp.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as StoredJobRecord;
  } catch {
    return null;
  }
}

async function saveExportRecord(record: StoredExportRecord): Promise<void> {
  await ensureDirs();
  record.updatedAtIso = new Date().toISOString();
  const target = getExportFilePath(record.exportId);
  const tmp = `${target}.tmp-${process.pid}`;
  await fsp.writeFile(tmp, JSON.stringify(record, null, 2), 'utf-8');
  await fsp.rename(tmp, target);
}

async function readExportRecord(exportId: string): Promise<StoredExportRecord | null> {
  try {
    const filePath = getExportFilePath(exportId);
    const raw = await fsp.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as StoredExportRecord;
  } catch {
    return null;
  }
}

function refreshSignedUrl(
  uid: string,
  projectId: string,
  url: string,
  category: 'audio' | 'thumbnails' | 'transcripts' | 'clips' | 'subtitles' | 'exports'
): string {
  if (!url || !url.startsWith('/api/artifacts/')) return url;
  const parts = url.split('?')[0].split('/');
  const fileName = parts[parts.length - 1] || '';
  if (!fileName) return url;
  return signArtifactAccessUrl({ uid, projectId, category, fileName });
}

function refreshArtifactSignedUrls(record: StoredJobRecord): BackendJobSnapshot {
  const { input: _ignored, ...snapshot } = record;
  const uid = record.userId;
  const projectId = record.projectId;

  if (snapshot.projectArtifacts) {
    snapshot.projectArtifacts = {
      ...snapshot.projectArtifacts,
      audioUrl: refreshSignedUrl(uid, projectId, snapshot.projectArtifacts.audioUrl, 'audio'),
      transcriptUrl: refreshSignedUrl(
        uid,
        projectId,
        snapshot.projectArtifacts.transcriptUrl,
        'transcripts'
      ),
      thumbnailUrl: refreshSignedUrl(
        uid,
        projectId,
        snapshot.projectArtifacts.thumbnailUrl,
        'thumbnails'
      ),
    };
  }

  if (snapshot.clips) {
    snapshot.clips = snapshot.clips.map((c) => ({
      ...c,
      videoUrl: refreshSignedUrl(uid, projectId, c.videoUrl, 'clips'),
      thumbnailUrl: refreshSignedUrl(uid, projectId, c.thumbnailUrl, 'thumbnails'),
      subtitleSrtUrl: refreshSignedUrl(uid, projectId, c.subtitleSrtUrl, 'subtitles'),
      subtitleVttUrl: refreshSignedUrl(uid, projectId, c.subtitleVttUrl, 'subtitles'),
    }));
  }

  return snapshot;
}

function refreshExportSignedUrls(record: StoredExportRecord): ExportJobSnapshot {
  const { input: _ignored, ...snapshot } = record;
  return {
    ...snapshot,
    videoUrl: refreshSignedUrl(record.userId, record.projectId, snapshot.videoUrl, 'exports'),
    subtitleSrtUrl: refreshSignedUrl(
      record.userId,
      record.projectId,
      snapshot.subtitleSrtUrl,
      'subtitles'
    ),
    subtitleVttUrl: refreshSignedUrl(
      record.userId,
      record.projectId,
      snapshot.subtitleVttUrl,
      'subtitles'
    ),
  };
}

export async function listUserJobs(uid: string): Promise<BackendJobSnapshot[]> {
  if (!isValidEntityId(uid)) return [];
  await ensureDirs();
  const files = await fsp.readdir(JOBS_DIR);
  const results: BackendJobSnapshot[] = [];

  for (const file of files) {
    if (!file.endsWith('.json') || file === 'admin-ai-config.json') continue;
    try {
      const raw = await fsp.readFile(path.join(JOBS_DIR, file), 'utf-8');
      const rec = JSON.parse(raw) as StoredJobRecord;
      if (rec.userId === uid) {
        results.push(refreshArtifactSignedUrls(rec));
      }
    } catch {
      // Skip corrupted or unrelated file
    }
  }

  results.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
  return results;
}

export async function getUserJob(uid: string, jobId: string): Promise<BackendJobSnapshot | null> {
  const rec = await readJobRecord(jobId);
  if (!rec || rec.userId !== uid) return null;
  return refreshArtifactSignedUrls(rec);
}

async function updateJobStage(
  jobId: string,
  status: JobStatus,
  progress: number,
  stageMessage: string,
  extra?: Partial<StoredJobRecord>
): Promise<StoredJobRecord | null> {
  const current = await readJobRecord(jobId);
  if (!current) return null;
  if (current.status === 'Cancelled' || current.status === 'cancelled') {
    return current;
  }
  const updated: StoredJobRecord = {
    ...current,
    ...extra,
    status,
    progress: Math.max(0, Math.min(100, Math.round(progress))),
    stageMessage: stageMessage.slice(0, 500),
  };
  await saveJobRecord(updated);
  console.log(`[ClipPilot][Job ${jobId}] ${status} (${updated.progress}%): ${stageMessage}`);
  return updated;
}

async function checkCancelled(jobId: string): Promise<void> {
  const current = await readJobRecord(jobId);
  if (!current || current.status === 'Cancelled' || current.status === 'cancelled') {
    throw new Error('Job cancelled by user.');
  }
}

async function processSingleJob(jobId: string): Promise<void> {
  const record = await readJobRecord(jobId);
  if (!record) return;
  if (record.status === 'Cancelled' || record.status === 'cancelled') return;

  const { input } = record;
  const workDir = path.resolve(WORK_ROOT, jobId);

  try {
    if (!isGeminiConfigured()) {
      throw new Error(
        'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets and retry.'
      );
    }

    const adminSettings = await getAdminAiSettings();
    const modelName = resolveGeminiModel(input.config.geminiModel || adminSettings.defaultModel);
    const captionStyle = normalizeCaptionStyle(input.config.captionStyle);

    await fsp.mkdir(workDir, { recursive: true });

    // Stage 1: Preprocessing
    await updateJobStage(
      jobId,
      'Preprocessing',
      8,
      'Downloading source video stream and probing streams via FFprobe...'
    );

    const ext = path.extname(input.originalFileName || '.mp4') || '.mp4';
    const localVideoPath = path.join(workDir, `source${ext}`);

    await downloadSourceVideoToDisk({
      uid: input.userId,
      projectId: input.projectId,
      storageProvider: input.storageProvider,
      storagePath: input.storagePath,
      originalVideoUrl: input.originalVideoUrl,
      destPath: localVideoPath,
    });
    await checkCancelled(jobId);

    const metadata: VideoProbeMetadata = await probeVideoMetadata(localVideoPath);
    if (metadata.durationSeconds <= 1) {
      throw new Error('Source video duration is too short or unreadable.');
    }

    await updateJobStage(
      jobId,
      'Preprocessing',
      18,
      `Probed ${metadata.width}x${metadata.height} (${metadata.fps} FPS, ${Math.round(metadata.durationSeconds)}s). Extracting audio & preview frames...`
    );

    const audioDir = path.join(workDir, 'audio');
    const framesDir = path.join(workDir, 'frames');
    const projectThumbLocal = path.join(workDir, 'project_thumb.jpg');

    const [{ fullAudioPath, chunks }, previewFrames] = await Promise.all([
      extractAudioAndChunks({
        inputPath: localVideoPath,
        outputDir: audioDir,
        durationSeconds: metadata.durationSeconds,
        hasAudio: metadata.hasAudio,
        chunkDurationSeconds: adminSettings.chunkDurationSeconds || 300,
      }),
      extractPreviewFrames({
        inputPath: localVideoPath,
        outputDir: framesDir,
        durationSeconds: metadata.durationSeconds,
        maxFrames: 14,
      }),
      extractVideoThumbnail({
        inputPath: localVideoPath,
        outputPath: projectThumbLocal,
        timestampSeconds: Math.min(metadata.durationSeconds * 0.2, 10),
      }),
    ]);

    await checkCancelled(jobId);

    // Stage 2: Transcribing
    await updateJobStage(
      jobId,
      'Transcribing',
      26,
      chunks.length > 0
        ? `Transcribing ${chunks.length} audio chunk${chunks.length > 1 ? 's' : ''} (${input.config.captionLanguage})...`
        : 'No audio track detected; skipping speech transcription and preparing visual analysis...'
    );

    const transcript: VideoTranscript = await transcribeVideoAudioChunks({
      chunks,
      totalDurationSeconds: metadata.durationSeconds,
      languageHint: input.config.captionLanguage,
      analysisModel: modelName,
      onChunkProgress: async (done, total) => {
        const pct = 26 + Math.round((done / Math.max(1, total)) * 20);
        await updateJobStage(
          jobId,
          'Transcribing',
          pct,
          `Transcribed audio chunk ${done} of ${total}...`
        );
      },
    });

    await checkCancelled(jobId);

    await ensureDirs();
    const savedTranscriptLocal = getTranscriptFilePath(input.userId, input.projectId);
    await fsp.writeFile(savedTranscriptLocal, JSON.stringify(transcript, null, 2), 'utf-8');

    // Stage 3: Analyzing with Gemini multimodal AI
    await updateJobStage(
      jobId,
      'Analyzing',
      50,
      `Analyzing transcript (${transcript.segments.length} segments) and ${previewFrames.length} visual frames with ${modelName}...`
    );

    const candidates = await detectEngagingMoments({
      transcript,
      previewFrames,
      metadata,
      config: input.config,
      geminiModel: modelName,
    });
    await checkCancelled(jobId);

    // Stage 4: Selecting Clips
    await updateJobStage(
      jobId,
      'Selecting Clips',
      62,
      `Validating timestamps, snapping sentence boundaries, and ranking ${candidates.length} candidate moments...`
    );

    const selectedClips = selectOptimalClips({
      candidates,
      transcriptSegments: transcript.segments,
      videoDurationSeconds: metadata.durationSeconds,
      targetClipDurationSeconds: input.config.clipDuration,
      requestedClipCount: input.config.numberOfClips,
      maxClipCap: adminSettings.maxClipsPerJob,
    });

    if (selectedClips.length === 0) {
      throw new Error(
        'No clear standalone clip moments met quality and timestamp criteria in this video. Try adjusting target clip duration or uploading a video with clear audio/visual segments.'
      );
    }

    await checkCancelled(jobId);

    // Stage 5: Rendering clips via FFmpeg
    await updateJobStage(
      jobId,
      'Rendering',
      68,
      `Rendering ${selectedClips.length} short-form MP4 clip${selectedClips.length > 1 ? 's' : ''} (${input.config.aspectRatio}, ${captionStyle})...`
    );

    const renderedOutputs: Array<{
      clipId: string;
      candidate: (typeof selectedClips)[number];
      cropXOffset: number;
      framingMode: 'subject_tracked' | 'center_fallback' | 'manual';
      artifacts: Awaited<ReturnType<typeof renderShortClip>>;
    }> = [];

    for (let i = 0; i < selectedClips.length; i++) {
      await checkCancelled(jobId);
      const candidate = selectedClips[i];
      const clipId = generateSafeId('clip');
      const clipWorkDir = path.join(workDir, clipId);

      const pct = 68 + Math.round((i / selectedClips.length) * 20);
      await updateJobStage(
        jobId,
        'Rendering',
        pct,
        `Tracking subject framing & cutting clip ${i + 1}/${selectedClips.length}: "${candidate.title}"...`
      );

      const tracking = await analyzeSubjectFramingForClip({
        inputPath: localVideoPath,
        tempDir: path.join(clipWorkDir, 'tracking'),
        startSeconds: candidate.startSeconds,
        endSeconds: candidate.endSeconds,
        sourceWidth: metadata.width,
        sourceHeight: metadata.height,
        aspectRatio: input.config.aspectRatio,
        geminiModel: modelName,
      });

      const rendered = await renderShortClip({
        inputPath: localVideoPath,
        workDir: clipWorkDir,
        clipId,
        startSeconds: candidate.startSeconds,
        endSeconds: candidate.endSeconds,
        metadata,
        aspectRatio: input.config.aspectRatio,
        cropXOffset: tracking.cropXOffset,
        captionsEnabled: input.config.captionsEnabled,
        captionStyle,
        transcriptSegments: transcript.segments,
      });

      renderedOutputs.push({
        clipId,
        candidate,
        cropXOffset: tracking.cropXOffset,
        framingMode: tracking.framingMode,
        artifacts: rendered,
      });
    }

    await checkCancelled(jobId);

    // Stage 6: Uploading Results
    await updateJobStage(
      jobId,
      'Uploading Results',
      90,
      'Saving transcripts, thumbnails, subtitle files, and rendered MP4 clips...'
    );

    const [audioUpload, transcriptUpload, projectThumbUpload] = await Promise.all([
      fullAudioPath
        ? persistArtifact({
            uid: input.userId,
            projectId: input.projectId,
            category: 'audio',
            fileName: 'audio.mp3',
            localSourcePath: fullAudioPath,
            contentType: 'audio/mpeg',
          })
        : Promise.resolve({ url: '', cloudStoragePath: '', storedInCloud: false }),
      persistArtifact({
        uid: input.userId,
        projectId: input.projectId,
        category: 'transcripts',
        fileName: 'transcript.json',
        localSourcePath: savedTranscriptLocal,
        contentType: 'application/json',
      }),
      persistArtifact({
        uid: input.userId,
        projectId: input.projectId,
        category: 'thumbnails',
        fileName: 'project_thumbnail.jpg',
        localSourcePath: projectThumbLocal,
        contentType: 'image/jpeg',
      }),
    ]);

    const finalClips: NonNullable<BackendJobSnapshot['clips']> = [];
    for (const item of renderedOutputs) {
      const [videoRes, thumbRes, srtRes, vttRes] = await Promise.all([
        persistArtifact({
          uid: input.userId,
          projectId: input.projectId,
          category: 'clips',
          fileName: `${item.clipId}.mp4`,
          localSourcePath: item.artifacts.videoPath,
          contentType: 'video/mp4',
        }),
        persistArtifact({
          uid: input.userId,
          projectId: input.projectId,
          category: 'thumbnails',
          fileName: `${item.clipId}.jpg`,
          localSourcePath: item.artifacts.thumbnailPath,
          contentType: 'image/jpeg',
        }),
        persistArtifact({
          uid: input.userId,
          projectId: input.projectId,
          category: 'subtitles',
          fileName: `${item.clipId}.srt`,
          localSourcePath: item.artifacts.srtPath,
          contentType: 'application/x-subrip',
        }),
        persistArtifact({
          uid: input.userId,
          projectId: input.projectId,
          category: 'subtitles',
          fileName: `${item.clipId}.vtt`,
          localSourcePath: item.artifacts.vttPath,
          contentType: 'text/vtt',
        }),
      ]);

      finalClips.push({
        clipId: item.clipId,
        projectId: input.projectId,
        userId: input.userId,
        startTime: item.candidate.startSeconds,
        endTime: item.candidate.endSeconds,
        originalStartTime: item.candidate.startSeconds,
        originalEndTime: item.candidate.endSeconds,
        title: item.candidate.title,
        description: item.candidate.description || item.candidate.reason || item.candidate.hook,
        score: item.candidate.score,
        hook: item.candidate.hook,
        reason: item.candidate.reason,
        category: item.candidate.category,
        confidence: item.candidate.confidence,
        suggestedTitles: item.candidate.suggestedTitles,
        hashtags: item.candidate.hashtags,
        thumbnailText: item.candidate.thumbnailText,
        videoUrl: videoRes.url,
        thumbnailUrl: thumbRes.url,
        subtitleSrtUrl: srtRes.url,
        subtitleVttUrl: vttRes.url,
        captionStyle,
        captionsEnabled: input.config.captionsEnabled,
        aspectRatio: input.config.aspectRatio,
        cropXOffset: item.cropXOffset,
        framingMode: item.framingMode,
        width: item.artifacts.width,
        height: item.artifacts.height,
        fps: item.artifacts.fps,
        renderStatus: 'rendered',
      });
    }

    await updateJobStage(
      jobId,
      'Completed',
      100,
      `Generated ${finalClips.length} short-form clip${finalClips.length > 1 ? 's' : ''} ready for preview and download.`,
      {
        clipsGeneratedCount: finalClips.length,
        projectArtifacts: {
          durationSeconds: metadata.durationSeconds,
          width: metadata.width,
          height: metadata.height,
          fps: metadata.fps,
          hasAudio: metadata.hasAudio,
          detectedLanguage: transcript.language,
          audioUrl: audioUpload.url,
          transcriptUrl: transcriptUpload.url,
          thumbnailUrl: projectThumbUpload.url,
        },
        clips: finalClips,
      }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected video processing error.';
    const current = await readJobRecord(jobId);
    if (current && current.status !== 'Cancelled' && current.status !== 'cancelled') {
      await updateJobStage(jobId, 'Failed', current.progress, 'Processing failed.', {
        errorMessage: message.slice(0, 1000),
      });
    }
    console.error(`[ClipPilot][Job ${jobId}] Failed:`, message);
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function pumpQueue(): Promise<void> {
  if (workerRunning) return;
  workerRunning = true;
  try {
    while (activeQueue.length > 0) {
      const nextJobId = activeQueue.shift();
      if (nextJobId) {
        await processSingleJob(nextJobId);
      }
    }
  } finally {
    workerRunning = false;
  }
}

export async function enqueueAnalysisJob(payload: JobInputPayload): Promise<{
  duplicate: boolean;
  job: BackendJobSnapshot;
}> {
  await ensureDirs();

  const existingUserJobs = await listUserJobs(payload.userId);
  const activeExisting = existingUserJobs.find(
    (j) => j.projectId === payload.projectId && isActiveJobStatus(j.status)
  );
  if (activeExisting) {
    return { duplicate: true, job: activeExisting };
  }

  const adminSettings = await getAdminAiSettings();
  const jobId = payload.jobId && isValidEntityId(payload.jobId) ? payload.jobId : generateSafeId('job');
  const nowIso = new Date().toISOString();
  const processingMode = getProcessingMode();
  const modelName = resolveGeminiModel(payload.config.geminiModel || adminSettings.defaultModel);

  const record: StoredJobRecord = {
    jobId,
    projectId: payload.projectId,
    userId: payload.userId,
    status: 'Queued',
    progress: 0,
    stageMessage:
      processingMode === 'cloud_tasks'
        ? 'Queued on Cloud Tasks worker queue.'
        : 'Queued in local async background worker (development mode).',
    errorMessage: '',
    processingMode,
    geminiModel: modelName,
    attemptCount: 1,
    clipsGeneratedCount: 0,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    input: payload,
  };

  await saveJobRecord(record);

  activeQueue.push(jobId);
  setImmediate(() => {
    void pumpQueue();
  });

  return { duplicate: false, job: refreshArtifactSignedUrls(record) };
}

export async function retryUserJob(uid: string, jobId: string): Promise<BackendJobSnapshot> {
  const rec = await readJobRecord(jobId);
  if (!rec || rec.userId !== uid) {
    throw new Error('Job not found.');
  }
  if (isActiveJobStatus(rec.status)) {
    return refreshArtifactSignedUrls(rec);
  }
  if (rec.status === 'Completed' || rec.status === 'completed') {
    throw new Error('Completed jobs cannot be retried; start a new analysis job if needed.');
  }

  const retried: StoredJobRecord = {
    ...rec,
    status: 'Queued',
    progress: 0,
    errorMessage: '',
    stageMessage: 'Re-queued for retry.',
    attemptCount: Math.min(20, (rec.attemptCount || 1) + 1),
  };
  await saveJobRecord(retried);

  activeQueue.push(jobId);
  setImmediate(() => {
    void pumpQueue();
  });

  return refreshArtifactSignedUrls(retried);
}

export async function cancelUserJob(uid: string, jobId: string): Promise<BackendJobSnapshot> {
  const rec = await readJobRecord(jobId);
  if (!rec || rec.userId !== uid) {
    throw new Error('Job not found.');
  }
  if (rec.status === 'Completed' || rec.status === 'completed') {
    throw new Error('Cannot cancel an already completed job.');
  }

  const cancelled: StoredJobRecord = {
    ...rec,
    status: 'Cancelled',
    stageMessage: 'Job cancelled by user.',
    errorMessage: 'Cancelled by user.',
  };
  await saveJobRecord(cancelled);
  return refreshArtifactSignedUrls(cancelled);
}

export async function getUserProjectTranscript(
  uid: string,
  projectId: string
): Promise<VideoTranscript | null> {
  try {
    const filePath = getTranscriptFilePath(uid, projectId);
    if (!fs.existsSync(filePath)) return null;
    const raw = await fsp.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as VideoTranscript;
  } catch {
    return null;
  }
}

export async function rerenderSingleClip(params: {
  uid: string;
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
}> {
  const workDir = path.resolve(WORK_ROOT, `rerender_${params.clipId}_${Date.now()}`);
  try {
    await fsp.mkdir(workDir, { recursive: true });
    const ext = path.extname(params.originalFileName || '.mp4') || '.mp4';
    const localVideoPath = path.join(workDir, `source${ext}`);

    await downloadSourceVideoToDisk({
      uid: params.uid,
      projectId: params.projectId,
      storageProvider: params.storageProvider,
      storagePath: params.storagePath,
      originalVideoUrl: params.originalVideoUrl,
      destPath: localVideoPath,
    });

    const metadata = await probeVideoMetadata(localVideoPath);
    const savedTranscript = await getUserProjectTranscript(params.uid, params.projectId);

    const rendered = await renderShortClip({
      inputPath: localVideoPath,
      workDir,
      clipId: params.clipId,
      startSeconds: Math.max(0, Math.min(params.startTime, metadata.durationSeconds)),
      endSeconds: Math.max(1, Math.min(params.endTime, metadata.durationSeconds)),
      metadata,
      aspectRatio: params.aspectRatio,
      cropXOffset: Math.max(0, Math.min(1, params.cropXOffset)),
      captionsEnabled: params.captionsEnabled,
      captionStyle: normalizeCaptionStyle(params.captionStyle),
      captionConfig: params.captionConfig,
      customCues: params.customCues,
      transcriptSegments: savedTranscript?.segments || [],
    });

    const [videoRes, thumbRes, srtRes, vttRes] = await Promise.all([
      persistArtifact({
        uid: params.uid,
        projectId: params.projectId,
        category: 'clips',
        fileName: `${params.clipId}.mp4`,
        localSourcePath: rendered.videoPath,
        contentType: 'video/mp4',
      }),
      persistArtifact({
        uid: params.uid,
        projectId: params.projectId,
        category: 'thumbnails',
        fileName: `${params.clipId}.jpg`,
        localSourcePath: rendered.thumbnailPath,
        contentType: 'image/jpeg',
      }),
      persistArtifact({
        uid: params.uid,
        projectId: params.projectId,
        category: 'subtitles',
        fileName: `${params.clipId}.srt`,
        localSourcePath: rendered.srtPath,
        contentType: 'application/x-subrip',
      }),
      persistArtifact({
        uid: params.uid,
        projectId: params.projectId,
        category: 'subtitles',
        fileName: `${params.clipId}.vtt`,
        localSourcePath: rendered.vttPath,
        contentType: 'text/vtt',
      }),
    ]);

    return {
      videoUrl: videoRes.url,
      thumbnailUrl: thumbRes.url,
      subtitleSrtUrl: srtRes.url,
      subtitleVttUrl: vttRes.url,
      width: rendered.width,
      height: rendered.height,
      fps: rendered.fps,
    };
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ==================================================
// PHASE 3: ASYNC EXPORT WORKER QUEUE
// ==================================================

async function updateExportStage(
  exportId: string,
  status: ExportJobSnapshot['status'],
  progress: number,
  stageMessage: string,
  extra?: Partial<StoredExportRecord>
): Promise<StoredExportRecord | null> {
  const current = await readExportRecord(exportId);
  if (!current) return null;
  const updated: StoredExportRecord = {
    ...current,
    ...extra,
    status,
    progress: Math.max(0, Math.min(100, Math.round(progress))),
    stageMessage: stageMessage.slice(0, 500),
  };
  await saveExportRecord(updated);
  return updated;
}

async function processSingleExportJob(exportId: string): Promise<void> {
  const record = await readExportRecord(exportId);
  if (!record) return;

  const { input } = record;
  const workDir = path.resolve(WORK_ROOT, `export_${exportId}`);

  try {
    await fsp.mkdir(workDir, { recursive: true });
    await updateExportStage(
      exportId,
      'Preparing',
      15,
      `Preparing source footage for ${input.preset} (${record.width}x${record.height})...`
    );

    const ext = path.extname(input.originalFileName || '.mp4') || '.mp4';
    const localVideoPath = path.join(workDir, `source${ext}`);

    await downloadSourceVideoToDisk({
      uid: input.userId,
      projectId: input.projectId,
      storageProvider: input.storageProvider,
      storagePath: input.storagePath,
      originalVideoUrl: input.originalVideoUrl,
      destPath: localVideoPath,
    });

    const metadata = await probeVideoMetadata(localVideoPath);
    const resolvedSpec = resolveExportSpec({
      preset: input.preset,
      quality: input.quality,
      sourceWidth: metadata.width,
      sourceHeight: metadata.height,
      customCrf: input.customCrf,
      customFps: input.customFps,
    });

    await updateExportStage(
      exportId,
      'Rendering',
      48,
      `Rendering ${input.preset} (${resolvedSpec.width}x${resolvedSpec.height}, ${resolvedSpec.fps} FPS, CRF ${resolvedSpec.crf})...`,
      {
        aspectRatio: resolvedSpec.aspectRatio,
        width: resolvedSpec.width,
        height: resolvedSpec.height,
        fps: resolvedSpec.fps,
        crf: resolvedSpec.crf,
      }
    );

    const savedTranscript = await getUserProjectTranscript(input.userId, input.projectId);
    const rendered = await renderShortClip({
      inputPath: localVideoPath,
      workDir,
      clipId: input.clipId,
      outputBaseName: exportId,
      startSeconds: Math.max(0, Math.min(input.startTime, metadata.durationSeconds)),
      endSeconds: Math.max(1, Math.min(input.endTime, metadata.durationSeconds)),
      metadata,
      aspectRatio: resolvedSpec.aspectRatio,
      cropXOffset: Math.max(0, Math.min(1, input.cropXOffset)),
      captionsEnabled: input.captionsEnabled,
      captionStyle: normalizeCaptionStyle(input.captionStyle),
      captionConfig: input.captionConfig,
      customCues: input.customCues,
      transcriptSegments: savedTranscript?.segments || [],
      targetWidth: resolvedSpec.width,
      targetHeight: resolvedSpec.height,
      targetFps: resolvedSpec.fps,
      crf: resolvedSpec.crf,
    });

    await updateExportStage(
      exportId,
      'Uploading Results',
      85,
      'Persisting rendered export MP4 and subtitle tracks...'
    );

    const [videoRes, srtRes, vttRes] = await Promise.all([
      persistArtifact({
        uid: input.userId,
        projectId: input.projectId,
        category: 'exports',
        fileName: `${exportId}.mp4`,
        localSourcePath: rendered.videoPath,
        contentType: 'video/mp4',
      }),
      persistArtifact({
        uid: input.userId,
        projectId: input.projectId,
        category: 'subtitles',
        fileName: `${exportId}.srt`,
        localSourcePath: rendered.srtPath,
        contentType: 'application/x-subrip',
      }),
      persistArtifact({
        uid: input.userId,
        projectId: input.projectId,
        category: 'subtitles',
        fileName: `${exportId}.vtt`,
        localSourcePath: rendered.vttPath,
        contentType: 'text/vtt',
      }),
    ]);

    await updateExportStage(
      exportId,
      'Completed',
      100,
      `Export ready (${resolvedSpec.width}x${resolvedSpec.height} MP4).`,
      {
        videoUrl: videoRes.url,
        subtitleSrtUrl: srtRes.url,
        subtitleVttUrl: vttRes.url,
      }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'FFmpeg export rendering failed.';
    const current = await readExportRecord(exportId);
    await updateExportStage(exportId, 'Failed', current?.progress || 0, 'Export failed.', {
      errorMessage: message.slice(0, 1000),
    });
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function pumpExportQueue(): Promise<void> {
  if (exportWorkerRunning) return;
  exportWorkerRunning = true;
  try {
    while (activeExportQueue.length > 0) {
      const nextId = activeExportQueue.shift();
      if (nextId) {
        await processSingleExportJob(nextId);
      }
    }
  } finally {
    exportWorkerRunning = false;
  }
}

export async function enqueueExportJob(payload: ExportJobInputPayload): Promise<ExportJobSnapshot> {
  await ensureDirs();
  const exportId =
    payload.exportId && isValidEntityId(payload.exportId)
      ? payload.exportId
      : generateSafeId('exp');
  const spec = resolveExportSpec({
    preset: payload.preset,
    quality: payload.quality,
    sourceWidth: payload.sourceWidth,
    sourceHeight: payload.sourceHeight,
    customCrf: payload.customCrf,
    customFps: payload.customFps,
  });
  const nowIso = new Date().toISOString();

  const record: StoredExportRecord = {
    exportId,
    projectId: payload.projectId,
    clipId: payload.clipId,
    userId: payload.userId,
    clipTitle: payload.clipTitle.slice(0, 160),
    preset: payload.preset,
    quality: payload.quality,
    captionsEnabled: payload.captionsEnabled,
    captionStyle: normalizeCaptionStyle(payload.captionStyle),
    aspectRatio: spec.aspectRatio,
    width: spec.width,
    height: spec.height,
    fps: spec.fps,
    crf: spec.crf,
    status: 'Queued',
    progress: 5,
    stageMessage: `Queued ${payload.preset} export (${spec.width}x${spec.height})...`,
    errorMessage: '',
    videoUrl: '',
    subtitleSrtUrl: '',
    subtitleVttUrl: '',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    input: payload,
  };

  await saveExportRecord(record);
  activeExportQueue.push(exportId);
  setImmediate(() => {
    void pumpExportQueue();
  });

  return refreshExportSignedUrls(record);
}

export async function listUserExports(uid: string): Promise<ExportJobSnapshot[]> {
  if (!isValidEntityId(uid)) return [];
  await ensureDirs();
  const files = await fsp.readdir(EXPORTS_DIR);
  const results: ExportJobSnapshot[] = [];

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const raw = await fsp.readFile(path.join(EXPORTS_DIR, file), 'utf-8');
      const rec = JSON.parse(raw) as StoredExportRecord;
      if (rec.userId === uid) {
        results.push(refreshExportSignedUrls(rec));
      }
    } catch {
      // Skip malformed export file
    }
  }

  results.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
  return results;
}

export async function retryExportJob(uid: string, exportId: string): Promise<ExportJobSnapshot> {
  const rec = await readExportRecord(exportId);
  if (!rec || rec.userId !== uid) {
    throw new Error('Export job not found.');
  }
  if (rec.status === 'Queued' || rec.status === 'Preparing' || rec.status === 'Rendering' || rec.status === 'Uploading Results') {
    return refreshExportSignedUrls(rec);
  }
  const retried: StoredExportRecord = {
    ...rec,
    status: 'Queued',
    progress: 5,
    errorMessage: '',
    stageMessage: 'Re-queued export job for retry...',
  };
  await saveExportRecord(retried);
  activeExportQueue.push(exportId);
  setImmediate(() => {
    void pumpExportQueue();
  });
  return refreshExportSignedUrls(retried);
}

export async function deleteProjectBackendData(uid: string, projectId: string): Promise<void> {
  if (!isValidEntityId(uid) || !isValidEntityId(projectId)) return;
  await ensureDirs();

  // Remove transcript file
  try {
    await fsp.rm(getTranscriptFilePath(uid, projectId), { force: true });
  } catch {
    // Ignore
  }

  // Remove jobs for project
  const jobFiles = await fsp.readdir(JOBS_DIR);
  for (const file of jobFiles) {
    if (!file.endsWith('.json') || file === 'admin-ai-config.json') continue;
    try {
      const fullPath = path.join(JOBS_DIR, file);
      const rec = JSON.parse(await fsp.readFile(fullPath, 'utf-8')) as StoredJobRecord;
      if (rec.userId === uid && rec.projectId === projectId) {
        await fsp.rm(fullPath, { force: true });
      }
    } catch {
      // Ignore
    }
  }

  // Remove exports for project
  const exportFiles = await fsp.readdir(EXPORTS_DIR);
  for (const file of exportFiles) {
    if (!file.endsWith('.json')) continue;
    try {
      const fullPath = path.join(EXPORTS_DIR, file);
      const rec = JSON.parse(await fsp.readFile(fullPath, 'utf-8')) as StoredExportRecord;
      if (rec.userId === uid && rec.projectId === projectId) {
        await fsp.rm(fullPath, { force: true });
      }
    } catch {
      // Ignore
    }
  }

  await deleteProjectStoredArtifacts(uid, projectId);
}

export async function deleteAllUserBackendData(uid: string): Promise<void> {
  if (!isValidEntityId(uid)) return;
  await ensureDirs();

  const transcriptFiles = await fsp.readdir(TRANSCRIPTS_DIR);
  for (const file of transcriptFiles) {
    if (file.startsWith(`${uid}_`)) {
      await fsp.rm(path.join(TRANSCRIPTS_DIR, file), { force: true }).catch(() => {});
    }
  }

  const jobFiles = await fsp.readdir(JOBS_DIR);
  for (const file of jobFiles) {
    if (!file.endsWith('.json') || file === 'admin-ai-config.json') continue;
    try {
      const fullPath = path.join(JOBS_DIR, file);
      const rec = JSON.parse(await fsp.readFile(fullPath, 'utf-8')) as StoredJobRecord;
      if (rec.userId === uid) {
        await fsp.rm(fullPath, { force: true });
      }
    } catch {
      // Ignore
    }
  }

  const exportFiles = await fsp.readdir(EXPORTS_DIR);
  for (const file of exportFiles) {
    if (!file.endsWith('.json')) continue;
    try {
      const fullPath = path.join(EXPORTS_DIR, file);
      const rec = JSON.parse(await fsp.readFile(fullPath, 'utf-8')) as StoredExportRecord;
      if (rec.userId === uid) {
        await fsp.rm(fullPath, { force: true });
      }
    } catch {
      // Ignore
    }
  }

  await deleteAllUserStoredArtifacts(uid);
}
