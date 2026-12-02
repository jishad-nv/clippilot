import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Edit3,
  ExternalLink,
  Film,
  FolderKanban,
  History,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
  Youtube,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { createJobDoc, updateProjectDoc } from '../../services/firestoreService';
import { startPhase2VideoAnalysis } from '../../services/uploadService';
import type { VideoProject } from '../../types/models';
import {
  formatDuration,
  formatFileSize,
  generateSafeId,
  isActiveJobStatus,
} from '../../utils/validation';

function formatFirestoreDate(value: unknown): string {
  if (!value) return '—';
  let ms = 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    ms = (value as { toMillis: () => number }).toMillis();
  } else if (typeof value === 'string') {
    ms = Date.parse(value);
  }
  if (!ms || Number.isNaN(ms)) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const ProjectThumbnail: React.FC<{ src?: string; title: string }> = ({ src, title }) => {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#161B2E] to-[#0B0D17]">
        <Film className="h-6 w-6 text-[#38BDF8]" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className="h-full w-full object-cover"
    />
  );
};

export const ProjectsPage: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    projects,
    clips,
    jobs,
    backendJobs,
    loadingData,
    refreshJobs,
    retryJob,
    cancelJob,
    deleteProjectCascade,
  } = useWorkspace();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<VideoProject | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRenameId, setSavingRenameId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = projects.filter((project) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      project.projectName.toLowerCase().includes(q) ||
      project.originalFileName.toLowerCase().includes(q) ||
      project.videoType.toLowerCase().includes(q) ||
      (project.youtubeTitle || '').toLowerCase().includes(q) ||
      (project.youtubeVideoId || '').toLowerCase().includes(q) ||
      (project.youtubeChannelName || '').toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (statusFilter === 'all') return true;
    const normStatus = project.projectStatus.toLowerCase();
    if (statusFilter === 'uploaded') return normStatus === 'uploaded';
    if (statusFilter === 'processing') {
      return (
        normStatus !== 'uploaded' && normStatus !== 'completed' && normStatus !== 'failed'
      );
    }
    if (statusFilter === 'completed') return normStatus === 'completed';
    if (statusFilter === 'failed') return normStatus === 'failed';
    return true;
  });

  const handleConfirmDelete = async () => {
    if (!confirmDeleteProject) return;
    const targetId = confirmDeleteProject.projectId;
    setDeletingId(targetId);
    try {
      await deleteProjectCascade(targetId);
      setConfirmDeleteProject(null);
      showToast({
        variant: 'info',
        title: 'Project Deleted',
        message: 'Project, clips, exports, and backend artifacts removed.',
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete project.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveRename = async (projectId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setSavingRenameId(projectId);
    try {
      await updateProjectDoc(projectId, { projectName: trimmed.slice(0, 160) });
      setRenamingId(null);
      showToast({ variant: 'success', title: 'Project Renamed' });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to rename project.');
    } finally {
      setSavingRenameId(null);
    }
  };

  const handleAnalyzeProject = async (project: VideoProject, isReprocess = false) => {
    if (!user) return;
    setActionError(null);
    setStartingId(project.projectId);
    try {
      const jobId = generateSafeId('job');
      const config = {
        projectName: project.projectName,
        videoType: project.videoType,
        targetPlatform: project.targetPlatform,
        clipDuration: project.clipDuration,
        aspectRatio: project.aspectRatio,
        captionsEnabled: project.captionsEnabled,
        captionLanguage: project.captionLanguage,
        captionStyle: project.captionStyle || 'Minimal White',
        geminiModel: project.geminiModel,
        numberOfClips: project.numberOfClips,
      };

      await createJobDoc({
        jobId,
        projectId: project.projectId,
        userId: user.uid,
        status: 'Queued',
        progress: 2,
        errorMessage: '',
        stageMessage: isReprocess
          ? 'Reprocessing video with AI analysis and clipping.'
          : 'Queued for AI video analysis and clipping.',
        geminiModel: config.geminiModel,
        attemptCount: 1,
        clipsGeneratedCount: 0,
      });

      await updateProjectDoc(project.projectId, { projectStatus: 'Queued' });

      await startPhase2VideoAnalysis({
        projectId: project.projectId,
        jobId,
        originalFileName: project.originalFileName,
        originalVideoUrl: project.originalVideoUrl,
        storagePath: project.storagePath,
        storageProvider: project.storageProvider,
        config,
      });

      await refreshJobs();
      showToast({
        variant: 'info',
        title: isReprocess ? 'Reprocessing Started' : 'Analysis Started',
        message: `"${project.projectName}" queued for AI clipping.`,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to start AI video analysis.');
    } finally {
      setStartingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            My Projects
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Manage uploaded source videos, rename or reprocess projects, and inspect generated clips.
          </p>
        </div>

        <Link
          to="/dashboard/new"
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Project
        </Link>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            aria-label="Search projects"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by project name, filename, or type..."
            className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#121626] py-2 pl-9 pr-3.5 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#8B5CF6] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#121626] p-1">
          {[
            { id: 'all', label: 'All' },
            { id: 'uploaded', label: 'Uploaded' },
            { id: 'processing', label: 'Processing' },
            { id: 'completed', label: 'Completed' },
            { id: 'failed', label: 'Failed' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Projects List */}
      {loadingData ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-[#121626]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#121626] px-6 py-16 text-center">
          <FolderKanban className="h-10 w-10 text-[#94A3B8]" />
          <p className="mt-4 text-base font-semibold text-[#F8FAFC]">
            {projects.length === 0 ? 'No video projects yet' : 'No matching projects'}
          </p>
          <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
            {projects.length === 0
              ? 'Upload your first long-form video to extract, score, and render short clips.'
              : 'Try adjusting your search term or status filter.'}
          </p>
          {projects.length === 0 && (
            <Link
              to="/dashboard/new"
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
            >
              <Plus className="h-4 w-4" />
              Upload First Video
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((project) => {
            const backendJob = backendJobs.find((j) => j.projectId === project.projectId);
            const firestoreJob = jobs.find((j) => j.projectId === project.projectId);
            const activeJob = backendJob || firestoreJob;
            const jobIsActive = activeJob ? isActiveJobStatus(activeJob.status) : false;
            const jobFailed = activeJob?.status === 'Failed' || activeJob?.status === 'failed';
            const projectClipsCount = clips.filter(
              (c) => c.projectId === project.projectId
            ).length;
            const canAnalyze =
              !jobIsActive &&
              (project.projectStatus === 'uploaded' ||
                project.projectStatus === 'Uploaded' ||
                project.projectStatus === 'queued_phase2');
            const canReprocess =
              !jobIsActive &&
              !canAnalyze &&
              Boolean(project.originalVideoUrl);
            const isRenaming = renamingId === project.projectId;

            return (
              <div
                key={project.projectId}
                className="rounded-xl border border-white/10 bg-[#121626] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-4">
                    <div className="hidden h-20 w-32 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0B0D17] sm:block">
                      <ProjectThumbnail src={project.thumbnailUrl} title={project.projectName} />
                    </div>

                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSaveRename(project.projectId);
                          }}
                          className="flex max-w-md items-center gap-2"
                        >
                          <input
                            type="text"
                            aria-label="New project name"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            maxLength={160}
                            autoFocus
                            className="min-w-0 flex-1 rounded-md border border-[#8B5CF6] bg-[#0B0D17] px-3 py-1.5 text-sm text-[#F8FAFC] focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={savingRenameId === project.projectId}
                            aria-label="Save project name"
                            className="flex h-8 w-8 items-center justify-center rounded-md bg-[#8B5CF6] text-white cursor-pointer"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            aria-label="Cancel rename"
                            className="flex h-8 w-8 items-center justify-center rounded-md border border-white/15 bg-[#0B0D17] text-[#94A3B8] cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="truncate font-display text-base font-semibold text-[#F8FAFC]">
                            {project.projectName}
                          </h2>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(project.projectId);
                              setRenameDraft(project.projectName);
                            }}
                            aria-label={`Rename project ${project.projectName}`}
                            className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <span
                            className={`text-xs font-medium ${
                              jobFailed
                                ? 'text-rose-400'
                                : project.projectStatus.toLowerCase() === 'completed'
                                  ? 'text-emerald-400'
                                  : 'text-[#38BDF8]'
                            }`}
                          >
                            {activeJob ? activeJob.status : project.projectStatus}
                          </span>
                        </div>
                      )}

                      <p className="mt-1.5 text-xs text-[#94A3B8]">
                        <span>{project.authorizedSourceLabel || project.originalFileName}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{project.videoType}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{project.aspectRatio}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">{formatDuration(project.duration)}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">{formatFileSize(project.fileSize)}</span>
                      </p>

                      {project.sourceType === 'youtube_import' && project.youtubeUrl && (
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#38BDF8]">
                          <Youtube className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            YouTube · {project.youtubeVideoId}
                            {project.youtubeChannelName ? ` (${project.youtubeChannelName})` : ''}
                          </span>
                          <a
                            href={project.youtubeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open original YouTube video for ${project.projectName}`}
                            className="inline-flex items-center gap-0.5 text-[#94A3B8] hover:text-[#F8FAFC]"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </p>
                      )}

                      <p className="mt-1 text-[11px] text-[#94A3B8]">
                        Uploaded {formatFirestoreDate(project.createdAt)} · Last edited{' '}
                        {formatFirestoreDate(project.updatedAt)} ·{' '}
                        <span className="text-[#38BDF8]">
                          {projectClipsCount} clip{projectClipsCount === 1 ? '' : 's'}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canAnalyze && (
                      <button
                        type="button"
                        disabled={startingId === project.projectId}
                        onClick={() => void handleAnalyzeProject(project, false)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        {startingId === project.projectId ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />
                        )}
                        Analyze Video
                      </button>
                    )}

                    {canReprocess && (
                      <button
                        type="button"
                        disabled={startingId === project.projectId}
                        onClick={() => void handleAnalyzeProject(project, true)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#8B5CF6]/60 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        {startingId === project.projectId ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5 text-[#8B5CF6]" />
                        )}
                        Reprocess
                      </button>
                    )}

                    {jobIsActive && backendJob && (
                      <button
                        type="button"
                        onClick={() => void cancelJob(backendJob.jobId)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    )}

                    {jobFailed && backendJob && (
                      <button
                        type="button"
                        onClick={() => void retryJob(backendJob.jobId)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retry
                      </button>
                    )}

                    {projectClipsCount > 0 && (
                      <Link
                        to="/dashboard/clips"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#38BDF8] hover:border-[#38BDF8]/60 whitespace-nowrap"
                      >
                        <Film className="h-3.5 w-3.5" />
                        Clips ({projectClipsCount})
                      </Link>
                    )}

                    <Link
                      to={`/dashboard/history?projectId=${encodeURIComponent(project.projectId)}`}
                      aria-label={`View processing history for ${project.projectName}`}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] whitespace-nowrap"
                    >
                      <History className="h-3.5 w-3.5" />
                      History
                    </Link>

                    <Link
                      to={`/dashboard/editor?projectId=${encodeURIComponent(project.projectId)}`}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#38BDF8]/60 whitespace-nowrap"
                    >
                      <Scissors className="h-3.5 w-3.5 text-[#38BDF8]" />
                      Open Editor
                    </Link>

                    <button
                      type="button"
                      aria-label={`Delete project ${project.projectName}`}
                      onClick={() => setConfirmDeleteProject(project)}
                      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17] text-[#94A3B8] hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Live Progress Bar for Active or Failed Jobs */}
                {activeJob && (jobIsActive || jobFailed) && (
                  <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className={jobFailed ? 'text-rose-300' : 'text-[#F8FAFC]'}>
                        {activeJob.errorMessage || activeJob.stageMessage || activeJob.status}
                      </span>
                      <span className="font-mono-tabular text-[#38BDF8] shrink-0">
                        {activeJob.progress}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#121626]">
                      <div
                        className={`h-full transition-all duration-300 ${
                          jobFailed ? 'bg-rose-500' : 'bg-[#8B5CF6]'
                        }`}
                        style={{ width: `${activeJob.progress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Modal for Project Cascade Deletion */}
      {confirmDeleteProject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-project-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#121626] p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="delete-project-modal-title"
                  className="font-display text-base font-semibold text-[#F8FAFC]"
                >
                  Delete &ldquo;{confirmDeleteProject.projectName}&rdquo;?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                  This permanently removes the project record, all generated short clips, processing
                  jobs, exports, and rendered media files. This cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteProject(null)}
                className="min-h-[40px] rounded-lg border border-white/15 bg-[#0B0D17] px-4 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingId === confirmDeleteProject.projectId}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {deletingId === confirmDeleteProject.projectId && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Delete Project
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
