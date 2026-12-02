import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileVideo,
  History,
  Loader2,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { formatDuration, formatFileSize, isActiveJobStatus } from '../../utils/validation';

type HistoryCategory = 'all' | 'uploads' | 'analysis' | 'exports' | 'failed' | 'completed';

interface HistoryEventRow {
  id: string;
  kind: 'upload' | 'analysis' | 'export';
  projectId: string;
  projectName: string;
  title: string;
  status: string;
  timestampMs: number;
  timestampLabel: string;
  detail: string;
  errorMessage?: string;
  canRetryJobId?: string;
  canRetryExportId?: string;
  downloadUrl?: string;
  progress?: number;
}

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function formatTimestamp(ms: number): string {
  if (!ms) return 'Recent';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

export const HistoryPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { projects, jobs, backendJobs, exportsList, loadingData, retryJob, retryExport } =
    useWorkspace();
  const { showToast } = useToast();

  const [category, setCategory] = useState<HistoryCategory>('all');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const projectFilter = searchParams.get('projectId') || 'all';

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.projectId, p])),
    [projects]
  );

  const rows = useMemo<HistoryEventRow[]>(() => {
    const list: HistoryEventRow[] = [];

    for (const p of projects) {
      const ms = toMillis(p.createdAt);
      list.push({
        id: `upload_${p.projectId}`,
        kind: 'upload',
        projectId: p.projectId,
        projectName: p.projectName,
        title: `Video Uploaded · ${p.originalFileName}`,
        status: p.originalVideoUrl ? 'Completed' : 'Uploaded',
        timestampMs: ms,
        timestampLabel: formatTimestamp(ms),
        detail: `${formatFileSize(p.fileSize)} · ${formatDuration(p.duration)} · ${p.targetPlatform} · ${p.aspectRatio}`,
      });
    }

    const mergedJobs = new Map<string, HistoryEventRow>();
    for (const j of jobs) {
      const ms = toMillis(j.updatedAt) || toMillis(j.createdAt);
      const proj = projectMap.get(j.projectId);
      const isFailed = j.status === 'Failed' || j.status === 'failed';
      mergedJobs.set(j.jobId, {
        id: `job_${j.jobId}`,
        kind: 'analysis',
        projectId: j.projectId,
        projectName: proj?.projectName || 'Video Project',
        title: `AI Analysis & Clipping${j.geminiModel ? ` (${j.geminiModel})` : ''}`,
        status: j.status,
        timestampMs: ms,
        timestampLabel: formatTimestamp(ms),
        detail: j.stageMessage || `${j.clipsGeneratedCount || 0} clips processed`,
        errorMessage: isFailed ? j.errorMessage || 'Analysis failed.' : undefined,
        progress: j.progress,
      });
    }

    for (const bj of backendJobs) {
      const ms = Date.parse(bj.updatedAtIso || bj.createdAtIso) || 0;
      const proj = projectMap.get(bj.projectId);
      const isFailed = bj.status === 'Failed' || bj.status === 'failed';
      mergedJobs.set(bj.jobId, {
        id: `job_${bj.jobId}`,
        kind: 'analysis',
        projectId: bj.projectId,
        projectName: proj?.projectName || 'Video Project',
        title: `AI Analysis & Clipping (${bj.geminiModel})`,
        status: bj.status,
        timestampMs: ms,
        timestampLabel: formatTimestamp(ms),
        detail:
          bj.stageMessage ||
          `${bj.clipsGeneratedCount} clip${bj.clipsGeneratedCount === 1 ? '' : 's'} generated`,
        errorMessage: isFailed ? bj.errorMessage || 'Analysis failed.' : undefined,
        canRetryJobId: isFailed ? bj.jobId : undefined,
        progress: bj.progress,
      });
    }

    for (const row of mergedJobs.values()) {
      list.push(row);
    }

    for (const exp of exportsList) {
      const ms = Date.parse(exp.updatedAtIso || exp.createdAtIso) || 0;
      const proj = projectMap.get(exp.projectId);
      const isFailed = exp.status === 'Failed';
      list.push({
        id: `exp_${exp.exportId}`,
        kind: 'export',
        projectId: exp.projectId,
        projectName: proj?.projectName || 'Video Project',
        title: `Export · ${exp.clipTitle} (${exp.preset})`,
        status: exp.status,
        timestampMs: ms,
        timestampLabel: formatTimestamp(ms),
        detail: `${exp.width}×${exp.height} · ${exp.fps} FPS · ${exp.quality}${exp.captionsEnabled ? ` · ${exp.captionStyle}` : ' · Clean'}`,
        errorMessage: isFailed ? exp.errorMessage || 'Export failed.' : undefined,
        canRetryExportId: isFailed ? exp.exportId : undefined,
        downloadUrl: exp.status === 'Completed' ? exp.videoUrl : undefined,
        progress: exp.progress,
      });
    }

    return list.sort((a, b) => b.timestampMs - a.timestampMs);
  }, [projects, jobs, backendJobs, exportsList, projectMap]);

  const filtered = rows.filter((row) => {
    if (projectFilter !== 'all' && row.projectId !== projectFilter) return false;
    const statusLower = row.status.toLowerCase();
    if (category === 'uploads') return row.kind === 'upload';
    if (category === 'analysis') return row.kind === 'analysis';
    if (category === 'exports') return row.kind === 'export';
    if (category === 'failed') return statusLower === 'failed' || statusLower === 'cancelled';
    if (category === 'completed') return statusLower === 'completed';
    return true;
  });

  const handleRetryAnalysis = async (jobId: string) => {
    setRetryingId(jobId);
    try {
      await retryJob(jobId);
      showToast({
        variant: 'success',
        title: 'Analysis Re-queued',
        message: 'Background worker resumed processing this job.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Retry Failed',
        message: err instanceof Error ? err.message : 'Unable to retry analysis job.',
      });
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryExport = async (exportId: string) => {
    setRetryingId(exportId);
    try {
      await retryExport(exportId);
      showToast({
        variant: 'success',
        title: 'Export Re-queued',
        message: 'FFmpeg export worker started rendering again.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Export Retry Failed',
        message: err instanceof Error ? err.message : 'Unable to retry export.',
      });
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Processing History
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Chronological log of video uploads, Gemini AI clipping jobs, exports, failures, and retries.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="history-project-filter" className="text-xs text-[#94A3B8]">
            Project:
          </label>
          <select
            id="history-project-filter"
            value={projectFilter}
            onChange={(e) => {
              const val = e.target.value;
              setSearchParams(val === 'all' ? {} : { projectId: val });
            }}
            className="min-h-[40px] rounded-lg border border-white/15 bg-[#121626] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                {p.projectName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-[#121626] p-1.5">
        {(
          [
            { id: 'all', label: 'All Events' },
            { id: 'uploads', label: 'Uploads' },
            { id: 'analysis', label: 'AI Analysis' },
            { id: 'exports', label: 'Exports' },
            { id: 'completed', label: 'Successful' },
            { id: 'failed', label: 'Failed / Cancelled' },
          ] as Array<{ id: HistoryCategory; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategory(tab.id)}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              category === tab.id
                ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loadingData ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-[#121626]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#121626] px-6 py-16 text-center">
          <History className="h-10 w-10 text-[#94A3B8]" />
          <p className="mt-4 text-base font-semibold text-[#F8FAFC]">No history events match this view</p>
          <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
            Upload a video, run AI clipping, or render a clip export to track real job execution here.
          </p>
          <Link
            to="/dashboard/new"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
          >
            <Upload className="h-4 w-4" />
            New Video Project
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#121626]">
          {filtered.map((row) => {
            const statusLower = row.status.toLowerCase();
            const isFailed = statusLower === 'failed' || statusLower === 'cancelled';
            const isComplete = statusLower === 'completed';
            const isActive = isActiveJobStatus(row.status);
            const KindIcon =
              row.kind === 'upload'
                ? FileVideo
                : row.kind === 'analysis'
                  ? Sparkles
                  : Download;

            return (
              <div
                key={row.id}
                className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17]">
                    <KindIcon className="h-4 w-4 text-[#38BDF8]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-[#F8FAFC]">{row.title}</p>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-medium ${
                          isFailed
                            ? 'text-rose-400'
                            : isComplete
                              ? 'text-emerald-400'
                              : 'text-[#38BDF8]'
                        }`}
                      >
                        {isComplete && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {isFailed && <AlertTriangle className="h-3.5 w-3.5" />}
                        {isActive && <Clock className="h-3.5 w-3.5" />}
                        {row.status}
                        {isActive && typeof row.progress === 'number' ? ` (${row.progress}%)` : ''}
                      </span>
                    </div>

                    <p className="mt-1 text-xs text-[#94A3B8]">
                      <span>{row.projectName}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">{row.timestampLabel}</span>
                    </p>

                    <p className="mt-1 text-xs text-[#94A3B8]">{row.detail}</p>

                    {row.errorMessage && (
                      <p className="mt-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
                        {row.errorMessage}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {row.canRetryJobId && (
                    <button
                      type="button"
                      disabled={retryingId === row.canRetryJobId}
                      onClick={() => void handleRetryAnalysis(row.canRetryJobId!)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
                    >
                      {retryingId === row.canRetryJobId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      Retry Job
                    </button>
                  )}

                  {row.canRetryExportId && (
                    <button
                      type="button"
                      disabled={retryingId === row.canRetryExportId}
                      onClick={() => void handleRetryExport(row.canRetryExportId!)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
                    >
                      {retryingId === row.canRetryExportId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      Retry Export
                    </button>
                  )}

                  {row.downloadUrl && (
                    <a
                      href={buildDownloadHref(row.downloadUrl)}
                      download
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download MP4
                    </a>
                  )}

                  <Link
                    to={`/dashboard/editor?projectId=${encodeURIComponent(row.projectId)}`}
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#38BDF8]/60"
                  >
                    Open Project
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
