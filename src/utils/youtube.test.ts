import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractYouTubeVideoId,
  isValidYouTubeVideoId,
  parseAuthorizedCloudSourceUrl,
  parseIso8601DurationSeconds,
} from './youtube';

test('extractYouTubeVideoId supports watch, youtu.be, shorts, embed, and live URLs', () => {
  const watch = extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s');
  assert.equal(watch.valid, true);
  assert.equal(watch.videoId, 'dQw4w9WgXcQ');
  assert.equal(watch.urlKind, 'watch');
  assert.equal(watch.canonicalUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  const shortLink = extractYouTubeVideoId('https://youtu.be/abcDEF_1234?si=xyz');
  assert.equal(shortLink.valid, true);
  assert.equal(shortLink.videoId, 'abcDEF_1234');
  assert.equal(shortLink.urlKind, 'short_link');

  const shorts = extractYouTubeVideoId('https://www.youtube.com/shorts/Z9xY_876543');
  assert.equal(shorts.valid, true);
  assert.equal(shorts.videoId, 'Z9xY_876543');
  assert.equal(shorts.urlKind, 'shorts');

  const mobile = extractYouTubeVideoId('https://m.youtube.com/watch?v=M1234567890');
  assert.equal(mobile.valid, true);
  assert.equal(mobile.videoId, 'M1234567890');
});

test('extractYouTubeVideoId rejects non-YouTube domains, invalid IDs, and unsafe schemes', () => {
  assert.equal(extractYouTubeVideoId('').valid, false);
  assert.equal(extractYouTubeVideoId('not a url').valid, false);
  assert.equal(extractYouTubeVideoId('javascript:alert(1)').valid, false);
  assert.equal(extractYouTubeVideoId('https://vimeo.com/123456789').valid, false);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=short').valid, false);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/@channel').valid, false);
  assert.equal(isValidYouTubeVideoId('../etc/pass'), false);
});

test('parseIso8601DurationSeconds converts YouTube Data API durations accurately', () => {
  assert.equal(parseIso8601DurationSeconds('PT45S'), 45);
  assert.equal(parseIso8601DurationSeconds('PT12M34S'), 754);
  assert.equal(parseIso8601DurationSeconds('PT1H02M05S'), 3725);
  assert.equal(parseIso8601DurationSeconds('P0D'), 0);
  assert.equal(parseIso8601DurationSeconds('invalid'), 0);
});

test('parseAuthorizedCloudSourceUrl allows Cloud Storage URLs and blocks arbitrary hosts or traversal', () => {
  const gcs = parseAuthorizedCloudSourceUrl('https://storage.googleapis.com/my-bucket/users/u1/video.mp4?X-Goog-Signature=secret');
  assert.equal(gcs.valid, true);
  assert.equal(gcs.provider, 'gcs');
  assert.equal(gcs.bucket, 'my-bucket');
  assert.equal(gcs.objectPath, 'users/u1/video.mp4');
  assert.equal(gcs.safeDisplayLabel, 'storage.googleapis.com/video.mp4');

  const gsUri = parseAuthorizedCloudSourceUrl('gs://my-bucket/masters/episode1.mp4');
  assert.equal(gsUri.valid, true);
  assert.equal(gsUri.provider, 'gcs');
  assert.equal(gsUri.safeDisplayLabel, 'gs://my-bucket/episode1.mp4');

  const fb = parseAuthorizedCloudSourceUrl(
    'https://firebasestorage.googleapis.com/v0/b/my-app.appspot.com/o/users%2Fu1%2Fclip.mp4?alt=media&token=abc'
  );
  assert.equal(fb.valid, true);
  assert.equal(fb.provider, 'firebase_storage');
  assert.equal(fb.objectPath, 'users/u1/clip.mp4');

  assert.equal(parseAuthorizedCloudSourceUrl('http://127.0.0.1/video.mp4').valid, false);
  assert.equal(parseAuthorizedCloudSourceUrl('https://evil.example.com/video.mp4').valid, false);
  assert.equal(parseAuthorizedCloudSourceUrl('https://storage.googleapis.com/bucket/../secret.mp4').valid, false);
  assert.equal(parseAuthorizedCloudSourceUrl('https://user:pass@storage.googleapis.com/bucket/a.mp4').valid, false);
});
