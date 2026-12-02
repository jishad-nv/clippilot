import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Film,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import {
  EXPORT_PRESETS,
  EXPORT_QUALITIES,
  type CaptionStyle,
  type CaptionStyleConfig,
  type ExportPreset,
  type ExportQuality,
  type SubtitleCue,
  type VideoClip,
  type VideoProject,
} from '../../types/models';
import { resolveExportSpec } from '../../utils/subtitleHelpers';

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

interface ExportPanelProps {
  project: VideoProject;
  clip: VideoClip | null;
  clipTitle: string;
  startTime: number;
  endTime: number;
  cropXOffset: number;
  captionsEnabled: boolean;
  captionStyle: CaptionStyle;
  captionConfig: CaptionStyleConfig;
  customCues: SubtitleCue[];
  defaultPreset?: ExportPreset;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  project,
  clip,
  clipTitle,
  startTime,
  endTime,
  cropXOffset,
  captionsEnabled,
  captionStyle,
  captionConfig,
  customCues,
  defaultPreset = 'YouTube Shorts',
}) => {
  const { exportsList, startExport, retryExport } = useWorkspace();
  const { showToast } = useToast();

  const [preset, setPreset] = useState<ExportPreset>(defaultPreset);
  const [quality, setQuality] = useState<ExportQuality>('High Quality');
  const [withCaptions, setWithCaptions] = useState<boolean>(captionsEnabled);
  const [customCrf, setCustomCrf] = useState<number>(20);
  const [customFps, setCustomFps] = useState<number>(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spec = resolveExportSpec({
    preset,
    quality,
    sourceWidth: project.videoWidth || 1920,
    sourceHeight: project.videoHeight || 1080,
    customCrf,
    customFps,
  });

  const clipExports = exportsList.filter((exp) =>
    clip ? exp.clipId === clip.clipId : exp.projectId === project.projectId
  );

  const handleStartExport = async () => {
    if (!clip) {
      setError('Save or select a clip segment first before starting an export.');
      return;
    }
    if (endTime <= startTime) {
      setError('End time must be greater than start time.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await startExport({
        projectId: project.projectId,
        clipId: clip.clipId,
        clipTitle: clipTitle.trim() || clip.title,
        originalFileName: project.originalFileName,
        originalVideoUrl: project.originalVideoUrl,
        storagePath: project.storagePath,
        storageProvider: project.storageProvider,
        startTime,
        endTime,
        cropXOffset,
        preset,
        quality,
        captionsEnabled: withCaptions,
        captionStyle,
        captionConfig,
        customCues,
        sourceWidth: project.videoWidth,
        sourceHeight: project.videoHeight,
        customCrf: quality === 'Custom Settings' ? customCrf : undefined,
        customFps: quality === 'Custom Settings' ? customFps : undefined,
      });

      showToast({
        variant: 'info',
        title: 'Export Queued',
        message: `${preset} (${spec.width}×${spec.height}) queued in background FFmpeg worker.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start export.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Platform Preset */}
      <div>
        <span className="block text-xs font-semibold text-[#F8FAFC]">Export Platform Format</span>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {EXPORT_PRESETS.map((p) => {
            const pSpec = resolveExportSpec({
              preset: p,
              quality,
              sourceWidth: project.videoWidth || 1920,
              sourceHeight: project.videoHeight || 1080,
            });
            const active = preset === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#8B5CF6] bg-[#8B5CF6]/15'
                    : 'border-white/10 bg-[#0B0D17] hover:border-white/25'
                }`}
              >
                <p className="text-xs font-semibold text-[#F8FAFC]">{p}</p>
                <p className="mt-0.5 font-mono-tabular text-[11px] text-[#38BDF8]">
                  {pSpec.width}×{pSpec.height} · {pSpec.aspectRatio.split(' ')[0]}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Captions Option */}
      <div>
        <span className="block text-xs font-semibold text-[#F8FAFC]">Caption Burn-in</span>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => setWithCaptions(true)}
            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
              withCaptions
                ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                : 'border-white/15 bg-[#0B0D17] text-[#94A3B8]'
            }`}
          >
            With Captions
          </button>
          <button
            type="button"
            onClick={() => setWithCaptions(false)}
            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
              !withCaptions
                ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                : 'border-white/15 bg-[#0B0D17] text-[#94A3B8]'
            }`}
          >
            Clean (No Captions)
          </button>
        </div>
      </div>

      {/* Quality Selector */}
      <div>
        <label htmlFor="export-quality" className="block text-xs font-semibold text-[#F8FAFC]">
          Encoding Quality
        </label>
        <select
          id="export-quality"
          value={quality}
          onChange={(e) => setQuality(e.target.value as ExportQuality)}
          className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
        >
          {EXPORT_QUALITIES.map((q) => (
            <option key={q} value={q}>
              {q}
            </option>
          ))}
        </select>

        {quality === 'Custom Settings' && (
          <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg border border-white/10 bg-[#0B0D17] p-3">
            <div>
              <div className="flex justify-between text-[11px] text-[#94A3B8]">
                <label htmlFor="export-custom-crf">CRF Quality</label>
                <span className="font-mono-tabular text-[#38BDF8]">{customCrf}</span>
              </div>
              <input
                id="export-custom-crf"
                type="range"
                min={14}
                max={32}
                step={1}
                value={customCrf}
                onChange={(e) => setCustomCrf(Number(e.target.value))}
                className="mt-1.5 w-full accent-[#8B5CF6]"
              />
            </div>

            <div>
              <label htmlFor="export-custom-fps" className="block text-[11px] text-[#94A3B8]">
                Frame Rate
              </label>
              <select
                id="export-custom-fps"
                value={customFps}
                onChange={(e) => setCustomFps(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-white/15 bg-[#121626] px-2.5 py-1.5 font-mono-tabular text-xs text-[#F8FAFC]"
              >
                <option value={24}>24 FPS</option>
                <option value={30}>30 FPS</option>
                <option value={60}>60 FPS</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Spec Readout */}
      <div className="rounded-lg border border-white/10 bg-[#0B0D17] px-3.5 py-2.5 text-xs text-[#94A3B8]">
        Output Spec:{' '}
        <span className="font-mono-tabular text-[#F8FAFC]">
          {spec.width}×{spec.height} · {spec.fps} FPS · CRF {spec.crf} · H.264/AAC MP4
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="button"
        disabled={submitting || !clip}
        onClick={() => void handleStartExport()}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Film className="h-4 w-4" />}
        {clip ? 'Export Video (Async Worker)' : 'Select or Save a Clip to Export'}
      </button>

      {/* Export History for Clip */}
      <div className="border-t border-white/10 pt-4 space-y-2.5">
        <p className="text-xs font-semibold text-[#F8FAFC]">
          Export Queue & History ({clipExports.length})
        </p>

        {clipExports.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">
            No preset exports queued for this clip yet.
          </p>
        ) : (
          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {clipExports.map((exp) => {
              const isCompleted = exp.status === 'Completed' && Boolean(exp.videoUrl);
              const isFailed = exp.status === 'Failed';
              const isActive = !isCompleted && !isFailed;

              return (
                <div
                  key={exp.exportId}
                  className="rounded-lg border border-white/10 bg-[#0B0D17] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#F8FAFC]">
                        {exp.preset} · {exp.quality}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-[#94A3B8]">
                        {exp.width}×{exp.height} · {exp.captionsEnabled ? 'Captions On' : 'Clean'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-[11px] font-semibold ${
                        isCompleted
                          ? 'text-emerald-400'
                          : isFailed
                            ? 'text-rose-400'
                            : 'text-[#38BDF8]'
                      }`}
                    >
                      {exp.status}
                    </span>
                  </div>

                  {isActive && (
                    <div>
                      <div className="flex justify-between text-[11px] text-[#94A3B8]">
                        <span>{exp.stageMessage}</span>
                        <span className="font-mono-tabular text-[#38BDF8]">{exp.progress}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#121626]">
                        <div
                          className="h-full bg-[#8B5CF6] transition-all duration-200"
                          style={{ width: `${exp.progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {isFailed && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] text-rose-300">
                        {exp.errorMessage || 'Export failed.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void retryExport(exp.exportId)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/15 bg-[#121626] px-2.5 py-1 text-[11px] font-semibold text-[#F8FAFC] hover:border-[#8B5CF6] cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Retry
                      </button>
                    </div>
                  )}

                  {isCompleted && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Ready
                      </span>
                      <div className="flex items-center gap-2">
                        {exp.subtitleSrtUrl && (
                          <a
                            href={buildDownloadHref(exp.subtitleSrtUrl)}
                            download={`${exp.exportId}.srt`}
                            className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#121626] px-2.5 py-1 text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]"
                          >
                            <FileText className="h-3 w-3" />
                            SRT
                          </a>
                        )}
                        <a
                          href={buildDownloadHref(exp.videoUrl)}
                          download={`${exp.exportId}.mp4`}
                          className="inline-flex items-center gap-1 rounded bg-[#8B5CF6] px-2.5 py-1 text-[11px] font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
                        >
                          <Download className="h-3 w-3" />
                          Download MP4
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
