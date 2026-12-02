import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Hash,
  Loader2,
  Send,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { askClipAssistant, generateClipContent } from '../../services/uploadService';
import type {
  AiAssistantResponse,
  AiContentSuggestions,
  AspectRatio,
  SubtitleCue,
  VideoClip,
  VideoProject,
} from '../../types/models';
import { formatDuration } from '../../utils/validation';

const QUICK_RECOMMENDATIONS = [
  'Make the opening stronger',
  'Remove unnecessary silence',
  'Improve the clip ending',
  'Find a better starting point',
  'Improve the caption text',
  'Suggest a better title',
  'Find a more meaningful moment',
  'Recommend a suitable aspect ratio',
] as const;

interface AiAssistantPanelProps {
  project: VideoProject;
  clip: VideoClip | null;
  clipTitle: string;
  startTime: number;
  endTime: number;
  aspectRatio: AspectRatio;
  currentCues: SubtitleCue[];
  suggestedTitles: string[];
  hashtags: string[];
  thumbnailText: string;
  hookText: string;
  categoryText: string;
  descriptionText: string;
  onApplyAssistantSuggestion: (suggestion: AiAssistantResponse) => void;
  onApplyGeneratedContent: (content: AiContentSuggestions) => void;
  onSelectTitle: (title: string) => void;
}

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  project,
  clip,
  clipTitle,
  startTime,
  endTime,
  aspectRatio,
  currentCues,
  suggestedTitles,
  hashtags,
  thumbnailText,
  hookText,
  categoryText,
  descriptionText,
  onApplyAssistantSuggestion,
  onApplyGeneratedContent,
  onSelectTitle,
}) => {
  const { showToast } = useToast();
  const [prompt, setPrompt] = useState('');
  const [loadingAssistant, setLoadingAssistant] = useState(false);
  const [loadingContent, setLoadingContent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<AiAssistantResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectiveClipId = clip?.clipId || `draft_${project.projectId}`;

  const runAssistantPrompt = async (inputPrompt: string) => {
    const trimmed = inputPrompt.trim();
    if (!trimmed) return;
    setError(null);
    setLoadingAssistant(true);
    try {
      const res = await askClipAssistant({
        projectId: project.projectId,
        clipId: effectiveClipId,
        prompt: trimmed,
        projectName: project.projectName,
        videoType: project.videoType,
        targetPlatform: project.targetPlatform,
        captionLanguage: project.captionLanguage,
        videoDurationSeconds: project.duration || 0,
        clipTitle: clipTitle || project.projectName,
        clipStartSeconds: startTime,
        clipEndSeconds: endTime,
        clipAspectRatio: aspectRatio,
        currentCues,
        geminiModel: project.geminiModel,
      });
      setSuggestion(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI assistant request failed.';
      setError(message);
    } finally {
      setLoadingAssistant(false);
    }
  };

  const handleGenerateContent = async () => {
    setError(null);
    setLoadingContent(true);
    try {
      const content = await generateClipContent({
        projectId: project.projectId,
        clipId: effectiveClipId,
        projectName: project.projectName,
        videoType: project.videoType,
        targetPlatform: project.targetPlatform,
        captionLanguage: project.captionLanguage,
        clipTitle: clipTitle || project.projectName,
        clipStartSeconds: startTime,
        clipEndSeconds: endTime,
        geminiModel: project.geminiModel,
      });
      onApplyGeneratedContent(content);
      showToast({
        variant: 'success',
        title: 'AI Metadata Generated',
        message: 'Titles, description, hashtags, and thumbnail hook updated.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate metadata.');
    } finally {
      setLoadingContent(false);
    }
  };

  const copyValue = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      showToast({
        variant: 'error',
        title: 'Copy Failed',
        message: 'Clipboard access was blocked by the browser.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Quick Suggestions */}
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
          <Sparkles className="h-3.5 w-3.5 text-[#8B5CF6]" />
          Quick AI Editorial Suggestions
        </p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {QUICK_RECOMMENDATIONS.map((item) => (
            <button
              key={item}
              type="button"
              disabled={loadingAssistant}
              onClick={() => {
                setPrompt(item);
                void runAssistantPrompt(item);
              }}
              className="rounded-lg border border-white/10 bg-[#0B0D17] px-2.5 py-1.5 text-left text-[11px] font-medium text-[#94A3B8] hover:border-[#8B5CF6]/50 hover:text-[#F8FAFC] disabled:opacity-50 cursor-pointer"
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Prompt */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runAssistantPrompt(prompt);
        }}
        className="space-y-2"
      >
        <label htmlFor="ai-assistant-prompt" className="block text-xs font-medium text-[#94A3B8]">
          Ask AI Editor Assistant
        </label>
        <div className="flex gap-2">
          <input
            id="ai-assistant-prompt"
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='e.g. "Find a better moment." or "Make this clip shorter."'
            maxLength={400}
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#8B5CF6] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loadingAssistant || !prompt.trim()}
            aria-label="Send prompt to AI assistant"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
          >
            {loadingAssistant ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Ask
          </button>
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Grounded Recommendation Card */}
      {suggestion && (
        <div className="rounded-xl border border-[#8B5CF6]/35 bg-[#0B0D17] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold text-[#38BDF8]">AI Recommendation</p>
            {suggestion.confidenceNote && (
              <span className="text-[11px] text-[#94A3B8]">{suggestion.confidenceNote}</span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-[#F8FAFC]">{suggestion.explanation}</p>

          <div className="space-y-1.5 text-xs text-[#94A3B8]">
            {typeof suggestion.suggestedStartSeconds === 'number' &&
              typeof suggestion.suggestedEndSeconds === 'number' && (
                <p className="font-mono-tabular">
                  Suggested Window:{' '}
                  <span className="text-[#38BDF8]">
                    {formatDuration(suggestion.suggestedStartSeconds)} –{' '}
                    {formatDuration(suggestion.suggestedEndSeconds)}
                  </span>
                </p>
              )}
            {suggestion.suggestedTitle && (
              <p>
                Title: <span className="text-[#F8FAFC]">{suggestion.suggestedTitle}</span>
              </p>
            )}
            {suggestion.suggestedAspectRatio && (
              <p>
                Aspect Ratio:{' '}
                <span className="text-[#F8FAFC]">{suggestion.suggestedAspectRatio}</span>
              </p>
            )}
            {suggestion.suggestedCaptions && suggestion.suggestedCaptions.length > 0 && (
              <p>
                Updated Cues:{' '}
                <span className="text-[#F8FAFC]">
                  {suggestion.suggestedCaptions.length} refined caption lines
                </span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onApplyAssistantSuggestion(suggestion);
              showToast({
                variant: 'success',
                title: 'AI Suggestion Applied',
                message: 'Updated editor timing/metadata. Click "Save Edited Clip" to render.',
              });
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer"
          >
            <Wand2 className="h-3.5 w-3.5" />
            Apply Recommendation
          </button>
        </div>
      )}

      {/* AI Content Kit (Per Clip) */}
      <div className="border-t border-white/10 pt-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[#F8FAFC]">AI Publishing Copy</p>
            <p className="text-[11px] text-[#94A3B8]">
              Titles, hook, description, hashtags & thumbnail text from transcript.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingContent}
            onClick={() => void handleGenerateContent()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0D17] px-3 py-1.5 text-xs font-semibold text-[#38BDF8] hover:border-[#38BDF8]/60 disabled:opacity-50 cursor-pointer"
          >
            {loadingContent ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Generate
          </button>
        </div>

        {suggestedTitles.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-[#94A3B8]">Suggested Titles (click to apply)</p>
            {suggestedTitles.slice(0, 3).map((titleItem, idx) => (
              <div
                key={`${titleItem}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0B0D17] px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => onSelectTitle(titleItem)}
                  className="min-w-0 flex-1 text-left text-xs text-[#F8FAFC] hover:text-[#38BDF8] cursor-pointer"
                >
                  {titleItem}
                </button>
                <button
                  type="button"
                  onClick={() => void copyValue(`title-${idx}`, titleItem)}
                  aria-label={`Copy title ${idx + 1}`}
                  className="shrink-0 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                >
                  {copiedKey === `title-${idx}` ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        )}

        {(hookText || thumbnailText || categoryText) && (
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-white/10 bg-[#0B0D17] p-3 text-xs">
            {hookText && (
              <div>
                <span className="text-[11px] text-[#94A3B8]">Short Hook: </span>
                <span className="text-[#F8FAFC]">{hookText}</span>
              </div>
            )}
            {thumbnailText && (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-[#94A3B8]">Thumbnail Text: </span>
                  <span className="font-semibold text-[#38BDF8]">{thumbnailText}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void copyValue('thumb', thumbnailText)}
                  aria-label="Copy thumbnail text"
                  className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                >
                  {copiedKey === 'thumb' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}
            {categoryText && (
              <div>
                <span className="text-[11px] text-[#94A3B8]">Category: </span>
                <span className="text-[#F8FAFC]">{categoryText}</span>
              </div>
            )}
          </div>
        )}

        {descriptionText && (
          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#94A3B8]">Social Description</span>
              <button
                type="button"
                onClick={() => void copyValue('desc', descriptionText)}
                aria-label="Copy description"
                className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                {copiedKey === 'desc' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#F8FAFC]/90">{descriptionText}</p>
          </div>
        )}

        {hashtags.length > 0 && (
          <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[11px] text-[#94A3B8]">
                <Hash className="h-3 w-3 text-[#38BDF8]" />
                Hashtags
              </span>
              <button
                type="button"
                onClick={() => void copyValue('tags', hashtags.join(' '))}
                aria-label="Copy hashtags"
                className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                {copiedKey === 'tags' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#38BDF8]">{hashtags.join(' ')}</p>
          </div>
        )}
      </div>
    </div>
  );
};
