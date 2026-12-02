import React from 'react';
import { Download, FileText, Hash, Sparkles, X } from 'lucide-react';
import type { VideoClip } from '../types/models';
import { formatDuration } from '../utils/validation';

interface ClipPreviewModalProps {
  clip: VideoClip;
  projectName?: string;
  sourceVideoUrl?: string;
  onClose: () => void;
}

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

export const ClipPreviewModal: React.FC<ClipPreviewModalProps> = ({
  clip,
  projectName,
  sourceVideoUrl,
  onClose,
}) => {
  const durationSeconds = Math.max(0, Math.round(clip.endTime - clip.startTime));
  const isVertical = !clip.aspectRatio || clip.aspectRatio === '9:16 Vertical';
  const isRenderedClip =
    clip.renderStatus === 'rendered' ||
    (Boolean(clip.videoUrl) && Boolean(sourceVideoUrl) && clip.videoUrl !== sourceVideoUrl);

  const framingLabel =
    clip.framingMode === 'subject_tracked'
      ? 'Subject-tracked vertical framing'
      : clip.framingMode === 'manual'
        ? 'Manual editor crop'
        : 'Center-crop framing';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clip-preview-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#121626] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="min-w-0">
            <p className="text-xs text-[#38BDF8]">{projectName || 'Generated Short Clip'}</p>
            <h2
              id="clip-preview-title"
              className="truncate font-display text-lg font-semibold text-[#F8FAFC]"
            >
              {clip.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close clip preview"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 overflow-y-auto p-6 md:grid-cols-12">
          {/* Video Player */}
          <div className="flex items-center justify-center rounded-xl bg-[#0B0D17] p-4 md:col-span-6">
            <div
              className={`w-full overflow-hidden rounded-lg border border-white/10 bg-black ${
                isVertical
                  ? 'aspect-[9/16] max-w-[290px]'
                  : clip.aspectRatio === '1:1 Square'
                    ? 'aspect-square max-w-[360px]'
                    : 'aspect-video'
              }`}
            >
              <video
                key={clip.videoUrl}
                src={clip.videoUrl}
                poster={clip.thumbnailUrl || undefined}
                controls
                playsInline
                autoPlay
                className="h-full w-full object-contain"
              >
                {clip.subtitleVttUrl && (
                  <track
                    kind="subtitles"
                    src={clip.subtitleVttUrl}
                    label="Captions"
                    default
                  />
                )}
              </video>
            </div>
          </div>

          {/* Editorial Metadata & Download Actions */}
          <div className="flex flex-col justify-between space-y-5 md:col-span-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <span className="text-xs text-[#94A3B8]">Estimated Editorial Score</span>
                  <p className="font-mono-tabular text-2xl font-bold text-[#F8FAFC]">
                    {clip.score}
                    <span className="text-sm font-normal text-[#94A3B8]"> / 100</span>
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-xs text-[#94A3B8]">Clip Window</span>
                  <p className="font-mono-tabular text-sm font-semibold text-[#38BDF8]">
                    {formatDuration(clip.startTime)} – {formatDuration(clip.endTime)} ({durationSeconds}s)
                  </p>
                </div>
              </div>

              {clip.hook && (
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                    <Sparkles className="h-3.5 w-3.5 text-[#8B5CF6]" />
                    Opening Hook
                  </p>
                  <p className="mt-1 text-sm font-medium text-[#F8FAFC]">{clip.hook}</p>
                </div>
              )}

              <div>
                <p className="text-xs font-medium text-[#94A3B8]">Why AI Selected This Moment</p>
                <p className="mt-1 text-xs leading-relaxed text-[#F8FAFC]/90">
                  {clip.reason || clip.description || 'Complete standalone short-form segment.'}
                </p>
              </div>

              {clip.thumbnailText && (
                <div className="rounded-lg border border-white/10 bg-[#0B0D17] px-3 py-2 text-xs">
                  <span className="text-[#94A3B8]">Thumbnail Overlay Idea: </span>
                  <span className="font-semibold text-[#38BDF8]">{clip.thumbnailText}</span>
                </div>
              )}

              {clip.hashtags && clip.hashtags.length > 0 && (
                <div className="flex items-start gap-1.5 text-xs text-[#38BDF8]">
                  <Hash className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{clip.hashtags.join(' ')}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-lg border border-white/10 bg-[#0B0D17] p-3.5 text-xs">
                <div>
                  <p className="text-[#94A3B8]">Format</p>
                  <p className="mt-0.5 font-mono-tabular font-medium text-[#F8FAFC]">
                    {clip.width || 1080}×{clip.height || 1920} · {clip.fps || 30} FPS MP4
                  </p>
                </div>
                <div>
                  <p className="text-[#94A3B8]">Framing</p>
                  <p className="mt-0.5 font-medium text-[#F8FAFC]">{framingLabel}</p>
                </div>
                <div>
                  <p className="text-[#94A3B8]">Captions</p>
                  <p className="mt-0.5 font-medium text-[#F8FAFC]">
                    {clip.captionsEnabled === false
                      ? 'Disabled'
                      : clip.captionStyle || 'Minimal White'}
                  </p>
                </div>
                <div>
                  <p className="text-[#94A3B8]">Category</p>
                  <p className="mt-0.5 font-medium text-[#F8FAFC]">
                    {clip.category || 'Highlight'}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 border-t border-white/10 pt-4">
              {isRenderedClip && clip.videoUrl ? (
                <a
                  href={buildDownloadHref(clip.videoUrl)}
                  download={`${clip.clipId}.mp4`}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  Download Clip (MP4)
                </a>
              ) : (
                <span className="inline-flex flex-1 items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17] px-4 py-2.5 text-xs text-[#94A3B8]">
                  Segment pending FFmpeg render in Editor
                </span>
              )}

              {isRenderedClip && clip.subtitleSrtUrl && (
                <a
                  href={buildDownloadHref(clip.subtitleSrtUrl)}
                  download={`${clip.clipId}.srt`}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0B0D17] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/60 whitespace-nowrap"
                >
                  <FileText className="h-4 w-4 text-[#38BDF8]" />
                  Download SRT
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
