import type {
  AspectRatio,
  Phase2PipelinePlan,
  ProjectConfigInput,
} from '../../src/types/models.ts';
import {
  getTargetResolutionForAspectRatio,
  normalizeCaptionStyle,
} from '../../src/utils/validation.ts';
import { isGeminiConfigured, resolveGeminiModel } from './geminiClient.ts';

export interface FfmpegRenderSpec {
  inputPath: string;
  outputPath: string;
  startTimeSeconds: number;
  durationSeconds: number;
  targetResolution: { width: number; height: number };
  videoFilter: string;
  subtitleBurnIn: boolean;
  subtitleLanguage: string;
}

export function buildFfmpegVideoFilter(aspectRatio: AspectRatio): string {
  const { width, height } = getTargetResolutionForAspectRatio(aspectRatio);
  return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`;
}

export function buildPhase2PipelinePlan(
  projectId: string,
  config: ProjectConfigInput
): Phase2PipelinePlan {
  const targetResolution = getTargetResolutionForAspectRatio(config.aspectRatio);
  const ffmpegFilterChain = buildFfmpegVideoFilter(config.aspectRatio);
  const captionStyle = normalizeCaptionStyle(config.captionStyle);
  let geminiModel = 'gemini-4-hydrogen';
  try {
    geminiModel = resolveGeminiModel(config.geminiModel);
  } catch {
    geminiModel = 'gemini-4-hydrogen';
  }

  const stages = [
    '1. FFprobe stream inspection, audio chunking & preview frame sampling',
    `2. Multi-language speech transcription (${config.captionLanguage})`,
    `3. Gemini multimodal moment detection & editorial scoring (${geminiModel})`,
    `4. Smart framing & FFmpeg cutting (${config.clipDuration}s target, ${config.aspectRatio})`,
    config.captionsEnabled
      ? `5. ${captionStyle} ${config.captionLanguage} subtitle sync, SRT/VTT & burn-in`
      : '5. Clean H.264/AAC MP4 export without burned-in captions',
    '6. Cloud artifact persistence & Firestore result synchronization',
  ];

  return {
    projectId,
    targetPlatform: config.targetPlatform,
    aspectRatio: config.aspectRatio,
    clipDurationSeconds: config.clipDuration,
    captionsEnabled: config.captionsEnabled,
    captionLanguage: config.captionLanguage,
    captionStyle,
    geminiModel,
    requestedClips: config.numberOfClips,
    ffmpegFilterChain,
    targetResolution,
    aiPipelineStages: stages,
    phase2Ready: isGeminiConfigured(),
  };
}

export function buildFfmpegCommandArgs(spec: FfmpegRenderSpec): string[] {
  return [
    '-ss',
    String(spec.startTimeSeconds),
    '-i',
    spec.inputPath,
    '-t',
    String(spec.durationSeconds),
    '-vf',
    spec.videoFilter,
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '20',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    spec.outputPath,
  ];
}
