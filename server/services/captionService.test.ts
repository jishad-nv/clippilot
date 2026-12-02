import assert from 'node:assert/strict';
import test from 'node:test';
import type { CaptionStyle, TranscriptSegment } from '../../src/types/models.ts';
import {
  buildClipSubtitleCues,
  generateAssContent,
  generateSrtContent,
  generateVttContent,
} from './captionService.ts';

test('buildClipSubtitleCues shifts timestamps relative to clip start and wraps long lines', () => {
  const segments: TranscriptSegment[] = [
    {
      start: 58,
      end: 65,
      text: 'This is a powerful insight about building resilient systems in production.',
      speaker: 'Speaker 1',
    },
    {
      start: 66,
      end: 71,
      text: 'ഇത് മലയാളം സബ്ടൈറ്റിൽ പരീക്ഷണമാണ്.',
      speaker: 'Speaker 2',
    },
    {
      start: 72,
      end: 76,
      text: 'यह हिंदी कैप्शन परीक्षण है।',
      speaker: 'Speaker 1',
    },
  ];

  const cues = buildClipSubtitleCues(segments, 60, 75);
  assert.ok(cues.length >= 3);
  assert.equal(cues[0].start, 0);
  assert.ok(cues[cues.length - 1].end <= 15);

  const srt = generateSrtContent(cues);
  assert.match(srt, /00:00:00,000 -->/);
  assert.match(srt, /മലയാളം/);
  assert.match(srt, /हिंदी/);

  const vtt = generateVttContent(cues);
  assert.match(vtt, /^WEBVTT/);
});

test('generateAssContent supports all 5 caption styles cleanly', () => {
  const cues = buildClipSubtitleCues(
    [{ start: 0, end: 4, text: 'Focus on the core customer problem first.', speaker: 'Host' }],
    0,
    4
  );

  const styles: CaptionStyle[] = [
    'Modern Minimal',
    'Bold Shorts',
    'Highlight Keywords',
    'Podcast Style',
    'Clean Subtitle',
  ];

  for (const style of styles) {
    const ass = generateAssContent({ cues, style, width: 1080, height: 1920 });
    assert.match(ass, /PlayResX: 1080/);
    assert.match(ass, /PlayResY: 1920/);
    assert.match(ass, /Dialogue: 0,/);
  }
});

test('generateAssContent supports Phase 3 templates, custom styling, and Malayalam font preservation', () => {
  const phase3Styles: CaptionStyle[] = [
    'Minimal White',
    'Bold Viral',
    'Podcast Highlight',
    'Modern Gradient',
    'Clean Professional',
  ];

  const cues = buildClipSubtitleCues(
    [{ start: 0, end: 4, text: 'മലയാളം സബ്ടൈറ്റിൽ test line', speaker: 'Host' }],
    0,
    4
  );

  for (const style of phase3Styles) {
    const ass = generateAssContent({
      cues,
      style,
      width: 1080,
      height: 1080,
      captionConfig: {
        fontSize: 120,
        fontWeight: 'extrabold',
        primaryColor: '#FFFFFF',
        highlightColor: '#38BDF8',
        backgroundColor: '#121626',
        position: 'top',
        safeMarginPct: 12,
      },
    });
    assert.match(ass, /PlayResX: 1080/);
    assert.match(ass, /PlayResY: 1080/);
    assert.match(ass, /Style: Default,Noto Sans Malayalam,/);
    assert.match(ass, /മലയാളം/);
    // Top alignment in ASS is 8
    assert.match(ass, /,8,/);
  }
});
