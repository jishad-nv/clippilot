import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  extractAudioAndChunks,
  extractPreviewFrames,
  probeVideoMetadata,
  runFfmpeg,
} from './videoPreprocessor.ts';
import { renderShortClip } from './videoRenderService.ts';

test('FFmpeg preprocessing and clip rendering produce real 1080x1920 30fps H.264/AAC MP4', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'clippilot-render-test-'));
  try {
    const sourceVideo = path.join(tempRoot, 'source_16_9.mp4');
    // Generate synthetic 5s 1280x720 30fps video + sine audio
    await runFfmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=5:size=1280x720:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=5',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      sourceVideo,
    ]);

    const metadata = await probeVideoMetadata(sourceVideo);
    assert.equal(metadata.width, 1280);
    assert.equal(metadata.height, 720);
    assert.equal(metadata.hasAudio, true);
    assert.ok(metadata.durationSeconds >= 4.5);

    const { chunks } = await extractAudioAndChunks({
      inputPath: sourceVideo,
      outputDir: path.join(tempRoot, 'audio'),
      durationSeconds: metadata.durationSeconds,
      hasAudio: metadata.hasAudio,
    });
    assert.equal(chunks.length, 1);

    const frames = await extractPreviewFrames({
      inputPath: sourceVideo,
      outputDir: path.join(tempRoot, 'frames'),
      durationSeconds: metadata.durationSeconds,
      maxFrames: 3,
    });
    assert.equal(frames.length, 3);

    const rendered = await renderShortClip({
      inputPath: sourceVideo,
      workDir: path.join(tempRoot, 'render'),
      clipId: 'clip_test_1',
      startSeconds: 1,
      endSeconds: 4,
      metadata,
      aspectRatio: '9:16 Vertical',
      cropXOffset: 0.5,
      captionsEnabled: true,
      captionStyle: 'Bold Shorts',
      transcriptSegments: [
        { start: 1.0, end: 3.8, text: 'Test caption English മലയാളം हिंदी', speaker: 'Speaker 1' },
      ],
    });

    const clipStat = await fs.stat(rendered.videoPath);
    assert.ok(clipStat.size > 5000);
    const thumbStat = await fs.stat(rendered.thumbnailPath);
    assert.ok(thumbStat.size > 500);

    const outMeta = await probeVideoMetadata(rendered.videoPath);
    assert.equal(outMeta.width, 1080);
    assert.equal(outMeta.height, 1920);
    assert.equal(outMeta.fps, 30);
    assert.equal(outMeta.videoCodec, 'h264');
    assert.equal(outMeta.audioCodec, 'aac');
    assert.ok(outMeta.durationSeconds >= 2.5 && outMeta.durationSeconds <= 3.5);

    // Phase 3: Square 1080x1080 export with customCues, custom CaptionStyleConfig, and custom CRF
    const squareExport = await renderShortClip({
      inputPath: sourceVideo,
      workDir: path.join(tempRoot, 'export_square'),
      clipId: 'clip_test_1',
      outputBaseName: 'exp_square_1',
      startSeconds: 0.5,
      endSeconds: 3.0,
      metadata,
      aspectRatio: '1:1 Square',
      cropXOffset: 0.5,
      captionsEnabled: true,
      captionStyle: 'Modern Gradient',
      captionConfig: {
        fontSize: 110,
        fontWeight: 'bold',
        primaryColor: '#F8FAFC',
        highlightColor: '#38BDF8',
        backgroundColor: '#1E1B4B',
        position: 'bottom',
        safeMarginPct: 14,
      },
      customCues: [
        { index: 1, start: 0, end: 2.2, text: 'Square Export മലയാളം Line' },
      ],
      transcriptSegments: [],
      targetWidth: 1080,
      targetHeight: 1080,
      targetFps: 30,
      crf: 23,
    });

    const squareMeta = await probeVideoMetadata(squareExport.videoPath);
    assert.equal(squareMeta.width, 1080);
    assert.equal(squareMeta.height, 1080);
    assert.equal(squareMeta.fps, 30);
    assert.equal(squareMeta.videoCodec, 'h264');
    assert.equal(squareMeta.audioCodec, 'aac');
    const vttContent = await fs.readFile(squareExport.vttPath, 'utf-8');
    assert.match(vttContent, /Square Export മലയാളം Line/);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
