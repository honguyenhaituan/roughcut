'use client';

import { type ReactNode } from 'react';
import type { JobView, SectionProgress } from '@/hooks/useArticleJob';
import { Icon } from './Icon';

// Each visible step maps 1:1 to a real workflow phase, in order. The active
// step's spinner is the "working" signal — there is no separate global bar.
const PLAN_STEPS: { phase: string; label: string }[] = [
  { phase: 'reading', label: 'Reading your notes' },
  { phase: 'segmenting', label: 'Breaking notes into pieces' },
  { phase: 'outlining', label: 'Building the outline' },
  { phase: 'finalizing', label: 'Finishing up' },
];
const PLAN_PHASES = PLAN_STEPS.map((s) => s.phase);

type RowState = 'done' | 'active' | 'pending' | 'error';

export function GenerationProgress({
  job,
  onRetry,
}: {
  job: JobView;
  onRetry: () => void;
}) {
  return (
    <div
      className="mx-auto max-w-xl px-4 py-20"
      role="status"
      aria-live="polite"
    >
      <div className="rounded-2xl border border-zinc-200 bg-white p-8">
        {job.status === 'failed' ? (
          <Failed message={job.error} onRetry={onRetry} />
        ) : job.kind === 'draft' ? (
          <DraftSteps job={job} />
        ) : (
          <PlanSteps phase={job.phase} />
        )}
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <span
      data-testid="step-spinner"
      aria-hidden="true"
      className="size-4 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-800"
    />
  );
}

function StepRow({
  state,
  index,
  children,
}: {
  state: RowState;
  index?: number;
  children: ReactNode;
}) {
  const stateLabel =
    state === 'active'
      ? 'In progress'
      : state === 'done'
        ? 'Done'
        : state === 'error'
          ? 'Failed'
          : 'Pending';
  return (
    <li className="flex items-center gap-3 py-1">
      <span className="flex size-5 shrink-0 items-center justify-center">
        <span className="sr-only">{stateLabel}: </span>
        {state === 'active' ? (
          <Spinner />
        ) : state === 'done' ? (
          <span className="flex size-5 items-center justify-center rounded-full bg-zinc-900 text-white">
            <Icon name="check" size={12} className="stroke-[3]" />
          </span>
        ) : state === 'error' ? (
          <span className="flex size-5 items-center justify-center rounded-full bg-red-100 text-xs font-medium text-red-600">
            !
          </span>
        ) : (
          <span className="flex size-5 items-center justify-center rounded-full bg-zinc-100 text-[11px] text-zinc-400">
            {index ?? ''}
          </span>
        )}
      </span>
      <span
        className={`text-sm ${
          state === 'active'
            ? 'font-medium text-zinc-800'
            : state === 'error'
              ? 'text-red-600'
              : state === 'done'
                ? 'text-zinc-500'
                : 'text-zinc-400'
        }`}
      >
        {children}
      </span>
    </li>
  );
}

function PlanSteps({ phase }: { phase: string | null }) {
  const idx = PLAN_PHASES.indexOf(phase ?? '');
  const activeIdx = idx === -1 ? 0 : idx;
  return (
    <div>
      <p className="mb-4 text-base font-medium text-zinc-800">
        Turning your notes into an outline…
      </p>
      <ol className="space-y-1">
        {PLAN_STEPS.map((step, i) => (
          <StepRow
            key={step.phase}
            index={i + 1}
            state={
              i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'pending'
            }
          >
            {step.label}
          </StepRow>
        ))}
      </ol>
    </div>
  );
}

function sectionState(status: SectionProgress['status']): RowState {
  return status === 'writing' ? 'active' : status;
}

function DraftSteps({ job }: { job: JobView }) {
  const sections = job.sections;
  // Legacy / in-flight jobs created before per-section tracking fall back to the
  // count-based bar so nothing breaks mid-migration.
  if (!sections || sections.length === 0) {
    return (
      <DraftBar current={Math.min(job.current, job.total)} total={job.total} />
    );
  }
  const done = sections.filter(
    (s) => s.status === 'done' || s.status === 'error',
  ).length;
  const pct = Math.round((done / sections.length) * 100);
  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <p className="text-base font-medium text-zinc-800">
          Writing your article…
        </p>
        <span className="shrink-0 text-sm text-zinc-500">
          {done} of {sections.length} written
        </span>
      </div>
      <ol className="space-y-1">
        {sections.map((s) => (
          <StepRow key={s.id} state={sectionState(s.status)}>
            {s.heading}
          </StepRow>
        ))}
        {job.phase === 'polishing' && (
          <StepRow state="active">Polishing the article…</StepRow>
        )}
      </ol>
      <div
        className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Drafting progress"
      >
        <div
          className="h-full rounded-full bg-zinc-900 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function Failed({
  message,
  onRetry,
}: {
  message: string | null;
  onRetry: () => void;
}) {
  return (
    <div className="text-center">
      <p className="mb-1 text-base font-medium text-zinc-800">
        Something went wrong
      </p>
      <p className="mb-6 max-w-md text-sm text-zinc-500">
        {message ?? 'The job failed. You can try again.'}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700"
      >
        Try again
      </button>
    </div>
  );
}

function DraftBar({ current, total }: { current: number; total: number }) {
  const pct = total ? Math.round((current / total) * 100) : 0;
  return (
    <div>
      <p className="mb-1 text-base font-medium text-zinc-800">
        Writing your article…
      </p>
      <p className="mb-4 text-sm text-zinc-500">
        Drafting section {current} of {total}
      </p>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-zinc-100"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Drafting progress"
      >
        <div
          className="h-full rounded-full bg-zinc-900 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
