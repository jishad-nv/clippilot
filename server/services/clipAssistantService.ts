import { Type } from '@google/genai';
import type {
  AiAssistantResponse,
  AiContentSuggestions,
  AspectRatio,
  SubtitleCue,
  VideoTranscript,
} from '../../src/types/models.ts';
import { ASPECT_RATIOS } from '../../src/types/models.ts';
import { normalizeSubtitleCues } from '../../src/utils/subtitleHelpers.ts';
import { getGeminiClient, resolveGeminiModel, withGeminiRetry } from './geminiClient.ts';

export async function generateClipAssistantResponse(params: {
  prompt: string;
  projectName: string;
  videoType: string;
  targetPlatform: string;
  captionLanguage: string;
  videoDurationSeconds: number;
  clipTitle: string;
  clipStartSeconds: number;
  clipEndSeconds: number;
  clipAspectRatio: AspectRatio;
  currentCues: SubtitleCue[];
  transcript: VideoTranscript | null;
  geminiModel?: string;
}): Promise<AiAssistantResponse> {
  const modelName = resolveGeminiModel(params.geminiModel);
  const ai = getGeminiClient();

  const durationMax = Math.max(
    params.clipEndSeconds,
    params.videoDurationSeconds || 0,
    params.transcript?.durationSeconds || 0,
    1
  );

  const transcriptContext =
    params.transcript && params.transcript.segments.length > 0
      ? params.transcript.segments
          .slice(0, 120)
          .map(
            (s) =>
              `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s] ${s.speaker ? `${s.speaker}: ` : ''}${s.text}`
          )
          .join('\n')
      : 'No speech transcript was detected or saved for this video yet.';

  const currentCaptionsContext =
    params.currentCues.length > 0
      ? params.currentCues
          .map((c) => `#${c.index} [${c.start.toFixed(2)}s - ${c.end.toFixed(2)}s] ${c.text}`)
          .join('\n')
      : 'No caption cues inside current clip window yet.';

  const systemPrompt = `You are the ClipPilot AI Clip Editor Assistant.
Help the creator refine their short-form clip using ONLY the real transcript segments and clip metadata provided below.

STRICT HONESTY & GROUNDING RULES:
- Never fabricate spoken quotes or events that do not appear in the transcript.
- If the transcript is empty or does not contain enough information, explain that clearly and offer practical structural guidance based on duration/aspect ratio without inventing dialogue.
- All suggestedStartSeconds and suggestedEndSeconds MUST be within [0, ${durationMax.toFixed(2)}] and satisfy suggestedEndSeconds > suggestedStartSeconds + 1.
- Never claim a video render already happened; you are proposing edits that the user can apply and render with FFmpeg.
- Preserve the user's caption language (${params.captionLanguage}, including Malayalam or Hindi scripts when present).

PROJECT & CLIP CONTEXT:
- Project: ${params.projectName} (${params.videoType}, target: ${params.targetPlatform}, language: ${params.captionLanguage})
- Total Source Duration: ${durationMax.toFixed(2)}s
- Current Clip Title: "${params.clipTitle}"
- Current Clip Range: ${params.clipStartSeconds.toFixed(2)}s to ${params.clipEndSeconds.toFixed(2)}s (${(params.clipEndSeconds - params.clipStartSeconds).toFixed(2)}s)
- Current Aspect Ratio: ${params.clipAspectRatio}

CURRENT CLIP CAPTIONS (clip-relative seconds):
${currentCaptionsContext}

FULL PROJECT TRANSCRIPT (source-relative seconds):
${transcriptContext}

USER REQUEST / ACTION:
"${params.prompt}"

Respond with strictly valid JSON matching the schema. Only include suggestedStartSeconds/suggestedEndSeconds if recommending a timing adjustment, suggestedCaptions if recommending rewritten/tighter captions (keeping clip-relative seconds), suggestedAspectRatio if recommending a framing change (one of: "9:16 Vertical", "16:9 Landscape", "1:1 Square"), and suggestedTitles/suggestedHook/suggestedDescription/suggestedHashtags/suggestedThumbnailText when relevant.`;

  const response = await withGeminiRetry(
    () =>
      ai.models.generateContent({
        model: modelName,
        contents: systemPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              explanation: { type: Type.STRING },
              suggestedStartSeconds: { type: Type.NUMBER },
              suggestedEndSeconds: { type: Type.NUMBER },
              suggestedTitle: { type: Type.STRING },
              suggestedTitles: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              suggestedHook: { type: Type.STRING },
              suggestedDescription: { type: Type.STRING },
              suggestedHashtags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              suggestedThumbnailText: { type: Type.STRING },
              suggestedAspectRatio: { type: Type.STRING },
              confidenceNote: { type: Type.STRING },
              suggestedCaptions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    index: { type: Type.NUMBER },
                    start: { type: Type.NUMBER },
                    end: { type: Type.NUMBER },
                    text: { type: Type.STRING },
                    speaker: { type: Type.STRING },
                  },
                  required: ['index', 'start', 'end', 'text'],
                },
              },
            },
            required: ['explanation'],
          },
        },
      }),
    modelName
  );

  const rawText = (response.text || '{}').trim();
  const parsed = JSON.parse(rawText) as Partial<AiAssistantResponse>;

  const result: AiAssistantResponse = {
    explanation:
      (parsed.explanation || '').trim() ||
      'Reviewed the current clip timing and transcript context.',
  };

  if (
    typeof parsed.suggestedStartSeconds === 'number' &&
    typeof parsed.suggestedEndSeconds === 'number' &&
    Number.isFinite(parsed.suggestedStartSeconds) &&
    Number.isFinite(parsed.suggestedEndSeconds)
  ) {
    const start = Math.max(0, Math.min(parsed.suggestedStartSeconds, durationMax - 1));
    const end = Math.max(start + 1, Math.min(parsed.suggestedEndSeconds, durationMax));
    result.suggestedStartSeconds = Number(start.toFixed(2));
    result.suggestedEndSeconds = Number(end.toFixed(2));
  }

  if (typeof parsed.suggestedTitle === 'string' && parsed.suggestedTitle.trim()) {
    result.suggestedTitle = parsed.suggestedTitle.trim().slice(0, 160);
  }
  if (Array.isArray(parsed.suggestedTitles)) {
    const titles = parsed.suggestedTitles
      .map((t) => String(t).trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 5);
    if (titles.length > 0) result.suggestedTitles = titles;
  }
  if (typeof parsed.suggestedHook === 'string' && parsed.suggestedHook.trim()) {
    result.suggestedHook = parsed.suggestedHook.trim().slice(0, 400);
  }
  if (typeof parsed.suggestedDescription === 'string' && parsed.suggestedDescription.trim()) {
    result.suggestedDescription = parsed.suggestedDescription.trim().slice(0, 1000);
  }
  if (Array.isArray(parsed.suggestedHashtags)) {
    const tags = parsed.suggestedHashtags
      .map((t) => {
        const clean = String(t).trim().replace(/\s+/g, '');
        if (!clean) return '';
        return (clean.startsWith('#') ? clean : `#${clean}`).slice(0, 64);
      })
      .filter(Boolean)
      .slice(0, 12);
    if (tags.length > 0) result.suggestedHashtags = tags;
  }
  if (typeof parsed.suggestedThumbnailText === 'string' && parsed.suggestedThumbnailText.trim()) {
    result.suggestedThumbnailText = parsed.suggestedThumbnailText.trim().slice(0, 120);
  }
  if (
    typeof parsed.suggestedAspectRatio === 'string' &&
    (ASPECT_RATIOS as readonly string[]).includes(parsed.suggestedAspectRatio)
  ) {
    result.suggestedAspectRatio = parsed.suggestedAspectRatio as AspectRatio;
  }
  if (typeof parsed.confidenceNote === 'string' && parsed.confidenceNote.trim()) {
    result.confidenceNote = parsed.confidenceNote.trim().slice(0, 300);
  }
  if (Array.isArray(parsed.suggestedCaptions) && parsed.suggestedCaptions.length > 0) {
    result.suggestedCaptions = normalizeSubtitleCues(parsed.suggestedCaptions);
  }

  return result;
}

export async function generateClipContentSuggestions(params: {
  projectName: string;
  videoType: string;
  targetPlatform: string;
  captionLanguage: string;
  clipTitle: string;
  clipStartSeconds: number;
  clipEndSeconds: number;
  transcript: VideoTranscript | null;
  geminiModel?: string;
}): Promise<AiContentSuggestions> {
  const modelName = resolveGeminiModel(params.geminiModel);
  const ai = getGeminiClient();

  const matchingSegments = (params.transcript?.segments || []).filter(
    (s) => s.end >= params.clipStartSeconds && s.start <= params.clipEndSeconds
  );
  const excerpt =
    matchingSegments.length > 0
      ? matchingSegments.map((s) => `${s.speaker ? `${s.speaker}: ` : ''}${s.text}`).join(' ')
      : `Clip "${params.clipTitle}" (${params.clipStartSeconds.toFixed(1)}s - ${params.clipEndSeconds.toFixed(1)}s) from project "${params.projectName}".`;

  const prompt = `Generate grounded short-form social media metadata for this clip in ${params.captionLanguage}.

PROJECT: ${params.projectName} (${params.videoType}, target: ${params.targetPlatform})
CLIP TITLE: ${params.clipTitle}
CLIP SPOKEN CONTENT: ${excerpt}

Return strictly valid JSON with:
- suggestedTitles: array of exactly 3 compelling, honest titles
- description: concise 1-2 sentence social post caption
- hashtags: array of 5-7 relevant hashtags
- thumbnailText: 2-5 punchy words for thumbnail cover text
- hook: strong 1-sentence opening hook suggestion
- category: short 1-2 word content category`;

  const response = await withGeminiRetry(
    () =>
      ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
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
              hook: { type: Type.STRING },
              category: { type: Type.STRING },
            },
            required: [
              'suggestedTitles',
              'description',
              'hashtags',
              'thumbnailText',
              'hook',
              'category',
            ],
          },
        },
      }),
    modelName
  );

  const parsed = JSON.parse((response.text || '{}').trim()) as Partial<AiContentSuggestions>;
  return {
    suggestedTitles: Array.isArray(parsed.suggestedTitles)
      ? parsed.suggestedTitles.map((t) => String(t).trim().slice(0, 160)).filter(Boolean).slice(0, 3)
      : [params.clipTitle],
    description: String(parsed.description || excerpt).trim().slice(0, 1000),
    hashtags: Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .map((t) => {
            const clean = String(t).trim().replace(/\s+/g, '');
            if (!clean) return '';
            return (clean.startsWith('#') ? clean : `#${clean}`).slice(0, 64);
          })
          .filter(Boolean)
          .slice(0, 10)
      : ['#Shorts'],
    thumbnailText: String(parsed.thumbnailText || params.clipTitle.split(' ').slice(0, 4).join(' '))
      .trim()
      .slice(0, 120),
    hook: String(parsed.hook || '').trim().slice(0, 400),
    category: String(parsed.category || params.videoType || 'Highlight').trim().slice(0, 80),
  };
}
