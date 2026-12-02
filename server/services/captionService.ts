import type {
  CaptionStyle,
  CaptionStyleConfig,
  SubtitleCue,
  TranscriptSegment,
} from '../../src/types/models.ts';
import {
  containsDevanagariScript,
  containsMalayalamScript,
  detectSubtitleFontName,
  getDefaultCaptionConfig,
  normalizeSubtitleCues,
} from '../../src/utils/subtitleHelpers.ts';

export type { SubtitleCue };

function splitTextIntoReadableChunks(text: string, maxCharsPerCue = 42): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxCharsPerCue) return [cleaned];

  const words = cleaned.split(' ');
  const chunks: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerCue) {
      current = candidate;
    } else {
      if (current) {
        chunks.push(current);
      }
      current = word;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function wrapIntoTwoLines(text: string, maxLineChars = 24): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= 1 || text.length <= maxLineChars) return text.trim();

  let line1 = '';
  let splitIdx = 0;
  for (let i = 0; i < words.length; i++) {
    const next = line1 ? `${line1} ${words[i]}` : words[i];
    if (next.length <= maxLineChars || i === 0) {
      line1 = next;
      splitIdx = i + 1;
    } else {
      break;
    }
  }
  const line2 = words.slice(splitIdx).join(' ').trim();
  return line2 ? `${line1}\n${line2}` : line1;
}

export function buildClipSubtitleCues(
  segments: TranscriptSegment[],
  clipStartSeconds: number,
  clipEndSeconds: number
): SubtitleCue[] {
  const clipDuration = Math.max(0.5, clipEndSeconds - clipStartSeconds);
  const overlapping = segments.filter(
    (seg) => seg.end > clipStartSeconds && seg.start < clipEndSeconds && seg.text.trim().length > 0
  );

  const cues: SubtitleCue[] = [];
  let index = 1;

  for (const seg of overlapping) {
    const relStart = Math.max(0, seg.start - clipStartSeconds);
    const relEnd = Math.min(clipDuration, seg.end - clipStartSeconds);
    if (relEnd <= relStart) continue;

    const textChunks = splitTextIntoReadableChunks(seg.text, 44);
    if (textChunks.length === 0) continue;

    const totalChars = textChunks.reduce((sum, c) => sum + c.length, 0) || 1;
    let cursor = relStart;
    const span = relEnd - relStart;

    for (let i = 0; i < textChunks.length; i++) {
      const piece = textChunks[i];
      const share = i === textChunks.length - 1 ? relEnd - cursor : (span * piece.length) / totalChars;
      const cueEnd = Math.min(relEnd, cursor + Math.max(0.45, share));
      if (cueEnd > cursor) {
        cues.push({
          index: index++,
          start: Number(cursor.toFixed(3)),
          end: Number(cueEnd.toFixed(3)),
          text: wrapIntoTwoLines(piece, 24),
          speaker: seg.speaker,
        });
      }
      cursor = cueEnd;
    }
  }

  return cues;
}

export function buildEffectiveClipCues(params: {
  segments: TranscriptSegment[];
  clipStartSeconds: number;
  clipEndSeconds: number;
  customCues?: SubtitleCue[];
}): SubtitleCue[] {
  if (Array.isArray(params.customCues) && params.customCues.length > 0) {
    const clipDuration = Math.max(0.5, params.clipEndSeconds - params.clipStartSeconds);
    const clamped = params.customCues.map((c) => ({
      ...c,
      start: Math.max(0, Math.min(clipDuration - 0.25, c.start)),
      end: Math.max(0.25, Math.min(clipDuration, c.end)),
    }));
    return normalizeSubtitleCues(clamped);
  }
  return buildClipSubtitleCues(params.segments, params.clipStartSeconds, params.clipEndSeconds);
}

function formatSrtTimestamp(seconds: number): string {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(msTotal / 3600000);
  const minutes = Math.floor((msTotal % 3600000) / 60000);
  const secs = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatVttTimestamp(seconds: number): string {
  return formatSrtTimestamp(seconds).replace(',', '.');
}

function formatAssTimestamp(seconds: number): string {
  const csTotal = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(csTotal / 360000);
  const minutes = Math.floor((csTotal % 360000) / 6000);
  const secs = Math.floor((csTotal % 6000) / 100);
  const cs = csTotal % 100;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function generateSrtContent(cues: SubtitleCue[]): string {
  if (cues.length === 0) return '';
  return (
    cues
      .map((cue) => `${cue.index}\n${formatSrtTimestamp(cue.start)} --> ${formatSrtTimestamp(cue.end)}\n${cue.text}`)
      .join('\n\n') + '\n'
  );
}

export function generateVttContent(cues: SubtitleCue[]): string {
  const body = cues
    .map((cue) => `${formatVttTimestamp(cue.start)} --> ${formatVttTimestamp(cue.end)}\n${cue.text}`)
    .join('\n\n');
  return body ? `WEBVTT\n\n${body}\n` : 'WEBVTT\n\n';
}

export function hexToAssColor(hex: string, alphaHex = '00', fallback = '&H00FFFFFF'): string {
  const cleaned = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return fallback;
  }
  const r = cleaned.slice(0, 2).toUpperCase();
  const g = cleaned.slice(2, 4).toUpperCase();
  const b = cleaned.slice(4, 6).toUpperCase();
  const alpha = /^[0-9a-fA-F]{2}$/.test(alphaHex) ? alphaHex.toUpperCase() : '00';
  return `&H${alpha}${b}${g}${r}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

function highlightKeywordsInAss(text: string, highlightAssColor: string): string {
  const lines = text.split(/\r?\n/);
  return lines
    .map((line) => {
      const words = line.split(' ');
      let highlightedIdx = -1;
      let maxLen = 4;
      words.forEach((w, idx) => {
        const cleanLen = w.replace(/[^\p{L}\p{N}]/gu, '').length;
        if (cleanLen >= maxLen) {
          maxLen = cleanLen;
          highlightedIdx = idx;
        }
      });
      return words
        .map((w, idx) => {
          const escaped = escapeAssText(w);
          if (idx === highlightedIdx) {
            return `{\\c${highlightAssColor}\\b1}${escaped}{\\r}`;
          }
          return escaped;
        })
        .join(' ');
    })
    .join('\\N');
}

export function generateAssContent(params: {
  cues: SubtitleCue[];
  style: CaptionStyle;
  width: number;
  height: number;
  captionConfig?: Partial<CaptionStyleConfig>;
}): string {
  const { cues, style, width, height, captionConfig } = params;
  const defaults = getDefaultCaptionConfig(style);
  const config: CaptionStyleConfig = { ...defaults, ...(captionConfig || {}) };

  const isVertical = height > width;
  const isSquare = width === height;
  const baseScale = isVertical
    ? Math.round(height / 32)
    : isSquare
      ? Math.round(height / 22)
      : Math.round(height / 24);
  const fontScaleFactor = Math.max(0.6, Math.min(1.8, (config.fontSize || 100) / 100));
  const finalFontSize = Math.round(baseScale * fontScaleFactor);

  const safePct = Math.max(4, Math.min(35, config.safeMarginPct || (isVertical ? 16 : 8))) / 100;
  const marginV = Math.round(height * safePct);
  const marginLR = Math.round(width * 0.08);
  const alignment = config.position === 'top' ? 8 : config.position === 'center' ? 5 : 2;
  const boldFlag = config.fontWeight === 'normal' ? 0 : -1;

  const fontName = detectSubtitleFontName(cues);
  const primaryAss = hexToAssColor(config.primaryColor, '00', '&H00FFFFFF');
  const highlightAss = hexToAssColor(config.highlightColor, '00', '&H0038BDF8');

  const hasOpaqueBg = config.backgroundColor && config.backgroundColor !== 'transparent';
  const backAlpha =
    style === 'Bold Viral' || style === 'Bold Shorts'
      ? 'B0'
      : style === 'Podcast Highlight' || style === 'Podcast Style'
        ? 'D0'
        : style === 'Modern Gradient'
          ? 'C0'
          : '98';
  const backAss = hasOpaqueBg
    ? hexToAssColor(config.backgroundColor, backAlpha, '&HA00B0D17')
    : '&H90000000';

  const borderStyle = hasOpaqueBg && style !== 'Minimal White' && style !== 'Modern Minimal' ? 3 : 1;
  const outlineWidth = borderStyle === 3 ? 8 : style === 'Bold Viral' || style === 'Bold Shorts' ? 4 : 2.5;
  const shadowDepth = borderStyle === 3 ? 0 : 1.5;
  const outlineColour =
    style === 'Modern Gradient'
      ? highlightAss
      : style === 'Podcast Highlight' || style === 'Podcast Style'
        ? '&H00121626'
        : '&H00000000';

  const styleLine = `Style: Default,${fontName},${finalFontSize},${primaryAss},${highlightAss},${outlineColour},${backAss},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadowDepth},${alignment},${marginLR},${marginLR},${marginV},1`;

  const events = cues
    .map((cue) => {
      const hasIndic = containsMalayalamScript(cue.text) || containsDevanagariScript(cue.text);
      let renderedText = escapeAssText(cue.text);

      if (style === 'Highlight Keywords' || style === 'Modern Gradient' || style === 'Podcast Highlight') {
        renderedText = highlightKeywordsInAss(cue.text, highlightAss);
      } else if ((style === 'Bold Shorts' || style === 'Bold Viral') && !hasIndic) {
        renderedText = escapeAssText(cue.text.toUpperCase());
      }

      if ((style === 'Podcast Style' || style === 'Podcast Highlight') && cue.speaker) {
        renderedText = `{\\c${highlightAss}\\b1}${escapeAssText(cue.speaker)}:\\N{\\r}${renderedText}`;
      }

      return `Dialogue: 0,${formatAssTimestamp(cue.start)},${formatAssTimestamp(cue.end)},Default,,0,0,0,,${renderedText}`;
    })
    .join('\n');

  return `[Script Info]
Title: ClipPilot AI Captions
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 1
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styleLine}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}
`;
}
