import React from 'react';
import {
  Combine,
  Plus,
  RotateCcw,
  Scissors,
  Trash2,
  Type,
} from 'lucide-react';
import {
  LEGACY_CAPTION_STYLES,
  PHASE3_CAPTION_STYLES,
  type CaptionStyle,
  type CaptionStyleConfig,
  type SubtitleCue,
} from '../../types/models';
import {
  getDefaultCaptionConfig,
  mergeSubtitleCueWithNext,
  normalizeSubtitleCues,
  splitSubtitleCueAtIndex,
} from '../../utils/subtitleHelpers';
import { formatDuration } from '../../utils/validation';

interface CaptionEditorPanelProps {
  captionsEnabled: boolean;
  onToggleCaptions: (enabled: boolean) => void;
  captionStyle: CaptionStyle;
  onChangeStyle: (style: CaptionStyle, nextConfig: CaptionStyleConfig) => void;
  captionConfig: CaptionStyleConfig;
  onChangeConfig: (nextConfig: CaptionStyleConfig) => void;
  cues: SubtitleCue[];
  onChangeCues: (nextCues: SubtitleCue[]) => void;
  onSeekToSeconds: (seconds: number) => void;
  onResetCues?: () => void;
  clipDuration: number;
  loadingCues?: boolean;
}

export const CaptionEditorPanel: React.FC<CaptionEditorPanelProps> = ({
  captionsEnabled,
  onToggleCaptions,
  captionStyle,
  onChangeStyle,
  captionConfig,
  onChangeConfig,
  cues,
  onChangeCues,
  onSeekToSeconds,
  onResetCues,
  clipDuration,
  loadingCues = false,
}) => {
  const handleSelectTemplate = (style: CaptionStyle) => {
    onChangeStyle(style, getDefaultCaptionConfig(style));
  };

  const handleUpdateCueText = (index: number, text: string) => {
    const next = cues.map((c) => (c.index === index ? { ...c, text } : c));
    onChangeCues(next);
  };

  const handleUpdateCueTime = (index: number, field: 'start' | 'end', rawVal: number) => {
    const safeVal = Math.max(0, Math.min(Math.max(clipDuration, 1), Number.isFinite(rawVal) ? rawVal : 0));
    const next = cues.map((c) => {
      if (c.index !== index) return c;
      if (field === 'start') {
        return {
          ...c,
          start: Number(safeVal.toFixed(2)),
          end: Math.max(Number((safeVal + 0.3).toFixed(2)), c.end),
        };
      }
      return {
        ...c,
        end: Math.max(Number((c.start + 0.3).toFixed(2)), Number(safeVal.toFixed(2))),
      };
    });
    onChangeCues(next);
  };

  const handleSplitCue = (index: number) => {
    onChangeCues(splitSubtitleCueAtIndex(cues, index));
  };

  const handleMergeCue = (index: number) => {
    onChangeCues(mergeSubtitleCueWithNext(cues, index));
  };

  const handleDeleteCue = (index: number) => {
    onChangeCues(normalizeSubtitleCues(cues.filter((c) => c.index !== index)));
  };

  const handleAddCue = () => {
    const lastEnd = cues.length > 0 ? cues[cues.length - 1].end : 0;
    const start = Number(Math.min(Math.max(0, clipDuration - 2), lastEnd).toFixed(2));
    const end = Number(Math.min(Math.max(start + 2, 2), Math.max(clipDuration, start + 2)).toFixed(2));
    const next: SubtitleCue[] = [
      ...cues,
      {
        index: cues.length + 1,
        start,
        end,
        text: 'New caption line',
      },
    ];
    onChangeCues(normalizeSubtitleCues(next));
  };

  return (
    <div className="space-y-5">
      {/* Enable Toggle */}
      <div className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0B0D17] p-3.5">
        <div>
          <p className="text-xs font-semibold text-[#F8FAFC]">Burn-in Captions</p>
          <p className="mt-0.5 text-[11px] text-[#94A3B8]">
            Rendered into MP4 with mobile safe margins & Malayalam font support.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={captionsEnabled}
          aria-label="Toggle burn-in captions"
          onClick={() => onToggleCaptions(!captionsEnabled)}
          className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            captionsEnabled
              ? 'bg-[#8B5CF6] text-[#F8FAFC]'
              : 'border border-white/15 bg-[#121626] text-[#94A3B8]'
          }`}
        >
          {captionsEnabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>

      {/* Phase 3 Templates */}
      <div className={captionsEnabled ? 'space-y-3' : 'pointer-events-none opacity-45 space-y-3'}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
            <Type className="h-3.5 w-3.5 text-[#38BDF8]" />
            Caption Templates
          </span>

          <select
            aria-label="Additional caption presets"
            value={
              (LEGACY_CAPTION_STYLES as readonly string[]).includes(captionStyle) ? captionStyle : ''
            }
            onChange={(e) => {
              if (e.target.value) {
                handleSelectTemplate(e.target.value as CaptionStyle);
              }
            }}
            className="rounded-md border border-white/15 bg-[#0B0D17] px-2 py-1 text-[11px] text-[#94A3B8] focus:border-[#8B5CF6] focus:outline-none"
          >
            <option value="">Classic Presets...</option>
            {LEGACY_CAPTION_STYLES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PHASE3_CAPTION_STYLES.map((style) => {
            const preset = getDefaultCaptionConfig(style);
            const active = captionStyle === style;
            return (
              <button
                key={style}
                type="button"
                onClick={() => handleSelectTemplate(style)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#8B5CF6] bg-[#8B5CF6]/15'
                    : 'border-white/10 bg-[#0B0D17] hover:border-white/25'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#F8FAFC]">{style}</p>
                  <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                    {preset.fontWeight} · {preset.position}
                  </p>
                </div>
                <span
                  className="ml-2 shrink-0 rounded px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    color: preset.primaryColor,
                    backgroundColor:
                      preset.backgroundColor === 'transparent' ? '#1E293B' : preset.backgroundColor,
                    borderBottom: `2px solid ${preset.highlightColor}`,
                  }}
                >
                  Aa
                </span>
              </button>
            );
          })}
        </div>

        {/* Visual Customization Controls */}
        <div className="rounded-lg border border-white/10 bg-[#0B0D17] p-3.5 space-y-3">
          <p className="text-xs font-semibold text-[#F8FAFC]">Typography & Position</p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cap-pos" className="block text-[11px] text-[#94A3B8]">
                Position
              </label>
              <select
                id="cap-pos"
                value={captionConfig.position}
                onChange={(e) =>
                  onChangeConfig({
                    ...captionConfig,
                    position: e.target.value as CaptionStyleConfig['position'],
                  })
                }
                className="mt-1 w-full rounded-md border border-white/15 bg-[#121626] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
              >
                <option value="bottom">Bottom Safe Zone</option>
                <option value="center">Center Frame</option>
                <option value="top">Top Safe Zone</option>
              </select>
            </div>

            <div>
              <label htmlFor="cap-weight" className="block text-[11px] text-[#94A3B8]">
                Font Weight
              </label>
              <select
                id="cap-weight"
                value={captionConfig.fontWeight}
                onChange={(e) =>
                  onChangeConfig({
                    ...captionConfig,
                    fontWeight: e.target.value as CaptionStyleConfig['fontWeight'],
                  })
                }
                className="mt-1 w-full rounded-md border border-white/15 bg-[#121626] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
              >
                <option value="normal">Regular</option>
                <option value="semibold">SemiBold</option>
                <option value="bold">Bold</option>
                <option value="extrabold">ExtraBold</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between text-[11px] text-[#94A3B8]">
                <label htmlFor="cap-font-size">Font Size</label>
                <span className="font-mono-tabular text-[#38BDF8]">{captionConfig.fontSize}%</span>
              </div>
              <input
                id="cap-font-size"
                type="range"
                min={70}
                max={150}
                step={2}
                value={captionConfig.fontSize}
                onChange={(e) =>
                  onChangeConfig({ ...captionConfig, fontSize: Number(e.target.value) })
                }
                className="mt-1 w-full accent-[#8B5CF6]"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-[#94A3B8]">
                <label htmlFor="cap-safe-margin">Safe Margin</label>
                <span className="font-mono-tabular text-[#38BDF8]">{captionConfig.safeMarginPct}%</span>
              </div>
              <input
                id="cap-safe-margin"
                type="range"
                min={6}
                max={30}
                step={1}
                value={captionConfig.safeMarginPct}
                onChange={(e) =>
                  onChangeConfig({ ...captionConfig, safeMarginPct: Number(e.target.value) })
                }
                className="mt-1 w-full accent-[#8B5CF6]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <label htmlFor="cap-color-primary" className="block text-[11px] text-[#94A3B8]">
                Text Color
              </label>
              <div className="mt-1 flex items-center gap-1.5 rounded-md border border-white/15 bg-[#121626] px-2 py-1">
                <input
                  id="cap-color-primary"
                  type="color"
                  value={captionConfig.primaryColor}
                  onChange={(e) =>
                    onChangeConfig({ ...captionConfig, primaryColor: e.target.value })
                  }
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="font-mono-tabular text-[11px] text-[#F8FAFC]">
                  {captionConfig.primaryColor}
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="cap-color-highlight" className="block text-[11px] text-[#94A3B8]">
                Accent
              </label>
              <div className="mt-1 flex items-center gap-1.5 rounded-md border border-white/15 bg-[#121626] px-2 py-1">
                <input
                  id="cap-color-highlight"
                  type="color"
                  value={captionConfig.highlightColor}
                  onChange={(e) =>
                    onChangeConfig({ ...captionConfig, highlightColor: e.target.value })
                  }
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="font-mono-tabular text-[11px] text-[#F8FAFC]">
                  {captionConfig.highlightColor}
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                <label htmlFor="cap-color-bg">Box</label>
                <button
                  type="button"
                  onClick={() =>
                    onChangeConfig({
                      ...captionConfig,
                      backgroundColor:
                        captionConfig.backgroundColor === 'transparent' ? '#0B0D17' : 'transparent',
                    })
                  }
                  className="text-[10px] text-[#38BDF8] hover:underline cursor-pointer"
                >
                  {captionConfig.backgroundColor === 'transparent' ? 'Add' : 'Clear'}
                </button>
              </div>
              <div className="mt-1 flex items-center gap-1.5 rounded-md border border-white/15 bg-[#121626] px-2 py-1">
                <input
                  id="cap-color-bg"
                  type="color"
                  value={
                    captionConfig.backgroundColor === 'transparent'
                      ? '#0B0D17'
                      : captionConfig.backgroundColor
                  }
                  onChange={(e) =>
                    onChangeConfig({ ...captionConfig, backgroundColor: e.target.value })
                  }
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="truncate font-mono-tabular text-[11px] text-[#F8FAFC]">
                  {captionConfig.backgroundColor === 'transparent'
                    ? 'None'
                    : captionConfig.backgroundColor}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Subtitle Cues Editor */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#F8FAFC]">
            Subtitle Cues ({cues.length})
          </span>
          <div className="flex items-center gap-2">
            {onResetCues && (
              <button
                type="button"
                onClick={onResetCues}
                className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#0B0D17] px-2.5 py-1 text-[11px] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={handleAddCue}
              className="inline-flex items-center gap-1 rounded-md bg-[#38BDF8]/15 px-2.5 py-1 text-[11px] font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/25 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Add Cue
            </button>
          </div>
        </div>

        {loadingCues ? (
          <div className="h-28 animate-pulse rounded-lg bg-[#0B0D17]" />
        ) : cues.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/15 bg-[#0B0D17] p-4 text-center text-xs text-[#94A3B8]">
            No subtitle cues loaded yet. Click &ldquo;Add Cue&rdquo; or run AI analysis to populate
            captions.
          </div>
        ) : (
          <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
            {cues.map((cue, idx) => {
              const wordCount = cue.text.trim().split(/\s+/).filter(Boolean).length;
              const canSplit = wordCount >= 2 && cue.end - cue.start >= 0.6;
              const canMerge = idx < cues.length - 1;

              return (
                <div
                  key={`${cue.index}-${idx}`}
                  className="rounded-lg border border-white/10 bg-[#0B0D17] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => onSeekToSeconds(cue.start)}
                      className="font-mono-tabular font-semibold text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      Cue #{cue.index} · {formatDuration(cue.start)}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <label className="sr-only" htmlFor={`cue-start-${cue.index}`}>
                        Cue {cue.index} start time
                      </label>
                      <input
                        id={`cue-start-${cue.index}`}
                        type="number"
                        step={0.1}
                        min={0}
                        value={cue.start}
                        onChange={(e) =>
                          handleUpdateCueTime(cue.index, 'start', Number(e.target.value))
                        }
                        className="w-16 rounded border border-white/15 bg-[#121626] px-1.5 py-0.5 font-mono-tabular text-[11px] text-[#F8FAFC]"
                      />
                      <span className="text-[#94A3B8]">→</span>
                      <label className="sr-only" htmlFor={`cue-end-${cue.index}`}>
                        Cue {cue.index} end time
                      </label>
                      <input
                        id={`cue-end-${cue.index}`}
                        type="number"
                        step={0.1}
                        min={0.3}
                        value={cue.end}
                        onChange={(e) =>
                          handleUpdateCueTime(cue.index, 'end', Number(e.target.value))
                        }
                        className="w-16 rounded border border-white/15 bg-[#121626] px-1.5 py-0.5 font-mono-tabular text-[11px] text-[#F8FAFC]"
                      />
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    aria-label={`Caption text for cue ${cue.index}`}
                    value={cue.text}
                    onChange={(e) => handleUpdateCueText(cue.index, e.target.value)}
                    className="font-caption-preview w-full rounded-md border border-white/10 bg-[#121626] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#8B5CF6] focus:outline-none"
                  />

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canSplit}
                        onClick={() => handleSplitCue(cue.index)}
                        className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#121626] px-2 py-1 text-[#94A3B8] hover:text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                      >
                        <Scissors className="h-3 w-3" />
                        Split
                      </button>
                      <button
                        type="button"
                        disabled={!canMerge}
                        onClick={() => handleMergeCue(cue.index)}
                        className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#121626] px-2 py-1 text-[#94A3B8] hover:text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                      >
                        <Combine className="h-3 w-3" />
                        Merge Next
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteCue(cue.index)}
                      aria-label={`Delete cue ${cue.index}`}
                      className="inline-flex items-center gap-1 text-[#94A3B8] hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
