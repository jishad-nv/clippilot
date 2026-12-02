import type {
  AspectRatio,
  CaptionStyle,
  CaptionStyleConfig,
  ExportPreset,
  ExportQuality,
  SubtitleCue,
} from '../types/models.ts';

export const DEFAULT_CAPTION_CONFIG_BY_STYLE: Record<CaptionStyle, CaptionStyleConfig> = {
  'Minimal White': {
    fontSize: 100,
    fontWeight: 'bold',
    primaryColor: '#FFFFFF',
    highlightColor: '#38BDF8',
    backgroundColor: 'transparent',
    position: 'bottom',
    safeMarginPct: 16,
  },
  'Bold Viral': {
    fontSize: 118,
    fontWeight: 'extrabold',
    primaryColor: '#FFFFFF',
    highlightColor: '#FACC15',
    backgroundColor: '#000000',
    position: 'bottom',
    safeMarginPct: 18,
  },
  'Podcast Highlight': {
    fontSize: 98,
    fontWeight: 'bold',
    primaryColor: '#F8FAFC',
    highlightColor: '#8B5CF6',
    backgroundColor: '#121626',
    position: 'bottom',
    safeMarginPct: 16,
  },
  'Modern Gradient': {
    fontSize: 108,
    fontWeight: 'bold',
    primaryColor: '#F8FAFC',
    highlightColor: '#38BDF8',
    backgroundColor: '#1E1B4B',
    position: 'bottom',
    safeMarginPct: 16,
  },
  'Clean Professional': {
    fontSize: 90,
    fontWeight: 'semibold',
    primaryColor: '#F8FAFC',
    highlightColor: '#38BDF8',
    backgroundColor: '#0B0D17',
    position: 'bottom',
    safeMarginPct: 10,
  },
  'Modern Minimal': {
    fontSize: 98,
    fontWeight: 'bold',
    primaryColor: '#F8FAFC',
    highlightColor: '#38BDF8',
    backgroundColor: 'transparent',
    position: 'bottom',
    safeMarginPct: 16,
  },
  'Bold Shorts': {
    fontSize: 116,
    fontWeight: 'extrabold',
    primaryColor: '#FFFFFF',
    highlightColor: '#38BDF8',
    backgroundColor: '#000000',
    position: 'bottom',
    safeMarginPct: 17,
  },
  'Highlight Keywords': {
    fontSize: 108,
    fontWeight: 'bold',
    primaryColor: '#F8FAFC',
    highlightColor: '#8B5CF6',
    backgroundColor: 'transparent',
    position: 'bottom',
    safeMarginPct: 16,
  },
  'Podcast Style': {
    fontSize: 96,
    fontWeight: 'bold',
    primaryColor: '#F8FAFC',
    highlightColor: '#38BDF8',
    backgroundColor: '#121626',
    position: 'bottom',
    safeMarginPct: 16,
  },
  'Clean Subtitle': {
    fontSize: 88,
    fontWeight: 'semibold',
    primaryColor: '#FFFFFF',
    highlightColor: '#FFFFFF',
    backgroundColor: '#0B0D17',
    position: 'bottom',
    safeMarginPct: 8,
  },
};

export function getDefaultCaptionConfig(style?: CaptionStyle): CaptionStyleConfig {
  const key = style && style in DEFAULT_CAPTION_CONFIG_BY_STYLE ? style : 'Minimal White';
  return { ...DEFAULT_CAPTION_CONFIG_BY_STYLE[key] };
}

export function containsMalayalamScript(text: string): boolean {
  return /[\u0D00-\u0D7F]/.test(text);
}

export function containsDevanagariScript(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

export function detectSubtitleFontName(cues: Array<{ text: string; speaker?: string }>): string {
  const combined = cues.map((c) => `${c.speaker || ''} ${c.text}`).join(' ');
  if (containsMalayalamScript(combined)) {
    return 'Noto Sans Malayalam';
  }
  if (containsDevanagariScript(combined)) {
    return 'Noto Sans Devanagari';
  }
  return 'Noto Sans';
}

export function normalizeSubtitleCues(cues: SubtitleCue[]): SubtitleCue[] {
  return cues
    .filter((c) => c && typeof c.text === 'string' && c.text.trim().length > 0)
    .map((c) => {
      const start = Math.max(0, Number.isFinite(c.start) ? Number(c.start) : 0);
      const end = Math.max(start + 0.25, Number.isFinite(c.end) ? Number(c.end) : start + 1);
      return {
        index: c.index,
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
        text: c.text.trim(),
        ...(c.speaker ? { speaker: c.speaker.trim() } : {}),
      };
    })
    .sort((a, b) => a.start - b.start)
    .map((c, idx) => ({ ...c, index: idx + 1 }));
}

export function splitSubtitleCueAtIndex(cues: SubtitleCue[], targetIndex: number): SubtitleCue[] {
  const sorted = normalizeSubtitleCues(cues);
  const pos = sorted.findIndex((c) => c.index === targetIndex);
  if (pos === -1) return sorted;

  const target = sorted[pos];
  const flatText = target.text.replace(/\s+/g, ' ').trim();
  const words = flatText.split(' ').filter(Boolean);
  const duration = target.end - target.start;
  if (duration < 0.6 || words.length < 2) {
    return sorted;
  }

  const midWord = Math.max(1, Math.floor(words.length / 2));
  const part1Text = words.slice(0, midWord).join(' ');
  const part2Text = words.slice(midWord).join(' ');
  const ratio = part1Text.length / Math.max(1, part1Text.length + part2Text.length);
  const splitTime = Number((target.start + duration * Math.max(0.25, Math.min(0.75, ratio))).toFixed(3));

  const first: SubtitleCue = {
    index: target.index,
    start: target.start,
    end: splitTime,
    text: part1Text,
    ...(target.speaker ? { speaker: target.speaker } : {}),
  };
  const second: SubtitleCue = {
    index: target.index + 1,
    start: splitTime,
    end: target.end,
    text: part2Text,
    ...(target.speaker ? { speaker: target.speaker } : {}),
  };

  const next = [...sorted.slice(0, pos), first, second, ...sorted.slice(pos + 1)];
  return normalizeSubtitleCues(next);
}

export function mergeSubtitleCueWithNext(cues: SubtitleCue[], targetIndex: number): SubtitleCue[] {
  const sorted = normalizeSubtitleCues(cues);
  const pos = sorted.findIndex((c) => c.index === targetIndex);
  if (pos === -1 || pos >= sorted.length - 1) return sorted;

  const current = sorted[pos];
  const nextCue = sorted[pos + 1];
  const merged: SubtitleCue = {
    index: current.index,
    start: Math.min(current.start, nextCue.start),
    end: Math.max(current.end, nextCue.end),
    text: `${current.text.replace(/\s+/g, ' ').trim()} ${nextCue.text.replace(/\s+/g, ' ').trim()}`.trim(),
    ...(current.speaker || nextCue.speaker ? { speaker: current.speaker || nextCue.speaker } : {}),
  };

  const result = [...sorted.slice(0, pos), merged, ...sorted.slice(pos + 2)];
  return normalizeSubtitleCues(result);
}

function parseTimestampToSeconds(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]) || 0;
    const m = Number(parts[1]) || 0;
    const s = Number(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]) || 0;
    const s = Number(parts[1]) || 0;
    return m * 60 + s;
  }
  return Number(cleaned) || 0;
}

export function parseVttOrSrtToCues(rawContent: string): SubtitleCue[] {
  if (!rawContent || !rawContent.trim()) return [];
  const blocks = rawContent
    .replace(/\r\n/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .split(/\n{2,}/);

  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const timingLine = lines[timingIdx];
    const [startRaw, endRaw] = timingLine.split('-->').map((s) => s.trim().split(' ')[0]);
    const text = lines
      .slice(timingIdx + 1)
      .join('\n')
      .trim();
    if (!text) continue;

    const start = parseTimestampToSeconds(startRaw);
    const end = Math.max(start + 0.3, parseTimestampToSeconds(endRaw));
    cues.push({
      index: cues.length + 1,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      text,
    });
  }

  return normalizeSubtitleCues(cues);
}

export interface ResolvedExportSpec {
  preset: ExportPreset;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  crf: number;
  fps: number;
}

export function resolveExportSpec(params: {
  preset: ExportPreset;
  quality: ExportQuality;
  sourceWidth?: number;
  sourceHeight?: number;
  customCrf?: number;
  customFps?: number;
}): ResolvedExportSpec {
  const { preset, quality, sourceWidth = 1920, sourceHeight = 1080 } = params;

  let aspectRatio: AspectRatio = '9:16 Vertical';
  let width = 1080;
  let height = 1920;

  switch (preset) {
    case 'YouTube Shorts':
    case 'Instagram Reels':
      aspectRatio = '9:16 Vertical';
      width = 1080;
      height = 1920;
      break;
    case 'Square':
      aspectRatio = '1:1 Square';
      width = 1080;
      height = 1080;
      break;
    case 'Landscape': {
      aspectRatio = '16:9 Landscape';
      const canOutput1080p = sourceWidth >= 1600 && sourceHeight >= 900;
      width = canOutput1080p ? 1920 : 1280;
      height = canOutput1080p ? 1080 : 720;
      break;
    }
  }

  let crf = 20;
  let fps = 30;
  if (quality === 'High Quality') {
    crf = 18;
    fps = 30;
  } else if (quality === 'Standard Quality') {
    crf = 23;
    fps = 30;
  } else {
    const rawCrf = typeof params.customCrf === 'number' && Number.isFinite(params.customCrf) ? params.customCrf : 20;
    const rawFps = typeof params.customFps === 'number' && Number.isFinite(params.customFps) ? params.customFps : 30;
    crf = Math.max(14, Math.min(32, Math.round(rawCrf)));
    fps = rawFps >= 55 ? 60 : rawFps <= 25 ? 24 : 30;
  }

  return {
    preset,
    aspectRatio,
    width,
    height,
    crf,
    fps,
  };
}
