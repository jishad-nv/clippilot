import fs from 'node:fs/promises';
import { Type } from '@google/genai';
import type {
  CaptionLanguage,
  TranscriptSegment,
  VideoTranscript,
} from '../../src/types/models.ts';
import {
  getGeminiClient,
  resolveGeminiModel,
  resolveTranscribeModel,
  withGeminiRetry,
} from './geminiClient.ts';
import type { AudioChunkInfo } from './videoPreprocessor.ts';

export interface ChunkTranscriptionResult {
  offsetSeconds: number;
  chunkDurationSeconds: number;
  language: string;
  segments: TranscriptSegment[];
}

export interface TranscriptionProvider {
  readonly name: string;
  transcribeChunk(params: {
    audioPath: string;
    offsetSeconds: number;
    chunkDurationSeconds: number;
    languageHint: CaptionLanguage;
    analysisModel: string;
  }): Promise<ChunkTranscriptionResult>;
}

export function mergeTranscriptChunks(
  chunks: ChunkTranscriptionResult[],
  totalDurationSeconds: number
): VideoTranscript {
  const mergedSegments: TranscriptSegment[] = [];
  let detectedLanguage = 'English';

  const sortedChunks = [...chunks].sort((a, b) => a.offsetSeconds - b.offsetSeconds);

  for (const chunk of sortedChunks) {
    if (chunk.language && chunk.language.trim()) {
      detectedLanguage = chunk.language.trim();
    }
    for (const seg of chunk.segments) {
      const text = (seg.text || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (!Number.isFinite(seg.start) || !Number.isFinite(seg.end)) continue;

      const localStart = Math.max(0, Math.min(seg.start, chunk.chunkDurationSeconds));
      const localEnd = Math.max(localStart, Math.min(seg.end, chunk.chunkDurationSeconds));
      const absStart = Number(
        Math.max(0, Math.min(chunk.offsetSeconds + localStart, totalDurationSeconds)).toFixed(2)
      );
      const absEnd = Number(
        Math.max(absStart, Math.min(chunk.offsetSeconds + localEnd, totalDurationSeconds)).toFixed(2)
      );

      if (absEnd <= absStart) continue;

      mergedSegments.push({
        start: absStart,
        end: absEnd,
        text,
        speaker: seg.speaker ? seg.speaker.trim().slice(0, 60) : undefined,
      });
    }
  }

  mergedSegments.sort((a, b) => a.start - b.start);

  return {
    language: detectedLanguage,
    segments: mergedSegments,
    durationSeconds: totalDurationSeconds,
    provider: 'gemini',
  };
}

function parseTimestampedSegmentsJson(rawText: string): {
  language: string;
  segments: TranscriptSegment[];
} {
  const trimmed = rawText.trim();
  const parsed = JSON.parse(trimmed) as {
    language?: string;
    segments?: Array<{ start?: number; end?: number; text?: string; speaker?: string }>;
  };
  const segments: TranscriptSegment[] = [];
  if (Array.isArray(parsed.segments)) {
    for (const item of parsed.segments) {
      if (
        typeof item.start === 'number' &&
        typeof item.end === 'number' &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0
      ) {
        segments.push({
          start: item.start,
          end: item.end,
          text: item.text.trim(),
          speaker: typeof item.speaker === 'string' && item.speaker.trim() ? item.speaker.trim() : undefined,
        });
      }
    }
  }
  return {
    language: typeof parsed.language === 'string' && parsed.language.trim() ? parsed.language.trim() : 'English',
    segments,
  };
}

export class GeminiTranscriptionProvider implements TranscriptionProvider {
  public readonly name = 'gemini-multimodal-transcribe';

  public async transcribeChunk(params: {
    audioPath: string;
    offsetSeconds: number;
    chunkDurationSeconds: number;
    languageHint: CaptionLanguage;
    analysisModel: string;
  }): Promise<ChunkTranscriptionResult> {
    const ai = getGeminiClient();
    const transcribeModel = resolveTranscribeModel();
    const structuredModel = resolveGeminiModel(params.analysisModel);

    const audioBytes = await fs.readFile(params.audioPath);
    const audioBase64 = audioBytes.toString('base64');

    const audioPart = {
      inlineData: {
        mimeType: 'audio/mp3',
        data: audioBase64,
      },
    };

    const languageInstruction =
      params.languageHint === 'Other'
        ? 'Detect the spoken language automatically.'
        : `The expected primary spoken language is ${params.languageHint} (preserve native script if Malayalam or Hindi, or transliterate only if spoken in English).`;

    // Step 1: High-accuracy speech recognition via gemini-3.5-transcribe
    let rawTranscriptText = '';
    try {
      const sttResponse = await withGeminiRetry(
        () =>
          ai.models.generateContent({
            model: transcribeModel,
            contents: {
              parts: [
                audioPart,
                {
                  text: `Transcribe all spoken words accurately verbatim. ${languageInstruction} Do not invent any words that are not spoken.`,
                },
              ],
            },
          }),
        transcribeModel
      );
      rawTranscriptText = (sttResponse.text || '').trim();
    } catch {
      // If dedicated transcribe model is unavailable in a region/account, fallback cleanly to the configured multimodal Gemini model below
      rawTranscriptText = '';
    }

    // Step 2: Produce grounded, sentence-level timestamped JSON with speaker labels
    const alignPrompt = rawTranscriptText
      ? `Listen carefully to the audio clip (duration ${params.chunkDurationSeconds.toFixed(1)}s) and align the exact spoken sentences with timestamps relative to the start of THIS audio clip (0.0 to ${params.chunkDurationSeconds.toFixed(1)} seconds). Identify speaker changes when distinguishable (Speaker 1, Speaker 2, etc.). Reference speech transcript:\n"""\n${rawTranscriptText}\n"""\nDo NOT invent words or exceed ${params.chunkDurationSeconds.toFixed(1)}s.`
      : `Listen carefully to the audio clip (duration ${params.chunkDurationSeconds.toFixed(1)}s). ${languageInstruction} Transcribe every spoken sentence with accurate start and end timestamps in seconds relative to the start of THIS audio clip (0.0 to ${params.chunkDurationSeconds.toFixed(1)}), and label speaker changes when distinguishable (Speaker 1, Speaker 2, etc.). Do NOT invent words or timestamps.`;

    const structuredResponse = await withGeminiRetry(
      () =>
        ai.models.generateContent({
          model: structuredModel,
          contents: {
            parts: [audioPart, { text: alignPrompt }],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                language: {
                  type: Type.STRING,
                  description: 'Detected spoken language name (e.g. English, Malayalam, Hindi).',
                },
                segments: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      start: {
                        type: Type.NUMBER,
                        description: 'Segment start time in seconds relative to chunk start.',
                      },
                      end: {
                        type: Type.NUMBER,
                        description: 'Segment end time in seconds relative to chunk start.',
                      },
                      text: {
                        type: Type.STRING,
                        description: 'Spoken sentence text.',
                      },
                      speaker: {
                        type: Type.STRING,
                        description: 'Speaker label such as Speaker 1 or Speaker 2.',
                      },
                    },
                    required: ['start', 'end', 'text'],
                  },
                },
              },
              required: ['language', 'segments'],
            },
          },
        }),
      structuredModel
    );

    const parsed = parseTimestampedSegmentsJson(structuredResponse.text || '{"language":"English","segments":[]}');
    return {
      offsetSeconds: params.offsetSeconds,
      chunkDurationSeconds: params.chunkDurationSeconds,
      language: parsed.language,
      segments: parsed.segments,
    };
  }
}

export async function transcribeVideoAudioChunks(params: {
  chunks: AudioChunkInfo[];
  totalDurationSeconds: number;
  languageHint: CaptionLanguage;
  analysisModel: string;
  provider?: TranscriptionProvider;
  onChunkProgress?: (completedChunks: number, totalChunks: number) => Promise<void> | void;
}): Promise<VideoTranscript> {
  const {
    chunks,
    totalDurationSeconds,
    languageHint,
    analysisModel,
    provider = new GeminiTranscriptionProvider(),
    onChunkProgress,
  } = params;

  if (chunks.length === 0) {
    return {
      language: languageHint,
      segments: [],
      durationSeconds: totalDurationSeconds,
      provider: provider.name,
    };
  }

  const results: ChunkTranscriptionResult[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const result = await provider.transcribeChunk({
      audioPath: chunk.filePath,
      offsetSeconds: chunk.offsetSeconds,
      chunkDurationSeconds: chunk.durationSeconds,
      languageHint,
      analysisModel,
    });
    results.push(result);
    if (onChunkProgress) {
      await onChunkProgress(i + 1, chunks.length);
    }
  }

  const merged = mergeTranscriptChunks(results, totalDurationSeconds);
  return {
    ...merged,
    provider: provider.name,
  };
}
