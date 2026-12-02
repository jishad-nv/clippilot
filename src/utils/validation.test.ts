import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDuration,
  formatFileSize,
  getTargetResolutionForAspectRatio,
  isActiveJobStatus,
  isTerminalJobStatus,
  isValidEntityId,
  isValidGeminiModelName,
  sanitizeProjectNameFromFilename,
  validateProjectConfig,
  validateVideoFile,
} from './validation';

const TWO_GB = 2048 * 1024 * 1024;

test('validateVideoFile accepts valid mp4, mov, webm, m4v under limit', () => {
  assert.equal(
    validateVideoFile({ name: 'podcast_ep12.mp4', size: 42_000_000, type: 'video/mp4' }, TWO_GB).valid,
    true
  );
  assert.equal(
    validateVideoFile({ name: 'interview.MOV', size: 120_000_000, type: 'video/quicktime' }, TWO_GB).valid,
    true
  );
  assert.equal(
    validateVideoFile({ name: 'gaming_clip.webm', size: 10_000_000, type: 'video/webm' }, TWO_GB).valid,
    true
  );
  assert.equal(
    validateVideoFile({ name: 'event.m4v', size: 15_000_000, type: 'video/x-m4v' }, TWO_GB).valid,
    true
  );
});

test('validateVideoFile rejects unsupported formats, empty files, and oversized files', () => {
  const badExt = validateVideoFile({ name: 'notes.pdf', size: 1000, type: 'application/pdf' }, TWO_GB);
  assert.equal(badExt.valid, false);

  const emptyFile = validateVideoFile({ name: 'empty.mp4', size: 0, type: 'video/mp4' }, TWO_GB);
  assert.equal(emptyFile.valid, false);

  const tooBig = validateVideoFile({ name: 'huge.mp4', size: 100 * 1024 * 1024, type: 'video/mp4' }, 50 * 1024 * 1024);
  assert.equal(tooBig.valid, false);
});

test('sanitizeProjectNameFromFilename strips extension and underscores cleanly', () => {
  assert.equal(sanitizeProjectNameFromFilename('Founder_Podcast_Ep_04.mp4'), 'Founder Podcast Ep 04');
  assert.equal(sanitizeProjectNameFromFilename('   .mp4'), 'Untitled Video Project');
});

test('validateProjectConfig validates all required and Phase 2 project configuration options', () => {
  const validConfig = validateProjectConfig({
    projectName: 'Tech Founder Interview',
    videoType: 'Interview',
    targetPlatform: 'YouTube Shorts',
    clipDuration: 30,
    aspectRatio: '9:16 Vertical',
    captionsEnabled: true,
    captionLanguage: 'English',
    captionStyle: 'Bold Shorts',
    geminiModel: 'gemini-4-hydrogen',
    numberOfClips: '5',
  });
  assert.equal(validConfig.valid, true);
  assert.equal(validConfig.errors.length, 0);

  const invalidConfig = validateProjectConfig({
    projectName: '   ',
    videoType: 'Interview',
    targetPlatform: 'YouTube Shorts',
    clipDuration: 2,
    aspectRatio: '9:16 Vertical',
    captionsEnabled: true,
    captionLanguage: 'Malayalam',
    geminiModel: 'gemini-1.5-flash',
    numberOfClips: 'Let AI decide',
  });
  assert.equal(invalidConfig.valid, false);
  assert.equal(invalidConfig.errors.length, 3);
});

test('isValidGeminiModelName blocks deprecated models and allows active models', () => {
  assert.equal(isValidGeminiModelName('gemini-4-hydrogen'), true);
  assert.equal(isValidGeminiModelName('gemini-4-neon'), true);
  assert.equal(isValidGeminiModelName('gemini-1.5-flash'), false);
  assert.equal(isValidGeminiModelName('gemini-2.0-flash'), false);
});

test('job status helpers classify active vs terminal states', () => {
  assert.equal(isActiveJobStatus('Preprocessing'), true);
  assert.equal(isActiveJobStatus('Rendering'), true);
  assert.equal(isActiveJobStatus('Completed'), false);
  assert.equal(isTerminalJobStatus('Completed'), true);
  assert.equal(isTerminalJobStatus('Failed'), true);
  assert.equal(isTerminalJobStatus('Analyzing'), false);
});

test('formatFileSize and formatDuration return predictable strings', () => {
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(1024 * 1024 * 12), '12.0 MB');
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(125), '02:05');
  assert.equal(formatDuration(3665), '1:01:05');
});

test('getTargetResolutionForAspectRatio maps aspect ratios accurately', () => {
  assert.deepEqual(getTargetResolutionForAspectRatio('9:16 Vertical'), { width: 1080, height: 1920 });
  assert.deepEqual(getTargetResolutionForAspectRatio('16:9 Landscape'), { width: 1920, height: 1080 });
  assert.deepEqual(getTargetResolutionForAspectRatio('1:1 Square'), { width: 1080, height: 1080 });
});

test('isValidEntityId blocks path traversal and oversized IDs', () => {
  assert.equal(isValidEntityId('proj_abc123-XYZ'), true);
  assert.equal(isValidEntityId('../etc/passwd'), false);
  assert.equal(isValidEntityId('proj.with.dots'), false);
  assert.equal(isValidEntityId('a'.repeat(129)), false);
});
