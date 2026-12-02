import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { VideoProbeMetadata } from '../../src/types/models.ts';

const execFileAsync = promisify(execFile);

export interface AudioChunkInfo {
  index: number;
  offsetSeconds: number;
  durationSeconds: number;
  filePath: string;
}

export interface PreviewFrameInfo {
  index: number;
  timestampSeconds: number;
  filePath: string;
}

export async function runFfprobeJson(args: string[]): Promise<Record<string, unknown>> {
  const { stdout } = await execFileAsync('ffprobe', args, {
    maxBuffer: 10 * 1024 * 1024,
  });
  return JSON.parse(stdout) as Record<string, unknown>;
}

export async function runFfmpeg(args: string[]): Promise<void> {
  await execFileAsync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    maxBuffer: 10 * 1024 * 1024,
  });
}

function parseFrameRate(raw?: string): number {
  if (!raw || raw === '0/0') return 30;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(2));
    }
  }
  const single = Number(raw);
  return Number.isFinite(single) && single > 0 ? Number(single.toFixed(2)) : 30;
}

export async function probeVideoMetadata(inputPath: string): Promise<VideoProbeMetadata> {
  const data = await runFfprobeJson([
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    inputPath,
  ]);

  const streams = Array.isArray(data.streams) ? (data.streams as Array<Record<string, unknown>>) : [];
  const format = (data.format as Record<string, unknown> | undefined) || {};

  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream) {
    throw new Error('Uploaded file does not contain a valid video stream.');
  }

  const formatDuration = Number(format.duration ?? videoStream.duration ?? 0);
  const durationSeconds = Number.isFinite(formatDuration) && formatDuration > 0
    ? Number(formatDuration.toFixed(2))
    : 0;

  const width = Number(videoStream.width ?? 0);
  const height = Number(videoStream.height ?? 0);
  const fps = parseFrameRate(
    (videoStream.avg_frame_rate as string | undefined) ||
      (videoStream.r_frame_rate as string | undefined)
  );
  const bitrateBps = Number(format.bit_rate ?? videoStream.bit_rate ?? 0) || 0;

  return {
    durationSeconds,
    width,
    height,
    fps,
    hasAudio: Boolean(audioStream),
    videoCodec: String(videoStream.codec_name ?? 'unknown'),
    audioCodec: audioStream ? String(audioStream.codec_name ?? 'unknown') : 'none',
    bitrateBps,
  };
}

export async function extractAudioAndChunks(params: {
  inputPath: string;
  outputDir: string;
  durationSeconds: number;
  hasAudio: boolean;
  chunkDurationSeconds?: number;
}): Promise<{ fullAudioPath: string | null; chunks: AudioChunkInfo[] }> {
  const {
    inputPath,
    outputDir,
    durationSeconds,
    hasAudio,
    chunkDurationSeconds = 300,
  } = params;

  if (!hasAudio || durationSeconds <= 0) {
    return { fullAudioPath: null, chunks: [] };
  }

  await fs.mkdir(outputDir, { recursive: true });
  const fullAudioPath = path.join(outputDir, 'audio_full.mp3');

  // Lightweight 16kHz mono MP3 avoids memory pressure on multi-hour videos
  await runFfmpeg([
    '-i',
    inputPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    '64k',
    fullAudioPath,
  ]);

  if (durationSeconds <= chunkDurationSeconds) {
    return {
      fullAudioPath,
      chunks: [
        {
          index: 0,
          offsetSeconds: 0,
          durationSeconds,
          filePath: fullAudioPath,
        },
      ],
    };
  }

  const chunks: AudioChunkInfo[] = [];
  let offset = 0;
  let index = 0;

  while (offset < durationSeconds) {
    const segDur = Math.min(chunkDurationSeconds, durationSeconds - offset);
    if (segDur < 0.5) break;
    const chunkPath = path.join(outputDir, `chunk_${String(index).padStart(3, '0')}.mp3`);
    await runFfmpeg([
      '-ss',
      String(offset),
      '-i',
      fullAudioPath,
      '-t',
      String(segDur),
      '-c',
      'copy',
      chunkPath,
    ]);
    chunks.push({
      index,
      offsetSeconds: offset,
      durationSeconds: Number(segDur.toFixed(2)),
      filePath: chunkPath,
    });
    offset += chunkDurationSeconds;
    index++;
  }

  return { fullAudioPath, chunks };
}

export async function extractPreviewFrames(params: {
  inputPath: string;
  outputDir: string;
  durationSeconds: number;
  maxFrames?: number;
}): Promise<PreviewFrameInfo[]> {
  const { inputPath, outputDir, durationSeconds, maxFrames = 14 } = params;
  if (durationSeconds <= 0) return [];

  await fs.mkdir(outputDir, { recursive: true });
  const frameCount = Math.max(1, Math.min(maxFrames, Math.floor(durationSeconds)));
  const frames: PreviewFrameInfo[] = [];

  for (let i = 0; i < frameCount; i++) {
    const ratio = frameCount === 1 ? 0.5 : (i + 0.5) / frameCount;
    const ts = Number(Math.max(0.1, Math.min(durationSeconds - 0.1, durationSeconds * ratio)).toFixed(2));
    const framePath = path.join(outputDir, `preview_${String(i).padStart(3, '0')}.jpg`);
    try {
      await runFfmpeg([
        '-ss',
        String(ts),
        '-i',
        inputPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=480:-2',
        '-q:v',
        '5',
        framePath,
      ]);
      frames.push({ index: i, timestampSeconds: ts, filePath: framePath });
    } catch {
      // Skip individual frame extraction failure if near EOF
    }
  }

  return frames;
}

export async function extractVideoThumbnail(params: {
  inputPath: string;
  outputPath: string;
  timestampSeconds: number;
}): Promise<string> {
  const { inputPath, outputPath, timestampSeconds } = params;
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await runFfmpeg([
    '-ss',
    String(Math.max(0, timestampSeconds)),
    '-i',
    inputPath,
    '-frames:v',
    '1',
    '-vf',
    'scale=720:-2',
    '-q:v',
    '3',
    outputPath,
  ]);
  return outputPath;
}
