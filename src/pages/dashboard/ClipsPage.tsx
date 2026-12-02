import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  Check,
  CheckSquare,
  Download,
  Edit3,
  FileText,
  Film,
  Loader2,
  Play,
  Scissors,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ClipPreviewModal } from '../../components/ClipPreviewModal';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { deleteClipDoc, updateClipDoc } from '../../services/firestoreService';
import { downloadClipsBulkZip } from '../../services/uploadService';
import { ASPECT_RATIOS, type VideoClip } from '../../types/models';
import { formatDuration } from '../../utils/validation';

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

const ClipThumbnail: React.FC<{ src: string; title: string }> = ({ src, title }) => {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#161B2E] to-[#0B0D17]">
        <Film className="h-8 w-8 text-[#94A3B8]" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      onError={() => setErrored(true)}
      className="h-full w-full object-cover"
    />
  );
};

export const ClipsPage: React.FC = () => {
  const { clips, projects, loadingData } = useWorkspace();
  const { showToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [durationFilter, setDurationFilter] = useState<'all' | 'short' | 'medium' | 'long'>('all');
  const [aspectFilter, setAspectFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<
    'score_desc' | 'date_desc' | 'date_asc' | 'dur_asc' | 'dur_desc'
  >('score_desc');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const [editingClipId, setEditingClipId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRenameId, setSavingRenameId] = useState<string | null>(null);
  const [deletingClipId, setDeletingClipId] = useState<string | null>(null);
  const [previewClip, setPreviewClip] = useState<VideoClip | null>(null);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.projectId, p])), [projects]);

  const isClipCompleted = (clip: VideoClip) => {
    const parent = projectMap.get(clip.projectId);
    return (
      clip.renderStatus === 'rendered' ||
      (Boolean(clip.videoUrl) && clip.videoUrl !== parent?.originalVideoUrl)
    );
  };

  const filteredClips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = clips.filter((clip) => {
      const parent = projectMap.get(clip.projectId);
      const dur = Math.max(0, clip.endTime - clip.startTime);

      if (selectedProjectId !== 'all' && clip.projectId !== selectedProjectId) return false;
      if (aspectFilter !== 'all' && (clip.aspectRatio || '9:16 Vertical') !== aspectFilter) {
        return false;
      }
      if (durationFilter === 'short' && dur >= 30) return false;
      if (durationFilter === 'medium' && (dur < 30 || dur > 60)) return false;
      if (durationFilter === 'long' && dur <= 60) return false;

      if (q) {
        const hay = [
          clip.title,
          clip.hook || '',
          clip.description || '',
          clip.reason || '',
          ...(clip.hashtags || []),
          parent?.projectName || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'score_desc') {
        return b.score - a.score || timestampToMs(b.createdAt) - timestampToMs(a.createdAt);
      }
      if (sortBy === 'date_desc') {
        return timestampToMs(b.createdAt) - timestampToMs(a.createdAt);
      }
      if (sortBy === 'date_asc') {
        return timestampToMs(a.createdAt) - timestampToMs(b.createdAt);
      }
      const durA = a.endTime - a.startTime;
      const durB = b.endTime - b.startTime;
      if (sortBy === 'dur_asc') return durA - durB;
      return durB - durA;
    });
    return sorted;
  }, [clips, projectMap, searchQuery, selectedProjectId, durationFilter, aspectFilter, sortBy]);

  const toggleSelect = (clipId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(clipId)) next.delete(clipId);
      else next.add(clipId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredClips.map((c) => c.clipId);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleIds));
    }
  };

  const selectedClips = useMemo(
    () => clips.filter((c) => selectedIds.has(c.clipId)),
    [clips, selectedIds]
  );
  const selectedCompletedClips = useMemo(
    () => selectedClips.filter((c) => isClipCompleted(c)),
    [selectedClips, projectMap]
  );

  const handleBulkDownloadZip = async () => {
    if (selectedCompletedClips.length === 0) {
      showToast({
        variant: 'error',
        title: 'No Completed Clips Selected',
        message: 'Select at least one completed rendered clip to package into a ZIP archive.',
      });
      return;
    }

    setBulkDownloading(true);
    try {
      await downloadClipsBulkZip(
        selectedCompletedClips.map((c) => ({
          clipId: c.clipId,
          projectId: c.projectId,
          title: c.title,
          videoUrl: c.videoUrl,
        }))
      );
      showToast({
        variant: 'success',
        title: 'ZIP Download Started',
        message: `Packaged ${selectedCompletedClips.length} rendered clip(s).`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Bulk ZIP Failed',
        message: err instanceof Error ? err.message : 'Unable to generate ZIP archive.',
      });
    } finally {
      setBulkDownloading(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedClips.length === 0) return;
    setBulkDeleting(true);
    try {
      await Promise.all(selectedClips.map((c) => deleteClipDoc(c.clipId)));
      showToast({
        variant: 'info',
        title: 'Clips Deleted',
        message: `Removed ${selectedClips.length} clip(s).`,
      });
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Bulk Delete Failed',
        message: err instanceof Error ? err.message : 'Could not delete selected clips.',
      });
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    setDeletingClipId(clipId);
    try {
      await deleteClipDoc(clipId);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(clipId);
        return next;
      });
      showToast({ variant: 'info', title: 'Clip Removed' });
    } finally {
      setDeletingClipId(null);
    }
  };

  const handleSaveRename = async (clipId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setSavingRenameId(clipId);
    try {
      await updateClipDoc(clipId, { title: trimmed.slice(0, 160) });
      setEditingClipId(null);
      showToast({ variant: 'success', title: 'Clip Renamed' });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Rename Failed',
        message: err instanceof Error ? err.message : 'Could not rename clip.',
      });
    } finally {
      setSavingRenameId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Generated Clips
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Search, filter, rename, multi-select for bulk ZIP export, or open any clip in the studio editor.
          </p>
        </div>

        <Link
          to="/dashboard/editor"
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#121626] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/60 whitespace-nowrap shrink-0"
        >
          <Scissors className="h-3.5 w-3.5 text-[#38BDF8]" />
          Open Clip Editor
        </Link>
      </div>

      {/* Search, Sort & Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-[#121626] p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative sm:col-span-2 lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            aria-label="Search clips"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search clips by title, hook, or hashtag..."
            className="min-h-[40px] w-full rounded-lg border border-white/15 bg-[#0B0D17] py-2 pl-9 pr-3 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#8B5CF6] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="clip-project-filter" className="sr-only">
            Filter by project
          </label>
          <select
            id="clip-project-filter"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                {p.projectName}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Filter by duration"
            value={durationFilter}
            onChange={(e) =>
              setDurationFilter(e.target.value as 'all' | 'short' | 'medium' | 'long')
            }
            className="min-h-[40px] w-full rounded-lg border border-white/15 bg-[#0B0D17] px-2.5 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
          >
            <option value="all">Any Length</option>
            <option value="short">&lt; 30s</option>
            <option value="medium">30s – 60s</option>
            <option value="long">&gt; 60s</option>
          </select>

          <select
            aria-label="Filter by format"
            value={aspectFilter}
            onChange={(e) => setAspectFilter(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-white/15 bg-[#0B0D17] px-2.5 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
          >
            <option value="all">All Ratios</option>
            {ASPECT_RATIOS.map((r) => (
              <option key={r} value={r}>
                {r.split(' ')[0]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="clip-sort" className="sr-only">
            Sort clips
          </label>
          <select
            id="clip-sort"
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as
                  | 'score_desc'
                  | 'date_desc'
                  | 'date_asc'
                  | 'dur_asc'
                  | 'dur_desc'
              )
            }
            className="min-h-[40px] w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
          >
            <option value="score_desc">Sort: Highest AI Score</option>
            <option value="date_desc">Sort: Newest First</option>
            <option value="date_asc">Sort: Oldest First</option>
            <option value="dur_asc">Sort: Shortest First</option>
            <option value="dur_desc">Sort: Longest First</option>
          </select>
        </div>
      </div>

      {/* Multi-Select Bulk Action Bar */}
      {filteredClips.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#121626] px-4 py-3 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              className="inline-flex items-center gap-2 font-medium text-[#F8FAFC] hover:text-[#38BDF8] cursor-pointer"
            >
              {filteredClips.every((c) => selectedIds.has(c.clipId)) ? (
                <CheckSquare className="h-4 w-4 text-[#8B5CF6]" />
              ) : (
                <Square className="h-4 w-4 text-[#94A3B8]" />
              )}
              <span>
                {selectedIds.size > 0
                  ? `${selectedIds.size} selected (${selectedCompletedClips.length} downloadable)`
                  : `Select all (${filteredClips.length})`}
              </span>
            </button>
          </div>

          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={bulkDownloading || selectedCompletedClips.length === 0}
                onClick={() => void handleBulkDownloadZip()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
              >
                {bulkDownloading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )}
                Download ZIP ({selectedCompletedClips.length})
              </button>

              {confirmBulkDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => void handleBulkDelete()}
                    className="min-h-[38px] rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                  >
                    {bulkDeleting ? 'Deleting...' : `Confirm Delete (${selectedIds.size})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="min-h-[38px] rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {loadingData ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-xl bg-[#121626]" />
          ))}
        </div>
      ) : filteredClips.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#121626] px-6 py-16 text-center">
          <Film className="h-10 w-10 text-[#94A3B8]" />
          <p className="mt-4 text-base font-semibold text-[#F8FAFC]">
            {clips.length === 0 ? 'No clips available yet' : 'No matching clips'}
          </p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-[#94A3B8]">
            {clips.length === 0
              ? 'Upload a long video and run "Analyze My Video" to automatically extract, score, caption, and cut short clips.'
              : 'Try clearing your search query or adjusting the duration/ratio filters.'}
          </p>
          {clips.length === 0 && (
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link
                to="/dashboard/new"
                className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
              >
                Upload & Analyze Video
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredClips.map((clip) => {
            const parentProject = projectMap.get(clip.projectId);
            const durationSeconds = Math.max(0, Math.round(clip.endTime - clip.startTime));
            const isRenderedClip = isClipCompleted(clip);
            const isSelected = selectedIds.has(clip.clipId);
            const isRenaming = editingClipId === clip.clipId;

            return (
              <article
                key={clip.clipId}
                className={`flex flex-col justify-between overflow-hidden rounded-xl border transition-colors bg-[#121626] ${
                  isSelected ? 'border-[#8B5CF6]' : 'border-white/10'
                }`}
              >
                <div>
                  <div className="relative aspect-video w-full overflow-hidden bg-[#0B0D17]">
                    <button
                      type="button"
                      onClick={() => setPreviewClip(clip)}
                      aria-label={`Preview clip ${clip.title}`}
                      className="group relative block h-full w-full text-left cursor-pointer"
                    >
                      <ClipThumbnail src={clip.thumbnailUrl} title={clip.title} />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/35">
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0B0D17]/85 text-[#F8FAFC] opacity-90 transition-transform group-hover:scale-105">
                          <Play className="h-4 w-4 fill-current" />
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleSelect(clip.clipId)}
                      aria-label={isSelected ? `Deselect ${clip.title}` : `Select ${clip.title}`}
                      className="absolute left-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-md border border-white/20 bg-[#0B0D17]/85 text-[#F8FAFC] hover:border-[#8B5CF6] cursor-pointer"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-[#8B5CF6]" />
                      ) : (
                        <Square className="h-4 w-4 text-[#94A3B8]" />
                      )}
                    </button>
                  </div>

                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-[#38BDF8]">
                        {parentProject?.projectName || 'Video Project'}
                      </span>
                      <span className="font-mono-tabular font-semibold text-[#F8FAFC] shrink-0">
                        Score {clip.score}/100
                      </span>
                    </div>

                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveRename(clip.clipId);
                        }}
                        className="mt-2 flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          aria-label="New clip title"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          maxLength={160}
                          autoFocus
                          className="min-w-0 flex-1 rounded-md border border-[#8B5CF6] bg-[#0B0D17] px-2.5 py-1.5 text-sm text-[#F8FAFC] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={savingRenameId === clip.clipId}
                          aria-label="Save clip name"
                          className="flex h-8 w-8 items-center justify-center rounded-md bg-[#8B5CF6] text-white cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingClipId(null)}
                          aria-label="Cancel rename"
                          className="flex h-8 w-8 items-center justify-center rounded-md border border-white/15 bg-[#0B0D17] text-[#94A3B8] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div className="mt-1.5 flex items-start justify-between gap-2">
                        <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                          {clip.title}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingClipId(clip.clipId);
                            setRenameDraft(clip.title);
                          }}
                          aria-label={`Rename ${clip.title}`}
                          className="mt-0.5 shrink-0 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <p className="mt-1.5 font-mono-tabular text-xs text-[#94A3B8]">
                      {formatDuration(clip.startTime)} – {formatDuration(clip.endTime)} · {durationSeconds}s
                      {clip.aspectRatio ? ` · ${clip.aspectRatio.split(' ')[0]}` : ''}
                    </p>

                    <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-[#94A3B8]">
                      {clip.reason || clip.hook || clip.description || 'Selected short-form segment.'}
                    </p>
                  </div>
                </div>

                <div className="space-y-3 border-t border-white/10 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewClip(clip)}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Preview
                    </button>

                    {isRenderedClip && clip.videoUrl ? (
                      <a
                        href={buildDownloadHref(clip.videoUrl)}
                        download={`${clip.clipId}.mp4`}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/60"
                      >
                        <Download className="h-3.5 w-3.5 text-[#38BDF8]" />
                        MP4
                      </a>
                    ) : (
                      <span className="inline-flex min-h-[38px] items-center rounded-lg border border-white/10 bg-[#0B0D17] px-2.5 py-2 text-[11px] text-[#94A3B8]">
                        Pending render
                      </span>
                    )}

                    {isRenderedClip && clip.subtitleSrtUrl && (
                      <a
                        href={buildDownloadHref(clip.subtitleSrtUrl)}
                        download={`${clip.clipId}.srt`}
                        aria-label={`Download SRT captions for ${clip.title}`}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-white/15 bg-[#0B0D17] px-2.5 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC]"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        SRT
                      </a>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <Link
                      to={`/dashboard/editor?projectId=${encodeURIComponent(clip.projectId)}&clipId=${encodeURIComponent(clip.clipId)}`}
                      className="font-semibold text-[#38BDF8] hover:underline"
                    >
                      Open in Clip Editor
                    </Link>

                    <button
                      type="button"
                      disabled={deletingClipId === clip.clipId}
                      onClick={() => void handleDeleteClip(clip.clipId)}
                      aria-label={`Delete clip ${clip.title}`}
                      className="inline-flex items-center gap-1 text-[#94A3B8] hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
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
