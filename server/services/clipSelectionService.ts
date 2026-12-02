import type {
  AiCandidateClip,
  ClipCountOption,
  TranscriptSegment,
} from '../../src/types/models.ts';

export interface SelectedClipCandidate extends AiCandidateClip {
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
}

export function resolveRequestedClipLimit(option: ClipCountOption, maxCap = 15): number {
  const safeCap = Math.max(1, Math.min(25, Math.round(maxCap)));
  switch (option) {
    case '3':
      return Math.min(3, safeCap);
    case '5':
      return Math.min(5, safeCap);
    case '10':
      return Math.min(10, safeCap);
    case '15':
      return Math.min(15, safeCap);
    case 'Let AI decide':
      return Math.min(12, safeCap);
  }
}

export function computeOverlapRatio(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): number {
  const overlap = Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
  const minDuration = Math.min(aEnd - aStart, bEnd - bStart);
  if (minDuration <= 0) return 0;
  return overlap / minDuration;
}

function snapBoundaryToTranscript(
  targetTime: number,
  edge: 'start' | 'end',
  segments: TranscriptSegment[],
  toleranceSeconds: number
): number {
  if (!segments || segments.length === 0) return targetTime;
  let bestTime = targetTime;
  let bestDelta = toleranceSeconds;

  for (const seg of segments) {
    const candidate = edge === 'start' ? seg.start : seg.end;
    const delta = Math.abs(candidate - targetTime);
    if (delta <= bestDelta) {
      bestDelta = delta;
      bestTime = candidate;
    }
  }
  return bestTime;
}

export function selectOptimalClips(params: {
  candidates: AiCandidateClip[];
  transcriptSegments: TranscriptSegment[];
  videoDurationSeconds: number;
  targetClipDurationSeconds: number;
  requestedClipCount: ClipCountOption;
  minScoreThreshold?: number;
  maxClipCap?: number;
}): SelectedClipCandidate[] {
  const {
    candidates,
    transcriptSegments,
    videoDurationSeconds,
    targetClipDurationSeconds,
    requestedClipCount,
    minScoreThreshold = 45,
    maxClipCap = 15,
  } = params;

  if (!Number.isFinite(videoDurationSeconds) || videoDurationSeconds <= 1) {
    return [];
  }

  const minAllowedDuration = Math.min(5, Math.max(2, videoDurationSeconds * 0.5));
  const maxAllowedDuration = Math.min(
    600,
    Math.max(targetClipDurationSeconds * 1.6, targetClipDurationSeconds + 15)
  );
  const snapTolerance = Math.min(6, Math.max(2, targetClipDurationSeconds * 0.15));

  const normalized: SelectedClipCandidate[] = [];

  for (const item of candidates) {
    if (
      !Number.isFinite(item.startSeconds) ||
      !Number.isFinite(item.endSeconds) ||
      !Number.isFinite(item.score)
    ) {
      continue;
    }

    let start = Math.max(0, Math.min(item.startSeconds, videoDurationSeconds));
    let end = Math.max(0, Math.min(item.endSeconds, videoDurationSeconds));
    if (end <= start) continue;

    // Snap boundaries to nearby complete transcript sentences when available
    const snappedStart = snapBoundaryToTranscript(start, 'start', transcriptSegments, snapTolerance);
    const snappedEnd = snapBoundaryToTranscript(end, 'end', transcriptSegments, snapTolerance);

    if (snappedEnd > snappedStart) {
      const snappedLen = snappedEnd - snappedStart;
      if (snappedLen >= minAllowedDuration && snappedLen <= maxAllowedDuration) {
        start = snappedStart;
        end = snappedEnd;
      }
    }

    // Clamp overly long clips while keeping the opening hook intact
    if (end - start > maxAllowedDuration) {
      end = Math.min(videoDurationSeconds, start + targetClipDurationSeconds);
    }

    const durationSeconds = Number((end - start).toFixed(2));
    if (durationSeconds < minAllowedDuration) {
      continue;
    }

    const clampedScore = Math.max(0, Math.min(100, Math.round(item.score)));
    if (requestedClipCount === 'Let AI decide' && clampedScore < minScoreThreshold) {
      continue;
    }

    const cleanTitles = Array.isArray(item.suggestedTitles)
      ? item.suggestedTitles
          .map((t) => String(t).trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, 5)
      : undefined;

    const cleanHashtags = Array.isArray(item.hashtags)
      ? item.hashtags
          .map((tag) => {
            const cleaned = String(tag).trim().replace(/\s+/g, '');
            if (!cleaned) return '';
            return (cleaned.startsWith('#') ? cleaned : `#${cleaned}`).slice(0, 64);
          })
          .filter(Boolean)
          .slice(0, 12)
      : undefined;

    normalized.push({
      ...item,
      title: (item.title || 'Highlighted Moment').trim().slice(0, 160),
      hook: (item.hook || '').trim().slice(0, 400),
      reason: (item.reason || '').trim().slice(0, 1000),
      category: (item.category || 'Highlight').trim().slice(0, 80),
      description: (item.description || item.reason || item.hook || '').trim().slice(0, 1000),
      suggestedTitles: cleanTitles,
      hashtags: cleanHashtags,
      thumbnailText: item.thumbnailText ? String(item.thumbnailText).trim().slice(0, 120) : undefined,
      score: clampedScore,
      confidence: Math.max(0, Math.min(1, Number(item.confidence ?? 0.8))),
      startSeconds: Number(start.toFixed(2)),
      endSeconds: Number(end.toFixed(2)),
      durationSeconds,
    });
  }

  // Sort highest editorial score first
  normalized.sort((a, b) => b.score - a.score || b.confidence - a.confidence);

  // Deduplicate overlapping clips
  const selected: SelectedClipCandidate[] = [];
  const limit = resolveRequestedClipLimit(requestedClipCount, maxClipCap);

  for (const candidate of normalized) {
    if (selected.length >= limit) break;
    const hasHeavyOverlap = selected.some(
      (existing) =>
        computeOverlapRatio(
          candidate.startSeconds,
          candidate.endSeconds,
          existing.startSeconds,
          existing.endSeconds
        ) > 0.3
    );
    if (!hasHeavyOverlap) {
      selected.push(candidate);
    }
  }

  return selected;
}
