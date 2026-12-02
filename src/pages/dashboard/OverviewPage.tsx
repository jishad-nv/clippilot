import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Film,
  FolderKanban,
  HardDrive,
  Play,
  Plus,
  Scissors,
  Upload,
  Video,
} from 'lucide-react';
import { ClipPreviewModal } from '../../components/ClipPreviewModal';
import { ProcessingStatusPanel } from '../../components/ProcessingStatusPanel';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { VideoClip } from '../../types/models';
import { formatDuration, formatFileSize, isActiveJobStatus } from '../../utils/validation';

export const OverviewPage: React.FC = () => {
  const { projects, clips, jobs, backendJobs, loadingData, uploadConfig, retryJob, cancelJob } =
    useWorkspace();
  const [previewClip, setPreviewClip] = useState<VideoClip | null>(null);

  const totalStorageBytes = projects.reduce((sum, p) => sum + (p.fileSize || 0), 0);
  const activeJobsCount = jobs.filter((j) => isActiveJobStatus(j.status)).length;
  const activeBackendJob = backendJobs.find((j) => isActiveJobStatus(j.status)) || null;

  const recentProjects = projects.slice(0, 4);
  const recentClips = clips.slice(0, 4);
  const projectMap = new Map(projects.map((p) => [p.projectId, p]));

  const metrics = [
    {
      label: 'Total Projects',
      value: String(projects.length),
      sub: 'Created in workspace',
      icon: FolderKanban,
    },
    {
      label: 'Videos Uploaded',
      value: String(projects.filter((p) => Boolean(p.originalVideoUrl)).length),
      sub: 'Stored in cloud storage',
      icon: Video,
    },
    {
      label: 'Clips Generated',
      value: String(clips.length),
      sub: 'Ranked short clips',
      icon: Film,
    },
    {
      label: 'Processing Jobs',
      value: String(activeJobsCount),
      sub: 'Queued or active',
      icon: Clock,
    },
    {
      label: 'Storage Used',
      value: formatFileSize(totalStorageBytes),
      sub: uploadConfig ? `Max ${uploadConfig.maxUploadSizeMb} MB/file` : 'Cloud storage',
      icon: HardDrive,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Workspace Overview
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Monitor uploaded source videos, live AI clipping jobs, and rendered short clips.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/dashboard/history"
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#121626] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-[#38BDF8]/60 whitespace-nowrap shrink-0"
          >
            <Clock className="h-4 w-4 text-[#38BDF8]" />
            Processing History
          </Link>
          <Link
            to="/dashboard/new"
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-5 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4" />
            Upload Video
          </Link>
        </div>
      </div>

      {/* Live Active Job Banner */}
      {activeBackendJob && (
        <ProcessingStatusPanel
          job={activeBackendJob}
          onRetry={retryJob}
          onCancel={cancelJob}
        />
      )}

      {/* 5 Overview Metric Cards */}
      <section aria-label="Workspace metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.label}
              className="rounded-xl border border-white/10 bg-[#121626] p-5"
            >
              <div className="flex items-center justify-between text-[#94A3B8]">
                <span className="text-xs font-medium">{metric.label}</span>
                <Icon className="h-4 w-4 text-[#38BDF8]" />
              </div>
              <p className="mt-3 font-mono-tabular text-2xl font-bold text-[#F8FAFC]">
                {loadingData ? '—' : metric.value}
              </p>
              <p className="mt-1 text-xs text-[#94A3B8]">{metric.sub}</p>
            </div>
          );
        })}
      </section>

      {/* Getting Started Checklist */}
      <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
              Getting Started
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Turn any long-form video into ready-to-publish short-form clips in three steps.
            </p>
          </div>
          <Link
            to="/dashboard/new"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#38BDF8] hover:underline whitespace-nowrap"
          >
            Start New Project
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <CheckCircle2
                className={`h-4 w-4 ${projects.length > 0 ? 'text-emerald-400' : 'text-[#94A3B8]'}`}
              />
              <span>1. Upload Source Video</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
              Upload MP4, MOV, WEBM, or M4V footage directly to cloud storage using resumable
              streaming.
            </p>
          </div>

          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <CheckCircle2
                className={`h-4 w-4 ${jobs.length > 0 ? 'text-emerald-400' : 'text-[#94A3B8]'}`}
              />
              <span>2. AI Highlight Detection</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
              Gemini transcribes speech, scores engaging moments, and FFmpeg cuts, crops, and
              captions each short clip.
            </p>
          </div>

          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <Scissors className="h-4 w-4 text-[#38BDF8]" />
              <span>3. Refine & Export</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
              Preview finished clips, fine-tune horizontal crop or caption styles in the Editor, and
              download MP4 + SRT files.
            </p>
          </div>
        </div>
      </section>

      {/* Recent Projects & Recent Clips */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Projects */}
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">Recent Projects</h2>
            <Link
              to="/dashboard/projects"
              className="text-xs font-medium text-[#38BDF8] hover:underline"
            >
              View All
            </Link>
          </div>

          {loadingData ? (
            <div className="mt-4 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-lg bg-[#0B0D17]" />
              ))}
            </div>
          ) : recentProjects.length === 0 ? (
            <div className="mt-6 flex flex-col items-center justify-center rounded-lg border border-dashed border-white/15 bg-[#0B0D17] px-6 py-10 text-center">
              <FolderKanban className="h-8 w-8 text-[#94A3B8]" />
              <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">No projects yet</p>
              <p className="mt-1 max-w-xs text-xs text-[#94A3B8]">
                Upload your first podcast, interview, or long-form video to start building your
                library.
              </p>
              <Link
                to="/dashboard/new"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
              >
                <Plus className="h-3.5 w-3.5" />
                New Project
              </Link>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-white/10">
              {recentProjects.map((project) => (
                <div key={project.projectId} className="flex items-center justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                      {project.projectName}
                    </p>
                    <p className="mt-1 text-xs text-[#94A3B8]">
                      <span>{project.videoType}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{project.targetPlatform}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">{formatDuration(project.duration)}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">{formatFileSize(project.fileSize)}</span>
                    </p>
                  </div>
                  <Link
                    to={`/dashboard/editor?projectId=${encodeURIComponent(project.projectId)}`}
                    className="rounded-lg border border-white/10 bg-[#0B0D17] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:border-[#8B5CF6]/60 whitespace-nowrap shrink-0"
                  >
                    Open
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Clips */}
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">Recent Clips</h2>
            <Link
              to="/dashboard/clips"
              className="text-xs font-medium text-[#38BDF8] hover:underline"
            >
              View All
            </Link>
          </div>

          {loadingData ? (
            <div className="mt-4 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-lg bg-[#0B0D17]" />
              ))}
            </div>
          ) : recentClips.length === 0 ? (
            <div className="mt-6 flex flex-col items-center justify-center rounded-lg border border-dashed border-white/15 bg-[#0B0D17] px-6 py-10 text-center">
              <Film className="h-8 w-8 text-[#94A3B8]" />
              <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">No clips generated yet</p>
              <p className="mt-1 max-w-xs text-xs text-[#94A3B8]">
                Clips appear here automatically once AI analysis completes or when you save manual
                ranges in the Clip Editor.
              </p>
              <Link
                to="/dashboard/new"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#121626] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-white/30"
              >
                Analyze Video
              </Link>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-white/10">
              {recentClips.map((clip) => (
                <div key={clip.clipId} className="flex items-center justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#F8FAFC]">{clip.title}</p>
                    <p className="mt-1 font-mono-tabular text-xs text-[#94A3B8]">
                      {formatDuration(clip.startTime)} – {formatDuration(clip.endTime)}
                      {clip.score > 0 ? ` · Score ${clip.score}/100` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewClip(clip)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer whitespace-nowrap"
                    >
                      <Play className="h-3 w-3" />
                      Preview
                    </button>
                    <Link
                      to={`/dashboard/editor?projectId=${encodeURIComponent(clip.projectId)}&clipId=${encodeURIComponent(clip.clipId)}`}
                      className="rounded-lg border border-white/10 bg-[#0B0D17] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:border-[#38BDF8]/60 whitespace-nowrap"
                    >
                      Edit
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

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
