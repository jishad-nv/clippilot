import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AspectRatio,
  CaptionStyle,
  CaptionStyleConfig,
  SubtitleCue,
  TranscriptSegment,
  VideoProbeMetadata,
} from '../../src/types/models.ts';
import { getTargetResolutionForAspectRatio, normalizeCaptionStyle } from '../../src/utils/validation.ts';
import {
  buildEffectiveClipCues,
  generateAssContent,
  generateSrtContent,
  generateVttContent,
} from './captionService.ts';
import { buildSmartCropFilter } from './subjectTrackingService.ts';
import { extractVideoThumbnail, runFfmpeg } from './videoPreprocessor.ts';

export interface RenderClipRequest {
  inputPath: string;
  workDir: string;
  clipId: string;
  outputBaseName?: string;
  startSeconds: number;
  endSeconds: number;
  metadata: VideoProbeMetadata;
  aspectRatio: AspectRatio;
  cropXOffset: number;
  captionsEnabled: boolean;
  captionStyle: CaptionStyle;
  captionConfig?: Partial<CaptionStyleConfig>;
  customCues?: SubtitleCue[];
  transcriptSegments: TranscriptSegment[];
  targetWidth?: number;
  targetHeight?: number;
  targetFps?: number;
  crf?: number;
}

export interface RenderedClipArtifacts {
  videoPath: string;
  thumbnailPath: string;
  srtPath: string;
  vttPath: string;
  assPath: string | null;
  width: number;
  height: number;
  fps: number;
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

export async function renderShortClip(params: RenderClipRequest): Promise<RenderedClipArtifacts> {
  const {
    inputPath,
    workDir,
    clipId,
    outputBaseName,
    startSeconds,
    endSeconds,
    metadata,
    aspectRatio,
    cropXOffset,
    captionsEnabled,
    captionConfig,
    customCues,
    transcriptSegments,
  } = params;

  const captionStyle = normalizeCaptionStyle(params.captionStyle);
  const clipDuration = Math.max(1, Number((endSeconds - startSeconds).toFixed(2)));
  const defaultDims = getTargetResolutionForAspectRatio(aspectRatio);
  const width = params.targetWidth && params.targetWidth >= 120 ? Math.round(params.targetWidth) : defaultDims.width;
  const height = params.targetHeight && params.targetHeight >= 120 ? Math.round(params.targetHeight) : defaultDims.height;
  const targetFps = params.targetFps && params.targetFps >= 12 && params.targetFps <= 120 ? Math.round(params.targetFps) : 30;
  const crf = params.crf && params.crf >= 10 && params.crf <= 40 ? Math.round(params.crf) : 20;

  const fileStem = (outputBaseName || clipId).replace(/[^a-zA-Z0-9_\-]/g, '_');

  await fs.mkdir(workDir, { recursive: true });
  const videoPath = path.join(workDir, `${fileStem}.mp4`);
  const thumbnailPath = path.join(workDir, `${fileStem}.jpg`);
  const srtPath = path.join(workDir, `${fileStem}.srt`);
  const vttPath = path.join(workDir, `${fileStem}.vtt`);

  // Build synchronized subtitle cues (using edited custom cues if present)
  const cues = buildEffectiveClipCues({
    segments: transcriptSegments,
    clipStartSeconds: startSeconds,
    clipEndSeconds: endSeconds,
    customCues,
  });
  await fs.writeFile(srtPath, generateSrtContent(cues), 'utf-8');
  await fs.writeFile(vttPath, generateVttContent(cues), 'utf-8');

  let assPath: string | null = null;
  let videoFilter =
    width === defaultDims.width && height === defaultDims.height
      ? buildSmartCropFilter({
          sourceWidth: metadata.width,
          sourceHeight: metadata.height,
          aspectRatio,
          cropXOffset,
        })
      : `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`;

  if (captionsEnabled && cues.length > 0) {
    assPath = path.join(workDir, `${fileStem}.ass`);
    const assContent = generateAssContent({
      cues,
      style: captionStyle,
      width,
      height,
      captionConfig,
    });
    await fs.writeFile(assPath, assContent, 'utf-8');
    videoFilter = `${videoFilter},ass='${escapeFfmpegFilterPath(assPath)}'`;
  }

  const ffmpegArgs: string[] = [
    '-ss',
    String(Math.max(0, startSeconds)),
    '-i',
    inputPath,
  ];

  if (!metadata.hasAudio) {
    ffmpegArgs.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }

  ffmpegArgs.push('-t', String(clipDuration), '-vf', videoFilter);

  if (metadata.hasAudio) {
    ffmpegArgs.push('-af', 'loudnorm=I=-16:TP=-1.5:LRA=11');
  } else {
    ffmpegArgs.push('-shortest');
  }

  ffmpegArgs.push(
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    String(crf),
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(targetFps),
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    videoPath
  );

  await runFfmpeg(ffmpegArgs);

  // Extract clip thumbnail from rendered clip at 25% duration
  await extractVideoThumbnail({
    inputPath: videoPath,
    outputPath: thumbnailPath,
    timestampSeconds: Number((clipDuration * 0.25).toFixed(2)),
  });

  return {
    videoPath,
    thumbnailPath,
    srtPath,
    vttPath,
    assPath,
    width,
    height,
    fps: targetFps,
  };
}
