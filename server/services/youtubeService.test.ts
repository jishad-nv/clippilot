import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectYouTubeVideo,
  verifyAuthorizedMediaSource,
  YouTubeInspectError,
} from './youtubeService.ts';

test('inspectYouTubeVideo rejects non-YouTube URLs cleanly', async () => {
  await assert.rejects(
    () => inspectYouTubeVideo('https://evil.example.com/watch?v=dQw4w9WgXcQ'),
    (err: unknown) =>
      err instanceof YouTubeInspectError &&
      err.statusCode === 400 &&
      err.code === 'INVALID_YOUTUBE_URL'
  );
});

test('inspectYouTubeVideo retrieves real oEmbed metadata when no API key is set or skips cleanly if offline', async () => {
  const originalKey = process.env.YOUTUBE_DATA_API_KEY;
  delete process.env.YOUTUBE_DATA_API_KEY;

  try {
    const meta = await inspectYouTubeVideo('https://youtu.be/jNQXAC9IVRw');
    assert.equal(meta.videoId, 'jNQXAC9IVRw');
    assert.equal(meta.canonicalUrl, 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
    assert.equal(meta.metadataSource, 'youtube_oembed');
    assert.equal(meta.directStreamAvailable, false);
    assert.ok(meta.title.length > 0);
    assert.ok(meta.thumbnailUrl.startsWith('https://'));
  } catch (err) {
    // Allow network-restricted sandbox environments without crashing test suite
    assert.ok(err instanceof YouTubeInspectError);
    assert.equal(err.code, 'YOUTUBE_OEMBED_UNREACHABLE');
  } finally {
    if (originalKey !== undefined) {
      process.env.YOUTUBE_DATA_API_KEY = originalKey;
    }
  }
});

test('verifyAuthorizedMediaSource blocks cross-tenant user paths and arbitrary hosts', async () => {
  await assert.rejects(
    () =>
      verifyAuthorizedMediaSource({
        uid: 'user_alpha',
        projectId: 'proj_1234',
        sourceUrl: 'https://example.com/video.mp4',
        maxUploadSizeBytes: 1024 * 1024 * 100,
      }),
    (err: unknown) =>
      err instanceof YouTubeInspectError &&
      err.statusCode === 400 &&
      err.code === 'INVALID_SOURCE_URL'
  );

  await assert.rejects(
    () =>
      verifyAuthorizedMediaSource({
        uid: 'user_alpha',
        projectId: 'proj_1234',
        sourceUrl: 'https://storage.googleapis.com/my-bucket/users/user_beta/secret.mp4',
        maxUploadSizeBytes: 1024 * 1024 * 100,
      }),
    (err: unknown) =>
      err instanceof YouTubeInspectError &&
      err.statusCode === 403 &&
      err.code === 'UNAUTHORIZED_SOURCE_ACCESS'
  );
});
