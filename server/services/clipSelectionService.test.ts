import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiCandidateClip, TranscriptSegment } from '../../src/types/models.ts';
import { selectOptimalClips } from './clipSelectionService.ts';

const sampleTranscript: TranscriptSegment[] = [
  { start: 2.0, end: 9.5, text: 'Welcome back everyone to today session.', speaker: 'Speaker 1' },
  { start: 10.0, end: 24.5, text: 'Here is the single biggest mistake founders make in year one.', speaker: 'Speaker 1' },
  { start: 25.0, end: 42.0, text: 'When we fixed onboarding latency, conversion doubled overnight.', speaker: 'Speaker 1' },
  { start: 44.0, end: 68.0, text: 'Let us walk through the exact numbers behind that launch.', speaker: 'Speaker 2' },
];

test('selectOptimalClips snaps boundaries, deduplicates overlaps, and sorts by score', () => {
  const candidates: AiCandidateClip[] = [
    {
      title: 'Onboarding Conversion Secret',
      startSeconds: 11.2,
      endSeconds: 41.0,
      score: 94,
      hook: 'Biggest mistake founders make',
      reason: 'Complete story arc with clear result',
      category: 'Business',
      confidence: 0.92,
    },
    {
      title: 'Duplicate Overlapping Section',
      startSeconds: 15.0,
      endSeconds: 40.0,
      score: 78,
      hook: 'Duplicate hook',
      reason: 'Overlaps heavily with top clip',
      category: 'Business',
      confidence: 0.75,
    },
    {
      title: 'Exact Numbers Behind Launch',
      startSeconds: 44.5,
      endSeconds: 67.2,
      score: 88,
      hook: 'Exact launch numbers',
      reason: 'Strong concrete insight',
      category: 'Educational',
      confidence: 0.89,
    },
  ];

  const selected = selectOptimalClips({
    candidates,
    transcriptSegments: sampleTranscript,
    videoDurationSeconds: 90,
    targetClipDurationSeconds: 30,
    requestedClipCount: '5',
  });

  assert.equal(selected.length, 2);
  assert.equal(selected[0].title, 'Onboarding Conversion Secret');
  assert.equal(selected[0].startSeconds, 10.0);
  assert.equal(selected[0].endSeconds, 42.0);
  assert.equal(selected[1].title, 'Exact Numbers Behind Launch');
});

test('selectOptimalClips rejects out-of-range timestamps and stops at fewer genuine clips', () => {
  const candidates: AiCandidateClip[] = [
    {
      title: 'Invalid Negative Clip',
      startSeconds: 80,
      endSeconds: 70,
      score: 99,
      hook: 'Bad timestamps',
      reason: 'End before start',
      category: 'Error',
      confidence: 0.9,
    },
    {
      title: 'Weak Filler Moment',
      startSeconds: 1,
      endSeconds: 16,
      score: 30,
      hook: 'Um yeah',
      reason: 'Low editorial score',
      category: 'Filler',
      confidence: 0.4,
    },
  ];

  const selected = selectOptimalClips({
    candidates,
    transcriptSegments: sampleTranscript,
    videoDurationSeconds: 90,
    targetClipDurationSeconds: 15,
    requestedClipCount: 'Let AI decide',
  });

  assert.equal(selected.length, 0);
});
