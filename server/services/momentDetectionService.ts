import fs from 'node:fs/promises';
import { Type } from '@google/genai';
import type {
  AiCandidateClip,
  ProjectConfigInput,
  VideoProbeMetadata,
  VideoTranscript,
} from '../../src/types/models.ts';
import { resolveRequestedClipLimit } from './clipSelectionService.ts';
import { getGeminiClient, resolveGeminiModel, withGeminiRetry } from './geminiClient.ts';
import type { PreviewFrameInfo } from './videoPreprocessor.ts';

export async function detectEngagingMoments(params: {
  transcript: VideoTranscript;
  previewFrames: PreviewFrameInfo[];
  metadata: VideoProbeMetadata;
  config: ProjectConfigInput;
  geminiModel?: string;
}): Promise<AiCandidateClip[]> {
  const { transcript, previewFrames, metadata, config } = params;
  const modelName = resolveGeminiModel(params.geminiModel || config.geminiModel);
  const ai = getGeminiClient();

  const requestedCount = resolveRequestedClipLimit(config.numberOfClips);
  const candidatePoolSize = Math.min(20, Math.max(requestedCount + 3, 6));

  const transcriptLines = transcript.segments.length > 0
    ? transcript.segments
        .map(
          (s) =>
            `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s] ${s.speaker ? `${s.speaker}: ` : ''}${s.text}`
        )
        .join('\n')
    : 'No spoken speech transcript detected in audio stream. Analyze visual preview frames and timing context carefully.';

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];

  for (const frame of previewFrames.slice(0, 14)) {
    try {
      const imgBuffer = await fs.readFile(frame.filePath);
      parts.push({
        text: `Preview frame at ${frame.timestampSeconds.toFixed(1)}s:`,
      });
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: imgBuffer.toString('base64'),
        },
      });
    } catch {
      // Skip unreadable frame
    }
  }

  const prompt = `You are an expert short-form video editor for ClipPilot AI.
Analyze the video transcript and visual preview frames to identify the most compelling, standalone short-form clip moments.

VIDEO DETAILS:
- Video Category: ${config.videoType}
- Target Platform: ${config.targetPlatform}
- Total Video Duration: ${metadata.durationSeconds.toFixed(2)} seconds
- Resolution: ${metadata.width}x${metadata.height} @ ${metadata.fps} FPS
- Detected Language: ${transcript.language}
- Target Clip Duration: ~${config.clipDuration} seconds
- Requested Clips Target: ${config.numberOfClips === 'Let AI decide' ? 'Select the genuinely strong moments automatically' : `Up to ${requestedCount} high-quality clips`}

TRANSCRIPT WITH EXACT TIMESTAMPS:
${transcriptLines}

EDITORIAL SELECTION RULES (STRICT):
1. Identify moments such as strong hooks, surprising facts, humor, emotional resonance, strong opinions, clear explanations, insights, Q&A exchanges, or memorable storytelling.
2. Every clip MUST make sense as a standalone short video with a clear beginning, middle, and ending.
3. NEVER start or cut in the middle of a word or incomplete sentence. Ground startSeconds and endSeconds in the transcript timestamps and stay strictly within [0, ${metadata.durationSeconds.toFixed(2)}].
4. Avoid dead silence, filler chatter, repetitive segments, or low-value contextless snippets.
5. Aim near ${config.clipDuration} seconds per clip, allowing natural boundary flexibility so complete thoughts finish cleanly.
6. Return up to ${candidatePoolSize} candidate clips (or fewer if the video genuinely has fewer strong moments — never invent filler moments).
7. Score (0-100) reflects estimated editorial quality (opening hook strength, content value, emotional impact, story completeness, audio clarity, visual engagement, standalone context), NOT guaranteed social media reach.
8. For each clip, also provide grounded publishing assets:
   - suggestedTitles: 3 concise title options grounded in the clip content
   - description: 1-2 sentence social caption grounded in the clip
   - hashtags: 4 to 7 relevant hashtags (including #Shorts or #Reels when appropriate)
   - thumbnailText: punchy 2 to 5 word overlay text for the cover thumbnail

Return strictly valid JSON matching the schema.`;

  parts.push({ text: prompt });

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
              clips: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    startSeconds: { type: Type.NUMBER },
                    endSeconds: { type: Type.NUMBER },
                    score: { type: Type.NUMBER },
                    hook: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    category: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    suggestedTitles: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    description: { type: Type.STRING },
                    hashtags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    thumbnailText: { type: Type.STRING },
                    scoreBreakdown: {
                      type: Type.OBJECT,
                      properties: {
                        hookStrength: { type: Type.NUMBER },
                        contentValue: { type: Type.NUMBER },
                        emotionalImpact: { type: Type.NUMBER },
                        storyCompleteness: { type: Type.NUMBER },
                        audioClarity: { type: Type.NUMBER },
                        visualEngagement: { type: Type.NUMBER },
                        standaloneContext: { type: Type.NUMBER },
                      },
                    },
                  },
                  required: [
                    'title',
                    'startSeconds',
                    'endSeconds',
                    'score',
                    'hook',
                    'reason',
                    'category',
                    'confidence',
                  ],
                },
              },
            },
            required: ['clips'],
          },
        },
      }),
    modelName
  );

  const rawText = (response.text || '{"clips":[]}').trim();
  const parsed = JSON.parse(rawText) as { clips?: AiCandidateClip[] };
  return Array.isArray(parsed.clips) ? parsed.clips : [];
}
