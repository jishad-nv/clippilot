import fs from 'node:fs/promises';
import path from 'node:path';
import { Type } from '@google/genai';
import type { AspectRatio, FramingMode } from '../../src/types/models.ts';
import { getTargetResolutionForAspectRatio } from '../../src/utils/validation.ts';
import { getGeminiClient, isGeminiConfigured, resolveGeminiModel, withGeminiRetry } from './geminiClient.ts';
import { runFfmpeg } from './videoPreprocessor.ts';

export interface SubjectTrackingResult {
  cropXOffset: number;
  framingMode: FramingMode;
  confidence: number;
  samplesAnalyzed: number;
}

export function buildSmartCropFilter(params: {
  sourceWidth: number;
  sourceHeight: number;
  aspectRatio: AspectRatio;
  cropXOffset: number;
}): string {
  const { width: targetW, height: targetH } = getTargetResolutionForAspectRatio(params.aspectRatio);
  const clampedOffset = Math.max(0, Math.min(1, Number.isFinite(params.cropXOffset) ? params.cropXOffset : 0.5));

  const srcW = params.sourceWidth > 0 ? params.sourceWidth : targetW;
  const srcH = params.sourceHeight > 0 ? params.sourceHeight : targetH;
  const srcRatio = srcW / srcH;
  const targetRatio = targetW / targetH;

  const ensureEven = (val: number) => Math.max(2, val - (val % 2));

  if (Math.abs(srcRatio - targetRatio) < 0.02) {
    return `scale=${targetW}:${targetH}:flags=lanczos,setsar=1`;
  }

  if (srcRatio > targetRatio) {
    // Landscape / wider source cropped horizontally around subject
    const cropW = ensureEven(Math.min(srcW, Math.round(srcH * targetRatio)));
    const cropH = ensureEven(srcH);
    const maxShiftX = Math.max(0, srcW - cropW);
    const cropX = Math.max(0, Math.min(maxShiftX, Math.round(maxShiftX * clampedOffset)));
    return `crop=${cropW}:${cropH}:${cropX}:0,scale=${targetW}:${targetH}:flags=lanczos,setsar=1`;
  }

  // Taller source cropped vertically (headroom-biased at 0.35)
  const cropW = ensureEven(srcW);
  const cropH = ensureEven(Math.min(srcH, Math.round(srcW / targetRatio)));
  const maxShiftY = Math.max(0, srcH - cropH);
  const cropY = Math.max(0, Math.min(maxShiftY, Math.round(maxShiftY * 0.35)));
  return `crop=${cropW}:${cropH}:0:${cropY},scale=${targetW}:${targetH}:flags=lanczos,setsar=1`;
}

export async function analyzeSubjectFramingForClip(params: {
  inputPath: string;
  tempDir: string;
  startSeconds: number;
  endSeconds: number;
  sourceWidth: number;
  sourceHeight: number;
  aspectRatio: AspectRatio;
  geminiModel?: string;
}): Promise<SubjectTrackingResult> {
  const {
    inputPath,
    tempDir,
    startSeconds,
    endSeconds,
    sourceWidth,
    sourceHeight,
    aspectRatio,
  } = params;

  const { width: targetW, height: targetH } = getTargetResolutionForAspectRatio(aspectRatio);
  const srcRatio = sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 16 / 9;
  const targetRatio = targetW / targetH;

  // Horizontal subject tracking only applies when source is wider than target output
  if (srcRatio <= targetRatio + 0.02 || !isGeminiConfigured()) {
    return {
      cropXOffset: 0.5,
      framingMode: 'center_fallback',
      confidence: 0,
      samplesAnalyzed: 0,
    };
  }

  const duration = Math.max(1, endSeconds - startSeconds);
  const sampleOffsets = [0.15, 0.4, 0.65, 0.85];
  const framePaths: string[] = [];

  await fs.mkdir(tempDir, { recursive: true });
  for (let i = 0; i < sampleOffsets.length; i++) {
    const ts = Number((startSeconds + duration * sampleOffsets[i]).toFixed(2));
    const framePath = path.join(tempDir, `track_${i}.jpg`);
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
      framePaths.push(framePath);
    } catch {
      // Skip frame if beyond stream end
    }
  }

  if (framePaths.length === 0) {
    return {
      cropXOffset: 0.5,
      framingMode: 'center_fallback',
      confidence: 0,
      samplesAnalyzed: 0,
    };
  }

  try {
    const modelName = resolveGeminiModel(params.geminiModel);
    const ai = getGeminiClient();

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    for (let i = 0; i < framePaths.length; i++) {
      const buf = await fs.readFile(framePaths[i]);
      parts.push({ text: `Clip frame sample ${i + 1}:` });
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: buf.toString('base64'),
        },
      });
    }

    parts.push({
      text: `Analyze these ${framePaths.length} consecutive frames from a horizontal video clip that will be cropped to ${aspectRatio}. Locate the primary speaking person, face, or focal subject. Return subjectDetected (true if a clear face/person/subject is visible), average normalized horizontal center xCenter (0.0 = far left edge, 0.5 = center, 1.0 = far right edge), and confidence (0.0 to 1.0). If multiple speakers are balanced on left and right without one dominant speaker, set confidence lower or return 0.5.`,
    });

    const response = await withGeminiRetry(
      () =>
        ai.models.generateContent({
          model: modelName,
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                subjectDetected: { type: Type.BOOLEAN },
                xCenter: { type: Type.NUMBER },
                confidence: { type: Type.NUMBER },
              },
              required: ['subjectDetected', 'xCenter', 'confidence'],
            },
          },
        }),
      modelName
    );

    const parsed = JSON.parse((response.text || '{}').trim()) as {
      subjectDetected?: boolean;
      xCenter?: number;
      confidence?: number;
    };

    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0)));
    const xCenter = Math.max(0, Math.min(1, Number(parsed.xCenter ?? 0.5)));

    if (parsed.subjectDetected && confidence >= 0.45 && Number.isFinite(xCenter)) {
      return {
        cropXOffset: Number(xCenter.toFixed(3)),
        framingMode: 'subject_tracked',
        confidence: Number(confidence.toFixed(2)),
        samplesAnalyzed: framePaths.length,
      };
    }

    return {
      cropXOffset: 0.5,
      framingMode: 'center_fallback',
      confidence,
      samplesAnalyzed: framePaths.length,
    };
  } catch {
    return {
      cropXOffset: 0.5,
      framingMode: 'center_fallback',
      confidence: 0,
      samplesAnalyzed: framePaths.length,
    };
  }
}
