import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { BackendJobSnapshot, JobStatus } from '../types/models';
import { isActiveJobStatus } from '../utils/validation';

const PIPELINE_STAGES: JobStatus[] = [
  'Uploaded',
  'Queued',
  'Preprocessing',
  'Transcribing',
  'Analyzing',
  'Selecting Clips',
  'Rendering',
  'Uploading Results',
  'Completed',
];

function resolveStageIndex(status: JobStatus): number {
  const normalized = status === 'queued_phase2' || status === 'pending'
    ? 'Queued'
    : status === 'processing'
      ? 'Analyzing'
      : status === 'completed'
        ? 'Completed'
        : status;
  const idx = PIPELINE_STAGES.indexOf(normalized as JobStatus);
  return idx >= 0 ? idx : 1;
}

interface ProcessingStatusPanelProps {
  job: BackendJobSnapshot;
  onRetry?: (jobId: string) => Promise<void> | void;
  onCancel?: (jobId: string) => Promise<void> | void;
}

export const ProcessingStatusPanel: React.FC<ProcessingStatusPanelProps> = ({
  job,
  onRetry,
  onCancel,
}) => {
  const active = isActiveJobStatus(job.status);
  const failed = job.status === 'Failed' || job.status === 'failed';
  const cancelled = job.status === 'Cancelled' || job.status === 'cancelled';
  const completed = job.status === 'Completed' || job.status === 'completed';
  const currentStageIndex = resolveStageIndex(job.status);

  return (
    <div
      className={`rounded-xl border p-6 ${
        failed
          ? 'border-rose-500/40 bg-rose-500/5'
          : completed
            ? 'border-emerald-500/30 bg-emerald-500/5'
            : 'border-[#38BDF8]/30 bg-[#0B0D17]'
      }`}
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="flex items-start gap-3">
          {active && <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[#38BDF8]" />}
          {completed && <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />}
          {(failed || cancelled) && (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                AI Video Processing: {job.status}
              </h3>
              <span className="font-mono-tabular text-xs font-semibold text-[#38BDF8]">
                {job.progress}%
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
              {job.stageMessage || 'Processing job initialized.'}
            </p>
            <p className="mt-1.5 text-[11px] text-[#94A3B8]">
              Model: <span className="text-[#F8FAFC]">{job.geminiModel}</span>
              <span aria-hidden="true"> · </span>
              Mode:{' '}
              <span className="text-[#F8FAFC]">
                {job.processingMode === 'cloud_tasks'
                  ? 'Cloud Tasks Distributed Worker'
                  : 'Development Async Worker (Background Node.js)'}
              </span>
              <span aria-hidden="true"> · </span>
              Attempt <span className="font-mono-tabular">{job.attemptCount}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {active && onCancel && (
            <button
              type="button"
              onClick={() => void onCancel(job.jobId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel Job
            </button>
          )}
          {failed && onRetry && (
            <button
              type="button"
              onClick={() => void onRetry(job.jobId)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry Processing
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-5">
        <div className="h-2 w-full overflow-hidden rounded-full bg-[#121626]">
          <div
            className={`h-full transition-all duration-300 ${
              failed ? 'bg-rose-500' : completed ? 'bg-emerald-400' : 'bg-[#8B5CF6]'
            }`}
            style={{ width: `${job.progress}%` }}
          />
        </div>
      </div>

      {/* Stage Stepper */}
      <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
        {PIPELINE_STAGES.map((stage, idx) => {
          const isDone = completed || (!failed && !cancelled && idx < currentStageIndex);
          const isCurrent = !completed && !failed && !cancelled && idx === currentStageIndex;
          return (
            <div
              key={stage}
              className={`rounded-lg border px-2.5 py-2 text-center text-[11px] font-medium transition-colors ${
                isCurrent
                  ? 'border-[#38BDF8]/60 bg-[#38BDF8]/10 text-[#F8FAFC]'
                  : isDone
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-white/10 bg-[#121626] text-[#94A3B8]'
              }`}
            >
              {stage}
            </div>
          );
        })}
      </div>

      {failed && job.errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200"
        >
          <p className="font-semibold">Processing Error</p>
          <p className="mt-1 leading-relaxed text-rose-200/90">{job.errorMessage}</p>
        </div>
      )}

      {active && (
        <p className="mt-4 text-xs text-[#94A3B8]">
          Processing runs asynchronously on the backend. You can leave this page or explore other
          sections and return anytime—results sync automatically to your workspace.
        </p>
      )}
    </div>
  );
};
