import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Film,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AiAssistantPanel } from '../../components/editor/AiAssistantPanel';
import { CaptionEditorPanel } from '../../components/editor/CaptionEditorPanel';
import { ExportPanel } from '../../components/editor/ExportPanel';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { createClipDoc, updateClipDoc } from '../../services/firestoreService';
import { fetchProjectTranscript, rerenderClipRequest } from '../../services/uploadService';
import {
  type AiAssistantResponse,
  type AiContentSuggestions,
  type AspectRatio,
  type CaptionStyle,
  type CaptionStyleConfig,
  type SubtitleCue,
  type TranscriptSegment,
  type VideoClip,
  type VideoTranscript,
} from '../../types/models';
import {
  getDefaultCaptionConfig,
  normalizeSubtitleCues,
  parseVttOrSrtToCues,
} from '../../utils/subtitleHelpers';
import { formatDuration, generateSafeId } from '../../utils/validation';

type EditorTab = 'trim' | 'captions' | 'assistant' | 'export';

function buildDownloadHref(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/artifacts/')) {
    return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
  }
  return url;
}

function deriveCuesFromTranscript(
  segments: TranscriptSegment[],
  startSec: number,
  endSec: number
): SubtitleCue[] {
  const duration = Math.max(0.5, endSec - startSec);
  const overlapping = segments.filter(
    (seg) => seg.end > startSec && seg.start < endSec && seg.text.trim().length > 0
  );
  const raw: SubtitleCue[] = overlapping.map((seg, i) => ({
    index: i + 1,
    start: Number(Math.max(0, seg.start - startSec).toFixed(2)),
    end: Number(Math.min(duration, Math.max(0.3, seg.end - startSec)).toFixed(2)),
    text: seg.text.trim(),
    ...(seg.speaker ? { speaker: seg.speaker } : {}),
  }));
  return normalizeSubtitleCues(raw);
}

export const EditorPage: React.FC = () => {
  const { user, profile } = useAuth();
  const { projects, clips, loadingData } = useWorkspace();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const selectedProjectId = searchParams.get('projectId') || projects[0]?.projectId || '';
  const selectedClipIdParam = searchParams.get('clipId') || '';
  const activeProject = projects.find((p) => p.projectId === selectedProjectId) || null;
  const projectClips = activeProject
    ? clips.filter((c) => c.projectId === activeProject.projectId)
    : [];

  const [selectedClipId, setSelectedClipId] = useState<string>(selectedClipIdParam);
  const selectedClip: VideoClip | null =
    projectClips.find((c) => c.clipId === selectedClipId) || null;

  const [activeTab, setActiveTab] = useState<EditorTab>('trim');
  const [previewMode, setPreviewMode] = useState<'source' | 'rendered'>('source');
  const [previewAspect, setPreviewAspect] = useState<AspectRatio>('9:16 Vertical');
  const [cropXOffset, setCropXOffset] = useState<number>(0.5);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(true);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>('Minimal White');
  const [captionConfig, setCaptionConfig] = useState<CaptionStyleConfig>(() =>
    getDefaultCaptionConfig('Minimal White')
  );
  const [customCues, setCustomCues] = useState<SubtitleCue[]>([]);
  const [cuesEdited, setCuesEdited] = useState<boolean>(false);
  const [loadingCues, setLoadingCues] = useState<boolean>(false);

  const [clipTitle, setClipTitle] = useState('');
  const [clipDescription, setClipDescription] = useState('');
  const [suggestedTitles, setSuggestedTitles] = useState<string[]>([]);
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [thumbnailText, setThumbnailText] = useState('');
  const [hookText, setHookText] = useState('');
  const [categoryText, setCategoryText] = useState('');
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(30);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDurationMeta, setVideoDurationMeta] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [scrubbingTimeline, setScrubbingTimeline] = useState(false);

  const [saving, setSaving] = useState(false);
  const [rerendering, setRerendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [transcript, setTranscript] = useState<VideoTranscript | null>(null);
  const [loadingTranscript, setLoadingTranscript] = useState(false);

  useEffect(() => {
    if (selectedClipIdParam) {
      setSelectedClipId(selectedClipIdParam);
    }
  }, [selectedClipIdParam]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (activeProject) {
      const initialStyle = activeProject.captionStyle || 'Minimal White';
      setPreviewAspect(activeProject.aspectRatio);
      setCaptionsEnabled(activeProject.captionsEnabled);
      setCaptionStyle(initialStyle);
      setCaptionConfig(getDefaultCaptionConfig(initialStyle));
      setEndTime(Math.min(activeProject.clipDuration || 30, activeProject.duration || 30));
      setCropXOffset(0.5);
      setPreviewMode('source');
      setCuesEdited(false);

      setLoadingTranscript(true);
      fetchProjectTranscript(activeProject.projectId)
        .then((t) => setTranscript(t))
        .catch(() => setTranscript(null))
        .finally(() => setLoadingTranscript(false));
    } else {
      setTranscript(null);
    }
  }, [activeProject?.projectId]);

  useEffect(() => {
    if (!selectedClip) return;
    const style = selectedClip.captionStyle || activeProject?.captionStyle || 'Minimal White';
    setClipTitle(selectedClip.title);
    setClipDescription(selectedClip.reason || selectedClip.description || '');
    setSuggestedTitles(selectedClip.suggestedTitles || []);
    setHashtags(selectedClip.hashtags || []);
    setThumbnailText(selectedClip.thumbnailText || '');
    setHookText(selectedClip.hook || '');
    setCategoryText(selectedClip.category || '');
    setStartTime(Math.round(selectedClip.startTime));
    setEndTime(Math.round(selectedClip.endTime));
    setPreviewAspect(selectedClip.aspectRatio || activeProject?.aspectRatio || '9:16 Vertical');
    setCropXOffset(typeof selectedClip.cropXOffset === 'number' ? selectedClip.cropXOffset : 0.5);
    setCaptionsEnabled(
      selectedClip.captionsEnabled !== undefined
        ? selectedClip.captionsEnabled
        : activeProject?.captionsEnabled ?? true
    );
    setCaptionStyle(style);
    setCaptionConfig(selectedClip.captionConfig || getDefaultCaptionConfig(style));
    setCuesEdited(false);

    if (
      selectedClip.renderStatus === 'rendered' &&
      selectedClip.videoUrl &&
      selectedClip.videoUrl !== activeProject?.originalVideoUrl
    ) {
      setPreviewMode('rendered');
    } else {
      setPreviewMode('source');
    }

    // Load editable cues (stored customCues -> VTT fetch -> transcript fallback)
    if (Array.isArray(selectedClip.customCues) && selectedClip.customCues.length > 0) {
      setCustomCues(normalizeSubtitleCues(selectedClip.customCues));
    } else if (selectedClip.subtitleVttUrl) {
      setLoadingCues(true);
      fetch(selectedClip.subtitleVttUrl)
        .then((res) => (res.ok ? res.text() : ''))
        .then((vtt) => {
          const parsed = parseVttOrSrtToCues(vtt);
          if (parsed.length > 0) {
            setCustomCues(parsed);
          } else if (transcript?.segments) {
            setCustomCues(
              deriveCuesFromTranscript(
                transcript.segments,
                selectedClip.startTime,
                selectedClip.endTime
              )
            );
          } else {
            setCustomCues([]);
          }
        })
        .catch(() => {
          setCustomCues(
            transcript?.segments
              ? deriveCuesFromTranscript(
                  transcript.segments,
                  selectedClip.startTime,
                  selectedClip.endTime
                )
              : []
          );
        })
        .finally(() => setLoadingCues(false));
    } else if (transcript?.segments) {
      setCustomCues(
        deriveCuesFromTranscript(
          transcript.segments,
          selectedClip.startTime,
          selectedClip.endTime
        )
      );
    } else {
      setCustomCues([]);
    }
  }, [selectedClip?.clipId]);

  // Populate cues from transcript if user has no clip selected yet
  useEffect(() => {
    if (!selectedClip && transcript?.segments && !cuesEdited) {
      setCustomCues(deriveCuesFromTranscript(transcript.segments, startTime, endTime));
    }
  }, [transcript, selectedClip, startTime, endTime, cuesEdited]);

  const hasRenderedPreview = Boolean(
    selectedClip &&
      selectedClip.renderStatus === 'rendered' &&
      selectedClip.videoUrl &&
      selectedClip.videoUrl !== activeProject?.originalVideoUrl
  );

  const activeVideoSrc =
    previewMode === 'rendered' && hasRenderedPreview && selectedClip
      ? selectedClip.videoUrl
      : activeProject?.originalVideoUrl || '';

  const clipDuration = Math.max(1, Math.round(endTime - startTime));
  const totalStageDuration =
    previewMode === 'rendered'
      ? videoDurationMeta || clipDuration
      : videoDurationMeta || activeProject?.duration || Math.max(endTime, 30);

  const relativeCaptionTime = useMemo(() => {
    if (previewMode === 'rendered') return currentTime;
    return Math.max(0, currentTime - startTime);
  }, [previewMode, currentTime, startTime]);

  const activeLiveCue = useMemo(() => {
    if (!captionsEnabled || customCues.length === 0) return null;
    if (previewMode === 'source' && (currentTime < startTime || currentTime > endTime)) {
      return null;
    }
    return (
      customCues.find(
        (c) => relativeCaptionTime >= c.start && relativeCaptionTime <= c.end
      ) || null
    );
  }, [captionsEnabled, customCues, previewMode, currentTime, startTime, endTime, relativeCaptionTime]);

  const showLiveCaptionOverlay =
    captionsEnabled && Boolean(activeLiveCue) && (previewMode === 'source' || cuesEdited);

  const seekVideoTo = (targetSeconds: number) => {
    const el = videoRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(totalStageDuration || 99999, targetSeconds));
    el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const togglePlayPause = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleTimelinePointer = (clientX: number) => {
    const bar = timelineRef.current;
    if (!bar || totalStageDuration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    seekVideoTo(ratio * totalStageDuration);
  };

  useEffect(() => {
    if (!scrubbingTimeline) return;
    const onMove = (e: PointerEvent) => handleTimelinePointer(e.clientX);
    const onUp = () => setScrubbingTimeline(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [scrubbingTimeline, totalStageDuration]);

  const handleToggleFullscreen = async () => {
    const el = previewContainerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  };

  const handleSetFromPlayhead = (target: 'start' | 'end') => {
    if (!videoRef.current) return;
    const current = Math.floor(videoRef.current.currentTime);
    if (target === 'start') {
      setStartTime(current);
      if (endTime <= current) {
        setEndTime(current + 15);
      }
    } else {
      setEndTime(Math.max(current, startTime + 1));
    }
  };

  const handleResetToOriginalAi = () => {
    if (!selectedClip) return;
    const origStart =
      typeof selectedClip.originalStartTime === 'number'
        ? selectedClip.originalStartTime
        : selectedClip.startTime;
    const origEnd =
      typeof selectedClip.originalEndTime === 'number'
        ? selectedClip.originalEndTime
        : selectedClip.endTime;

    const resetStart = Math.round(origStart);
    const resetEnd = Math.max(resetStart + 1, Math.round(origEnd));
    setStartTime(resetStart);
    setEndTime(resetEnd);
    setCropXOffset(0.5);
    setCuesEdited(false);

    if (transcript?.segments) {
      setCustomCues(deriveCuesFromTranscript(transcript.segments, resetStart, resetEnd));
    }

    showToast({
      variant: 'info',
      title: 'Reset to AI Selection',
      message: `Restored original clip bounds (${formatDuration(resetStart)} – ${formatDuration(resetEnd)}). Save & Re-render to update MP4.`,
    });
  };

  const handleSaveClipMarker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeProject) return;

    setError(null);
    setSavedNotice(null);

    const trimmedTitle = clipTitle.trim();
    if (!trimmedTitle) {
      setError('Clip title is required.');
      return;
    }
    if (endTime <= startTime) {
      setError('End time must be greater than start time.');
      return;
    }

    setSaving(true);
    try {
      const clipId = generateSafeId('clip');
      await createClipDoc({
        clipId,
        projectId: activeProject.projectId,
        userId: user.uid,
        startTime,
        endTime,
        originalStartTime: startTime,
        originalEndTime: endTime,
        title: trimmedTitle.slice(0, 160),
        description: clipDescription.trim().slice(0, 1000),
        score: 0,
        ...(suggestedTitles.length > 0 ? { suggestedTitles } : {}),
        ...(hashtags.length > 0 ? { hashtags } : {}),
        ...(thumbnailText ? { thumbnailText } : {}),
        ...(hookText ? { hook: hookText } : {}),
        ...(categoryText ? { category: categoryText } : {}),
        videoUrl: activeProject.originalVideoUrl,
        thumbnailUrl: '',
        aspectRatio: previewAspect,
        cropXOffset,
        framingMode: 'manual',
        captionsEnabled,
        captionStyle,
        captionConfig,
        ...(customCues.length > 0 ? { customCues } : {}),
        renderStatus: 'pending',
      });
      setSelectedClipId(clipId);
      setSavedNotice('Clip marker saved. Click "Save & Re-render Clip" to generate MP4.');
      showToast({
        variant: 'success',
        title: 'Clip Segment Saved',
        message: 'New clip marker added to project.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save clip range.');
    } finally {
      setSaving(false);
    }
  };

  const handleRerenderClip = async () => {
    if (!activeProject || !selectedClip) return;
    if (endTime <= startTime) {
      setError('End time must be greater than start time.');
      return;
    }

    setError(null);
    setSavedNotice(null);
    setRerendering(true);

    try {
      const normalizedCues = normalizeSubtitleCues(customCues);
      const rendered = await rerenderClipRequest({
        projectId: activeProject.projectId,
        clipId: selectedClip.clipId,
        originalFileName: activeProject.originalFileName,
        originalVideoUrl: activeProject.originalVideoUrl,
        storagePath: activeProject.storagePath,
        storageProvider: activeProject.storageProvider,
        startTime,
        endTime,
        aspectRatio: previewAspect,
        cropXOffset,
        captionsEnabled,
        captionStyle,
        captionConfig,
        customCues: normalizedCues.length > 0 ? normalizedCues : undefined,
      });

      await updateClipDoc(selectedClip.clipId, {
        title: clipTitle.trim().slice(0, 160) || selectedClip.title,
        description: clipDescription.trim().slice(0, 1000),
        startTime,
        endTime,
        aspectRatio: previewAspect,
        cropXOffset: rendered.cropXOffset,
        framingMode: rendered.framingMode,
        captionsEnabled,
        captionStyle,
        captionConfig,
        ...(normalizedCues.length > 0 ? { customCues: normalizedCues } : {}),
        ...(suggestedTitles.length > 0 ? { suggestedTitles } : {}),
        ...(hashtags.length > 0 ? { hashtags } : {}),
        ...(thumbnailText ? { thumbnailText } : {}),
        ...(hookText ? { hook: hookText } : {}),
        ...(categoryText ? { category: categoryText } : {}),
        videoUrl: rendered.videoUrl,
        thumbnailUrl: rendered.thumbnailUrl,
        subtitleSrtUrl: rendered.subtitleSrtUrl,
        subtitleVttUrl: rendered.subtitleVttUrl,
        width: rendered.width,
        height: rendered.height,
        fps: rendered.fps,
        renderStatus: 'rendered',
      });

      setCuesEdited(false);
      setPreviewMode('rendered');
      setSavedNotice('Edited clip re-rendered cleanly with FFmpeg.');
      showToast({
        variant: 'success',
        title: 'Clip Re-rendered',
        message: 'Edited trim, captions, and crop saved to MP4.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'FFmpeg re-render failed.';
      setError(message);
      showToast({
        variant: 'error',
        title: 'Render Failed',
        message,
      });
    } finally {
      setRerendering(false);
    }
  };

  const handleApplyAssistantSuggestion = (suggestion: AiAssistantResponse) => {
    if (
      typeof suggestion.suggestedStartSeconds === 'number' &&
      typeof suggestion.suggestedEndSeconds === 'number' &&
      suggestion.suggestedEndSeconds > suggestion.suggestedStartSeconds
    ) {
      setStartTime(Math.round(suggestion.suggestedStartSeconds));
      setEndTime(Math.round(suggestion.suggestedEndSeconds));
      setPreviewMode('source');
    }
    if (suggestion.suggestedTitle) {
      setClipTitle(suggestion.suggestedTitle);
    }
    if (suggestion.suggestedTitles && suggestion.suggestedTitles.length > 0) {
      setSuggestedTitles(suggestion.suggestedTitles);
    }
    if (suggestion.suggestedHook) {
      setHookText(suggestion.suggestedHook);
    }
    if (suggestion.suggestedDescription) {
      setClipDescription(suggestion.suggestedDescription);
    }
    if (suggestion.suggestedHashtags && suggestion.suggestedHashtags.length > 0) {
      setHashtags(suggestion.suggestedHashtags);
    }
    if (suggestion.suggestedThumbnailText) {
      setThumbnailText(suggestion.suggestedThumbnailText);
    }
    if (suggestion.suggestedAspectRatio) {
      setPreviewAspect(suggestion.suggestedAspectRatio);
    }
    if (suggestion.suggestedCaptions && suggestion.suggestedCaptions.length > 0) {
      setCustomCues(normalizeSubtitleCues(suggestion.suggestedCaptions));
      setCuesEdited(true);
    }
  };

  const handleApplyGeneratedContent = (content: AiContentSuggestions) => {
    if (content.suggestedTitles.length > 0) {
      setSuggestedTitles(content.suggestedTitles);
    }
    if (content.description) setClipDescription(content.description);
    if (content.hashtags.length > 0) setHashtags(content.hashtags);
    if (content.thumbnailText) setThumbnailText(content.thumbnailText);
    if (content.hook) setHookText(content.hook);
    if (content.category) setCategoryText(content.category);
  };

  if (loadingData) {
    return <div className="h-96 animate-pulse rounded-xl bg-[#121626]" />;
  }

  if (projects.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            AI Clip Editor
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Trim ranges, customize multilingual captions, ask AI for viral edits, and export shorts.
          </p>
        </div>

        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#121626] px-6 py-16 text-center">
          <Scissors className="h-10 w-10 text-[#94A3B8]" />
          <p className="mt-4 text-base font-semibold text-[#F8FAFC]">No uploaded video selected</p>
          <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
            Upload a video in New Project first to inspect frames, edit captions, and export clips.
          </p>
          <Link
            to="/dashboard/new"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED]"
          >
            <Upload className="h-4 w-4" />
            Upload Video
          </Link>
        </div>
      </div>
    );
  }

  const aspectContainerClass =
    previewAspect === '9:16 Vertical'
      ? 'aspect-[9/16] max-w-[300px]'
      : previewAspect === '1:1 Square'
        ? 'aspect-square max-w-[380px]'
        : 'aspect-video max-w-full';

  const clipStartPct =
    totalStageDuration > 0
      ? Math.max(0, Math.min(100, (startTime / totalStageDuration) * 100))
      : 0;
  const clipWidthPct =
    totalStageDuration > 0
      ? Math.max(1, Math.min(100 - clipStartPct, ((endTime - startTime) / totalStageDuration) * 100))
      : 0;
  const playheadPct =
    totalStageDuration > 0
      ? Math.max(0, Math.min(100, (currentTime / totalStageDuration) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            AI Clip Editor
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Precision trimming, interactive multilingual captions, AI recommendations, and multi-format export.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="editor-project-select" className="text-xs text-[#94A3B8]">
            Project:
          </label>
          <select
            id="editor-project-select"
            value={activeProject?.projectId || ''}
            onChange={(e) => {
              setSelectedClipId('');
              setSearchParams({ projectId: e.target.value });
            }}
            className="min-h-[40px] rounded-lg border border-white/15 bg-[#121626] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
          >
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                {p.projectName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeProject && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Stage: Video Player + Custom Transport + Timeline + Transcript */}
          <div className="space-y-6 lg:col-span-7">
            <div
              ref={previewContainerRef}
              className="rounded-xl border border-white/10 bg-[#121626] p-4 sm:p-6"
            >
              {/* Stage Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                    {selectedClip ? clipTitle || selectedClip.title : activeProject.projectName}
                  </p>
                  <p className="mt-0.5 text-xs text-[#94A3B8]">
                    {activeProject.videoType} · {activeProject.targetPlatform}
                    {activeProject.detectedLanguage ? ` · ${activeProject.detectedLanguage}` : ''}
                    {' · '}
                    <span className="font-mono-tabular text-[#38BDF8]">
                      Clip {formatDuration(clipDuration)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasRenderedPreview && (
                    <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0B0D17] p-1">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('source')}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                          previewMode === 'source'
                            ? 'bg-[#38BDF8] text-[#0B0D17]'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        Source
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('rendered')}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                          previewMode === 'rendered'
                            ? 'bg-[#38BDF8] text-[#0B0D17]'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        Rendered MP4
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0B0D17] p-1">
                    {(['9:16 Vertical', '16:9 Landscape', '1:1 Square'] as AspectRatio[]).map(
                      (ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setPreviewAspect(ratio)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                            previewAspect === ratio
                              ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                          }`}
                        >
                          {ratio.split(' ')[0]}
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>

              {/* Large Video Preview + Live CSS Caption Overlay */}
              <div className="mt-5 flex items-center justify-center rounded-xl bg-[#0B0D17] p-3 sm:p-4">
                <div
                  className={`relative w-full overflow-hidden rounded-lg border border-white/10 bg-black ${aspectContainerClass}`}
                >
                  <video
                    key={`${activeVideoSrc}-${previewMode}`}
                    ref={videoRef}
                    src={activeVideoSrc}
                    preload="metadata"
                    playsInline
                    onClick={togglePlayPause}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => setIsPlaying(false)}
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      setVideoDurationMeta(Number.isFinite(d) ? d : 0);
                      e.currentTarget.volume = volume;
                      e.currentTarget.muted = muted;
                    }}
                    onTimeUpdate={(e) => {
                      setCurrentTime(e.currentTarget.currentTime);
                    }}
                    style={
                      previewMode === 'source'
                        ? { objectPosition: `${Math.round(cropXOffset * 100)}% 50%` }
                        : undefined
                    }
                    className={`h-full w-full cursor-pointer bg-black ${
                      previewMode === 'source' ? 'object-cover' : 'object-contain'
                    }`}
                  />

                  {/* Live Interactive Caption Preview */}
                  {showLiveCaptionOverlay && activeLiveCue && (
                    <div
                      aria-live="off"
                      className="pointer-events-none absolute inset-x-4 flex justify-center text-center"
                      style={
                        captionConfig.position === 'top'
                          ? { top: `${captionConfig.safeMarginPct}%` }
                          : captionConfig.position === 'center'
                            ? { top: '50%', transform: 'translateY(-50%)' }
                            : { bottom: `${captionConfig.safeMarginPct}%` }
                      }
                    >
                      <span
                        className="font-caption-preview max-w-full whitespace-pre-line rounded-md px-2.5 py-1 leading-snug shadow-lg"
                        style={{
                          color: captionConfig.primaryColor,
                          backgroundColor:
                            captionConfig.backgroundColor === 'transparent'
                              ? 'rgba(0,0,0,0.45)'
                              : captionConfig.backgroundColor,
                          fontSize: `${Math.max(12, Math.round((captionConfig.fontSize / 100) * 16))}px`,
                          fontWeight:
                            captionConfig.fontWeight === 'extrabold'
                              ? 800
                              : captionConfig.fontWeight === 'bold'
                                ? 700
                                : captionConfig.fontWeight === 'semibold'
                                  ? 600
                                  : 400,
                          textShadow: '0 2px 6px rgba(0,0,0,0.85)',
                          borderBottom:
                            captionStyle === 'Modern Gradient' ||
                            captionStyle === 'Podcast Highlight'
                              ? `2px solid ${captionConfig.highlightColor}`
                              : undefined,
                        }}
                      >
                        {activeLiveCue.speaker ? (
                          <span
                            className="mr-1 font-bold"
                            style={{ color: captionConfig.highlightColor }}
                          >
                            {activeLiveCue.speaker}:
                          </span>
                        ) : null}
                        {activeLiveCue.text}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Custom Timeline Scrubber */}
              <div className="mt-4 space-y-2">
                <div
                  ref={timelineRef}
                  role="slider"
                  tabIndex={0}
                  aria-label="Video playback timeline"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(totalStageDuration)}
                  aria-valuenow={Math.round(currentTime)}
                  onPointerDown={(e) => {
                    setScrubbingTimeline(true);
                    handleTimelinePointer(e.clientX);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') seekVideoTo(currentTime + 2);
                    if (e.key === 'ArrowLeft') seekVideoTo(currentTime - 2);
                  }}
                  className="relative h-7 w-full cursor-pointer touch-none rounded-lg border border-white/10 bg-[#0B0D17] overflow-hidden"
                >
                  {/* Selected clip span highlight on Source timeline */}
                  {previewMode === 'source' && clipWidthPct > 0 && (
                    <div
                      className="absolute inset-y-0 border-x-2 border-[#38BDF8] bg-[#8B5CF6]/25"
                      style={{
                        left: `${clipStartPct}%`,
                        width: `${clipWidthPct}%`,
                      }}
                    />
                  )}
                  {/* Playhead progress */}
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#F8FAFC] shadow-[0_0_8px_rgba(248,250,252,0.8)]"
                    style={{ left: `${playheadPct}%` }}
                  />
                </div>

                {/* Custom Playback Transport Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => seekVideoTo(currentTime - 5)}
                      aria-label="Seek backward 5 seconds"
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17] px-2.5 text-xs text-[#F8FAFC] hover:border-[#38BDF8]/50 cursor-pointer"
                    >
                      <SkipBack className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={togglePlayPause}
                      aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                      className="flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg bg-[#8B5CF6] px-3 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer"
                    >
                      {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => seekVideoTo(currentTime + 5)}
                      aria-label="Seek forward 5 seconds"
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17] px-2.5 text-xs text-[#F8FAFC] hover:border-[#38BDF8]/50 cursor-pointer"
                    >
                      <SkipForward className="h-4 w-4" />
                    </button>

                    <span className="ml-2 font-mono-tabular text-xs text-[#F8FAFC]">
                      {formatDuration(Math.floor(currentTime))}{' '}
                      <span className="text-[#94A3B8]">
                        / {formatDuration(Math.floor(totalStageDuration))}
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      aria-label={muted ? 'Unmute preview' : 'Mute preview'}
                      onClick={() => {
                        const nextMuted = !muted;
                        setMuted(nextMuted);
                        if (videoRef.current) videoRef.current.muted = nextMuted;
                      }}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {muted || volume === 0 ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      aria-label="Preview volume"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setVolume(v);
                        setMuted(v === 0);
                        if (videoRef.current) {
                          videoRef.current.volume = v;
                          videoRef.current.muted = v === 0;
                        }
                      }}
                      className="hidden w-20 accent-[#38BDF8] sm:block"
                    />
                    <button
                      type="button"
                      aria-label={isFullscreen ? 'Exit fullscreen preview' : 'Fullscreen preview'}
                      onClick={() => void handleToggleFullscreen()}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/10 bg-[#0B0D17] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="h-4 w-4" />
                      ) : (
                        <Maximize2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Playhead Trim Helpers & Download */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-xs">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleSetFromPlayhead('start')}
                    className="min-h-[36px] rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-1.5 font-medium text-[#F8FAFC] hover:border-[#38BDF8]/60 cursor-pointer"
                  >
                    Set Start from Playhead
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetFromPlayhead('end')}
                    className="min-h-[36px] rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-1.5 font-medium text-[#F8FAFC] hover:border-[#38BDF8]/60 cursor-pointer"
                  >
                    Set End from Playhead
                  </button>
                </div>

                {selectedClip?.videoUrl && hasRenderedPreview && (
                  <a
                    href={buildDownloadHref(selectedClip.videoUrl)}
                    download={`${selectedClip.clipId}.mp4`}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#38BDF8] hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Rendered MP4
                  </a>
                )}
              </div>
            </div>

            {/* Timestamped Transcript */}
            <div className="rounded-xl border border-white/10 bg-[#121626] p-5 sm:p-6">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[#38BDF8]" />
                  <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                    Timestamped Transcript
                  </h2>
                </div>
                {transcript?.language && (
                  <span className="text-xs text-[#94A3B8]">
                    Language: <span className="text-[#F8FAFC]">{transcript.language}</span>
                  </span>
                )}
              </div>

              {loadingTranscript ? (
                <p className="mt-4 text-xs text-[#94A3B8]">Loading transcript...</p>
              ) : !transcript || transcript.segments.length === 0 ? (
                <p className="mt-4 text-xs text-[#94A3B8]">
                  No AI transcript generated for this project yet. Run &ldquo;Analyze My Video&rdquo;
                  to extract speech timestamps.
                </p>
              ) : (
                <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
                  {transcript.segments.map((seg, idx) => (
                    <button
                      key={`${seg.start}-${idx}`}
                      type="button"
                      onClick={() => {
                        setPreviewMode('source');
                        window.setTimeout(() => {
                          seekVideoTo(seg.start);
                          void videoRef.current?.play().catch(() => {});
                        }, 60);
                      }}
                      className="flex w-full items-start gap-3 rounded-lg border border-white/5 bg-[#0B0D17] px-3 py-2 text-left hover:border-[#38BDF8]/40 cursor-pointer"
                    >
                      <span className="font-mono-tabular text-xs font-medium text-[#38BDF8] shrink-0">
                        {formatDuration(Math.floor(seg.start))}
                      </span>
                      <div className="font-caption-preview min-w-0 text-xs">
                        {seg.speaker && (
                          <span className="mr-1.5 font-semibold text-[#8B5CF6]">
                            {seg.speaker}:
                          </span>
                        )}
                        <span className="text-[#F8FAFC]/90">{seg.text}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Tabbed Studio Controls + Project Clips List */}
          <div className="space-y-6 lg:col-span-5">
            <div className="rounded-xl border border-white/10 bg-[#121626] overflow-hidden">
              {/* Tab Header */}
              <div
                role="tablist"
                aria-label="Clip editor tool panels"
                className="grid grid-cols-4 border-b border-white/10 bg-[#0B0D17]"
              >
                {[
                  { id: 'trim' as EditorTab, label: 'Trim & Crop', icon: SlidersHorizontal },
                  { id: 'captions' as EditorTab, label: 'Captions', icon: Type },
                  { id: 'assistant' as EditorTab, label: 'AI Studio', icon: Sparkles },
                  { id: 'export' as EditorTab, label: 'Export', icon: Film },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex min-h-[44px] flex-col items-center justify-center gap-1 px-2 py-2.5 text-[11px] font-semibold transition-colors cursor-pointer sm:flex-row sm:gap-1.5 sm:text-xs ${
                        active
                          ? 'border-b-2 border-[#8B5CF6] bg-[#121626] text-[#F8FAFC]'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#38BDF8]' : ''}`} />
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-5 sm:p-6">
                {error && (
                  <div
                    role="alert"
                    className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {savedNotice && (
                  <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{savedNotice}</span>
                  </div>
                )}

                {/* TAB 1: TRIM & CROP */}
                {activeTab === 'trim' && (
                  <form onSubmit={handleSaveClipMarker} className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                        {selectedClip ? 'Edit & Re-render Clip' : 'Mark New Clip Segment'}
                      </h2>
                      {selectedClip && (
                        <button
                          type="button"
                          onClick={handleResetToOriginalAi}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset to AI
                        </button>
                      )}
                    </div>

                    <div>
                      <label htmlFor="clip-title" className="block text-xs font-medium text-[#94A3B8]">
                        Clip Title
                      </label>
                      <input
                        id="clip-title"
                        type="text"
                        value={clipTitle}
                        onChange={(e) => setClipTitle(e.target.value)}
                        placeholder="Opening hook highlight"
                        maxLength={160}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="clip-start" className="block text-xs font-medium text-[#94A3B8]">
                          Start Time (sec)
                        </label>
                        <div className="mt-1.5 flex items-center gap-1">
                          <input
                            id="clip-start"
                            type="number"
                            min={0}
                            value={startTime}
                            onChange={(e) => setStartTime(Math.max(0, Number(e.target.value)))}
                            className="w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 font-mono-tabular text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="clip-end" className="block text-xs font-medium text-[#94A3B8]">
                          End Time (sec)
                        </label>
                        <div className="mt-1.5 flex items-center gap-1">
                          <input
                            id="clip-end"
                            type="number"
                            min={1}
                            value={endTime}
                            onChange={(e) => setEndTime(Math.max(1, Number(e.target.value)))}
                            className="w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 font-mono-tabular text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Quick Trim Fine-tune */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0B0D17] px-3 py-2 text-[11px] text-[#94A3B8]">
                      <span>Quick Trim:</span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setStartTime((s) => Math.min(endTime - 1, s + 1))}
                          className="rounded border border-white/10 bg-[#121626] px-2 py-1 text-[#F8FAFC] hover:border-[#38BDF8]/50 cursor-pointer"
                        >
                          Start +1s
                        </button>
                        <button
                          type="button"
                          onClick={() => setStartTime((s) => Math.max(0, s - 1))}
                          className="rounded border border-white/10 bg-[#121626] px-2 py-1 text-[#F8FAFC] hover:border-[#38BDF8]/50 cursor-pointer"
                        >
                          Start -1s
                        </button>
                        <button
                          type="button"
                          onClick={() => setEndTime((e) => Math.max(startTime + 1, e - 1))}
                          className="rounded border border-white/10 bg-[#121626] px-2 py-1 text-[#F8FAFC] hover:border-[#38BDF8]/50 cursor-pointer"
                        >
                          End -1s
                        </button>
                        <button
                          type="button"
                          onClick={() => setEndTime((e) => e + 1)}
                          className="rounded border border-white/10 bg-[#121626] px-2 py-1 text-[#F8FAFC] hover:border-[#38BDF8]/50 cursor-pointer"
                        >
                          End +1s
                        </button>
                      </div>
                    </div>

                    {/* Horizontal Crop */}
                    <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <label
                          htmlFor="manual-crop-x"
                          className="flex items-center gap-1.5 font-medium text-[#F8FAFC]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5 text-[#38BDF8]" />
                          Horizontal Framing Crop
                        </label>
                        <span className="font-mono-tabular text-[#38BDF8]">
                          {Math.round(cropXOffset * 100)}%
                        </span>
                      </div>
                      <input
                        id="manual-crop-x"
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={cropXOffset}
                        onChange={(e) => {
                          setCropXOffset(Number(e.target.value));
                          setPreviewMode('source');
                        }}
                        className="w-full accent-[#8B5CF6]"
                      />
                      <div className="flex justify-between text-[11px] text-[#94A3B8]">
                        <span>Left</span>
                        <span>Center (50%)</span>
                        <span>Right</span>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="clip-notes" className="block text-xs font-medium text-[#94A3B8]">
                        Editorial Description / Notes
                      </label>
                      <textarea
                        id="clip-notes"
                        rows={2}
                        value={clipDescription}
                        onChange={(e) => setClipDescription(e.target.value)}
                        placeholder="Short-form caption summary or post description"
                        maxLength={1000}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0B0D17] px-3.5 py-2 text-sm text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-col gap-2.5 pt-1">
                      {selectedClip && (
                        <button
                          type="button"
                          disabled={rerendering}
                          onClick={() => void handleRerenderClip()}
                          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
                        >
                          {rerendering ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4" />
                          )}
                          Save Edited Clip & Re-render
                        </button>
                      )}

                      <button
                        type="submit"
                        disabled={saving}
                        className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer ${
                          selectedClip
                            ? 'border border-white/15 bg-[#0B0D17] text-[#F8FAFC] hover:border-white/30'
                            : 'bg-[#8B5CF6] text-[#F8FAFC] hover:bg-[#7C3AED]'
                        }`}
                      >
                        {saving ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Plus className="h-4 w-4" />
                        )}
                        Save as New Clip Segment
                      </button>
                    </div>
                  </form>
                )}

                {/* TAB 2: CAPTIONS */}
                {activeTab === 'captions' && (
                  <div className="space-y-4">
                    <CaptionEditorPanel
                      captionsEnabled={captionsEnabled}
                      onToggleCaptions={(enabled) => {
                        setCaptionsEnabled(enabled);
                        setCuesEdited(true);
                      }}
                      captionStyle={captionStyle}
                      onChangeStyle={(style, nextCfg) => {
                        setCaptionStyle(style);
                        setCaptionConfig(nextCfg);
                        setCuesEdited(true);
                      }}
                      captionConfig={captionConfig}
                      onChangeConfig={(cfg) => {
                        setCaptionConfig(cfg);
                        setCuesEdited(true);
                      }}
                      cues={customCues}
                      onChangeCues={(nextCues) => {
                        setCustomCues(nextCues);
                        setCuesEdited(true);
                      }}
                      onSeekToSeconds={(cueRelSec) => {
                        const target =
                          previewMode === 'rendered' ? cueRelSec : startTime + cueRelSec;
                        seekVideoTo(target);
                      }}
                      onResetCues={
                        transcript?.segments
                          ? () => {
                              setCustomCues(
                                deriveCuesFromTranscript(transcript.segments, startTime, endTime)
                              );
                              setCuesEdited(true);
                            }
                          : undefined
                      }
                      clipDuration={clipDuration}
                      loadingCues={loadingCues}
                    />

                    {selectedClip && (
                      <button
                        type="button"
                        disabled={rerendering}
                        onClick={() => void handleRerenderClip()}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
                      >
                        {rerendering ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}
                        Apply Captions & Re-render MP4
                      </button>
                    )}
                  </div>
                )}

                {/* TAB 3: AI ASSISTANT & COPY */}
                {activeTab === 'assistant' && (
                  <AiAssistantPanel
                    project={activeProject}
                    clip={selectedClip}
                    clipTitle={clipTitle}
                    startTime={startTime}
                    endTime={endTime}
                    aspectRatio={previewAspect}
                    currentCues={customCues}
                    suggestedTitles={suggestedTitles}
                    hashtags={hashtags}
                    thumbnailText={thumbnailText}
                    hookText={hookText}
                    categoryText={categoryText}
                    descriptionText={clipDescription}
                    onApplyAssistantSuggestion={handleApplyAssistantSuggestion}
                    onApplyGeneratedContent={handleApplyGeneratedContent}
                    onSelectTitle={(t) => {
                      setClipTitle(t);
                      showToast({
                        variant: 'success',
                        title: 'Title Updated',
                        message: t,
                      });
                    }}
                  />
                )}

                {/* TAB 4: EXPORT */}
                {activeTab === 'export' && (
                  <ExportPanel
                    project={activeProject}
                    clip={selectedClip}
                    clipTitle={clipTitle}
                    startTime={startTime}
                    endTime={endTime}
                    cropXOffset={cropXOffset}
                    captionsEnabled={captionsEnabled}
                    captionStyle={captionStyle}
                    captionConfig={captionConfig}
                    customCues={customCues}
                    defaultPreset={profile?.preferences?.defaultExportFormat}
                  />
                )}
              </div>
            </div>

            {/* Project Clips Switcher */}
            <div className="rounded-xl border border-white/10 bg-[#121626] p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Project Clips ({projectClips.length})
                </h2>
                {selectedClip && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedClipId('');
                      setClipTitle('');
                      setClipDescription('');
                      setSuggestedTitles([]);
                      setHashtags([]);
                      setThumbnailText('');
                      setHookText('');
                      setPreviewMode('source');
                    }}
                    className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                  >
                    + New Segment
                  </button>
                )}
              </div>

              {projectClips.length === 0 ? (
                <p className="mt-2 text-xs text-[#94A3B8]">
                  No clip segments saved for this project yet.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-white/10">
                  {projectClips.map((clip) => {
                    const isSelected = selectedClip?.clipId === clip.clipId;
                    return (
                      <div
                        key={clip.clipId}
                        className={`flex items-center justify-between gap-3 py-2.5 ${
                          isSelected ? 'bg-[#0B0D17]/70 -mx-2 px-2 rounded-lg' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#F8FAFC]">
                            {clip.title}
                          </p>
                          <p className="font-mono-tabular text-xs text-[#94A3B8]">
                            {formatDuration(clip.startTime)} – {formatDuration(clip.endTime)}
                            {clip.score > 0 ? ` · Score ${clip.score}/100` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setSelectedClipId(clip.clipId)}
                            className={`min-h-[34px] rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                              isSelected
                                ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]'
                                : 'border-white/15 bg-[#0B0D17] text-[#38BDF8] hover:border-[#38BDF8]/60'
                            }`}
                          >
                            {isSelected ? 'Editing' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewMode('source');
                              window.setTimeout(() => {
                                seekVideoTo(clip.startTime);
                                void videoRef.current?.play().catch(() => {});
                              }, 60);
                            }}
                            className="min-h-[34px] rounded-md border border-white/15 bg-[#0B0D17] px-2.5 py-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                          >
                            Jump
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
