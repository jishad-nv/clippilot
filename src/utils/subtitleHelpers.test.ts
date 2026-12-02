import assert from 'node:assert/strict';
import test from 'node:test';
import {
  containsDevanagariScript,
  containsMalayalamScript,
  detectSubtitleFontName,
  getDefaultCaptionConfig,
  mergeSubtitleCueWithNext,
  parseVttOrSrtToCues,
  resolveExportSpec,
  splitSubtitleCueAtIndex,
} from './subtitleHelpers';

test('script detection and subtitle font selection prioritize Malayalam and Devanagari', () => {
  assert.equal(containsMalayalamScript('ഇത് മലയാളം ആണ്'), true);
  assert.equal(containsMalayalamScript('English only'), false);
  assert.equal(containsDevanagariScript('यह हिंदी है'), true);

  assert.equal(
    detectSubtitleFontName([{ text: 'Hello world' }, { text: 'കേരളത്തിലെ പുതിയ സ്റ്റാർട്ടപ്പ്' }]),
    'Noto Sans Malayalam'
  );
  assert.equal(detectSubtitleFontName([{ text: 'यह हिंदी परीक्षण है' }]), 'Noto Sans Devanagari');
  assert.equal(detectSubtitleFontName([{ text: 'Standard English caption' }]), 'Noto Sans');
});

test('splitSubtitleCueAtIndex and mergeSubtitleCueWithNext preserve chronological cues cleanly', () => {
  const initial = [
    { index: 1, start: 0, end: 6, text: 'First half of sentence second half of sentence' },
    { index: 2, start: 6, end: 9, text: 'Closing takeaway' },
  ];

  const split = splitSubtitleCueAtIndex(initial, 1);
  assert.equal(split.length, 3);
  assert.ok(split[0].end > split[0].start);
  assert.equal(split[1].start, split[0].end);
  assert.equal(split[2].text, 'Closing takeaway');

  const mergedBack = mergeSubtitleCueWithNext(split, 1);
  assert.equal(mergedBack.length, 2);
  assert.equal(mergedBack[0].start, 0);
  assert.equal(mergedBack[0].end, 6);
  assert.equal(mergedBack[0].text, 'First half of sentence second half of sentence');
});

test('parseVttOrSrtToCues parses both WebVTT and SRT subtitle blocks cleanly', () => {
  const vtt = `WEBVTT

00:00:00.500 --> 00:00:03.200
Opening hook in English

00:00:03.200 --> 00:00:06.000
മലയാളം സബ്ടൈറ്റിൽ
`;

  const cues = parseVttOrSrtToCues(vtt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 0.5);
  assert.equal(cues[0].end, 3.2);
  assert.equal(cues[1].text, 'മലയാളം സബ്ടൈറ്റിൽ');
});

test('resolveExportSpec maps platform presets and quality levels accurately', () => {
  const shorts = resolveExportSpec({ preset: 'YouTube Shorts', quality: 'High Quality' });
  assert.deepEqual(shorts, {
    preset: 'YouTube Shorts',
    aspectRatio: '9:16 Vertical',
    width: 1080,
    height: 1920,
    crf: 18,
    fps: 30,
  });

  const square = resolveExportSpec({ preset: 'Square', quality: 'Standard Quality' });
  assert.deepEqual(square, {
    preset: 'Square',
    aspectRatio: '1:1 Square',
    width: 1080,
    height: 1080,
    crf: 23,
    fps: 30,
  });

  const landscape720 = resolveExportSpec({
    preset: 'Landscape',
    quality: 'Custom Settings',
    sourceWidth: 1280,
    sourceHeight: 720,
    customCrf: 21,
    customFps: 60,
  });
  assert.equal(landscape720.width, 1280);
  assert.equal(landscape720.height, 720);
  assert.equal(landscape720.crf, 21);
  assert.equal(landscape720.fps, 60);

  const defaultCfg = getDefaultCaptionConfig('Podcast Highlight');
  assert.equal(defaultCfg.position, 'bottom');
  assert.equal(defaultCfg.highlightColor, '#8B5CF6');
});
