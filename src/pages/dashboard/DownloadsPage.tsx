import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  ExternalLink,
  FileText,
  FileVideo,
  Film,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { ClipPreviewModal } from '../../components/ClipPreviewModal';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { VideoClip } from '../../types/models';
import { formatDuration, formatFileSize } from '../../utils/validation';

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

export const DownloadsPage: React.FC = () => {
  const { projects, clips, exportsList, loadingData, retryExport } = useWorkspace();
  const [previewClip, setPreviewClip] = useState<VideoClip | null>(null);

  const projectMap = new Map(projects.map((p) => [p.projectId, p]));
  const renderedClips = clips.filter((clip) => {
    const parent = projectMap.get(clip.projectId);
    return (
      clip.renderStatus === 'rendered' ||
      (Boolean(clip.videoUrl) && clip.videoUrl !== parent?.originalVideoUrl)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
          Downloads
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Download exported format presets, rendered short-form MP4 clips, subtitle files, and source videos.
        </p>
      </div>

      {loadingData ? (
        <div className="h-48 animate-pulse rounded-xl bg-[#121626]" />
      ) : projects.length === 0 && clips.length === 0 && exportsList.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#121626] px-6 py-16 text-center">
          <Download className="h-10 w-10 text-[#94A3B8]" />
          <p className="mt-4 text-base font-semibold text-[#F8FAFC]">Nothing to download yet</p>
          <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
            Completed exports, rendered short clips, and source files will appear here for download.
          </p>
          <Link
            to="/dashboard/new"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
          >
            <Upload className="h-4 w-4" />
            Upload Video
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Format Exports Queue & Downloads */}
          {exportsList.length > 0 && (
            <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Custom Preset Exports ({exportsList.length})
              </h2>
              <div className="mt-4 divide-y divide-white/10">
                {exportsList.map((exp) => {
                  const isCompleted = exp.status === 'Completed' && Boolean(exp.videoUrl);
                  const isFailed = exp.status === 'Failed';
                  return (
                    <div
                      key={exp.exportId}
                      className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                          {exp.clipTitle} — {exp.preset}
                        </p>
                        <p className="mt-0.5 font-mono-tabular text-xs text-[#94A3B8]">
                          {exp.width}×{exp.height} · {exp.fps} FPS · {exp.quality} ·{' '}
                          {exp.captionsEnabled ? 'With Captions' : 'Clean'}
                        </p>
                        {isFailed && exp.errorMessage && (
                          <p className="mt-1 text-xs text-rose-300">{exp.errorMessage}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isFailed && (
                          <button
                            type="button"
                            onClick={() => void retryExport(exp.exportId)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#8B5CF6] cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Retry Export
                          </button>
                        )}

                        {!isCompleted && !isFailed && (
                          <span className="font-mono-tabular text-xs text-[#38BDF8]">
                            {exp.status} ({exp.progress}%)
                          </span>
                        )}

                        {isCompleted && exp.subtitleSrtUrl && (
                          <a
                            href={buildDownloadHref(exp.subtitleSrtUrl)}
                            download={`${exp.exportId}.srt`}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC]"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            SRT
                          </a>
                        )}

                        {isCompleted && (
                          <a
                            href={buildDownloadHref(exp.videoUrl)}
                            download={`${exp.exportId}.mp4`}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download MP4
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Rendered Short Clips */}
          <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Rendered Short Clips ({renderedClips.length})
            </h2>
            {renderedClips.length === 0 ? (
              <p className="mt-3 text-xs text-[#94A3B8]">
                No rendered MP4 clips yet. Run &ldquo;Analyze My Video&rdquo; on a project or re-render a clip in the Editor.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-white/10">
                {renderedClips.map((clip) => {
                  const parent = projectMap.get(clip.projectId);
                  const dur = Math.max(0, Math.round(clip.endTime - clip.startTime));
                  return (
                    <div
                      key={clip.clipId}
                      className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Film className="h-5 w-5 shrink-0 text-[#8B5CF6]" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                            {clip.title}
                          </p>
                          <p className="mt-0.5 font-mono-tabular text-xs text-[#94A3B8]">
                            {parent?.projectName || 'Project'} · {dur}s ·{' '}
                            {clip.width || 1080}×{clip.height || 1920} · {clip.fps || 30} FPS
                            {clip.score > 0 ? ` · Score ${clip.score}/100` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewClip(clip)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#8B5CF6]/60 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 text-[#8B5CF6]" />
                          Preview
                        </button>

                        {clip.subtitleSrtUrl && (
                          <a
                            href={buildDownloadHref(clip.subtitleSrtUrl)}
                            download={`${clip.clipId}.srt`}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC]"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            SRT
                          </a>
                        )}

                        <a
                          href={buildDownloadHref(clip.videoUrl)}
                          download={`${clip.clipId}.mp4`}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download MP4
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Uploaded Source Files & Transcripts */}
          <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Source Videos & Transcripts ({projects.length})
            </h2>
            <div className="mt-4 divide-y divide-white/10">
              {projects.map((project) => (
                <div
                  key={project.projectId}
                  className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <FileVideo className="h-5 w-5 shrink-0 text-[#38BDF8]" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                        {project.originalFileName}
                      </p>
                      <p className="mt-0.5 font-mono-tabular text-xs text-[#94A3B8]">
                        {formatFileSize(project.fileSize)} · {formatDuration(project.duration)} ·{' '}
                        {project.storageProvider === 'gcs' ? 'GCS' : 'Firebase Storage'}
                        {project.detectedLanguage ? ` · ${project.detectedLanguage}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {project.transcriptUrl && (
                      <a
                        href={buildDownloadHref(project.transcriptUrl)}
                        download={`${project.projectId}-transcript.json`}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC]"
                      >
                        <FileText className="h-3.5 w-3.5 text-[#38BDF8]" />
                        Transcript JSON
                      </a>
                    )}

                    {project.originalVideoUrl ? (
                      <a
                        href={project.originalVideoUrl}
                        download={project.originalFileName}
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/60 whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[#38BDF8]" />
                        Download Source
                      </a>
                    ) : (
                      <span className="text-xs text-[#94A3B8]">URL unavailable</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {previewClip && (
        <ClipPreviewModal
          clip={previewClip}
          projectName={projectMap.get(previewClip.projectId)?.projectName}
          sourceVideoUrl={projectMap.get(previewClip.projectId)?.originalVideoUrl}
          onClose={() => setPreviewClip(null)}
        />
      )}
    </div>
  );
};
