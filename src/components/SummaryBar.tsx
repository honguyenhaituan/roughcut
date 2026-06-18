'use client';

import type { ArticleContent } from '@/types';
import { contentStats } from '@/lib/article-content';
import { Tooltip } from './Tooltip';

interface Props {
  content: ArticleContent;
  /** Extra classes on the root — callers control where/when it shows (e.g.
   *  "hidden lg:flex" in the header, "lg:hidden" inline on mobile). */
  className?: string;
  /** When set, the unverified count becomes a button that jumps to the next
   *  AI-added, still-unverified claim. */
  onJumpUnverified?: () => void;
}

/** Compact provenance health for the workspace: grounded ratio + counters. */
export function SummaryBar({ content, className, onJumpUnverified }: Props) {
  const { sourced, unverified, gaps, groundedPct, total } =
    contentStats(content);
  // Bar widths as a share of all written claims.
  const sourcedPct = total === 0 ? 0 : (sourced / total) * 100;
  const unverifiedPct = total === 0 ? 0 : (unverified / total) * 100;

  return (
    <div className={`flex items-center gap-3 text-xs ${className ?? ''}`}>
      <Tooltip
        tone="green"
        label={`${groundedPct}% of written claims are grounded in your source notes`}
      >
        <span className="flex items-center gap-1.5 text-zinc-600">
          <span className="font-medium text-zinc-700">{groundedPct}%</span>
          <span className="hidden text-zinc-500 sm:inline">grounded</span>
          <span
            className="relative h-1.5 w-16 overflow-hidden rounded-full bg-zinc-200"
            aria-hidden="true"
          >
            <span
              className="absolute inset-y-0 left-0 bg-green-500"
              style={{ width: `${sourcedPct}%` }}
            />
            <span
              className="absolute inset-y-0 bg-amber-400"
              style={{
                left: `${100 - unverifiedPct}%`,
                width: `${unverifiedPct}%`,
              }}
            />
          </span>
        </span>
      </Tooltip>

      <span className="h-3 w-px bg-zinc-200" aria-hidden="true" />

      <Tooltip
        tone="green"
        label="Green — grounded claims backed by your source notes"
      >
        <span className="flex items-center gap-1 text-zinc-500">
          <span className="size-1.5 rounded-full bg-green-500" />
          {sourced}
        </span>
      </Tooltip>

      <Tooltip
        tone="amber"
        label={
          unverified > 0
            ? 'Amber — AI-added claims not in your notes, still unverified. Click to jump to the next one.'
            : 'Amber — AI-added claims not in your notes, still unverified'
        }
      >
        {onJumpUnverified && unverified > 0 ? (
          <button
            type="button"
            onClick={onJumpUnverified}
            aria-label={`Jump to the next of ${unverified} unverified AI-added claims`}
            className="flex items-center gap-1 rounded font-medium text-amber-600 transition hover:bg-amber-50"
          >
            <span className="size-1.5 rounded-full bg-amber-500" />
            {unverified}
          </button>
        ) : (
          <span
            className={`flex items-center gap-1 ${
              unverified > 0 ? 'font-medium text-amber-600' : 'text-zinc-500'
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                unverified > 0 ? 'bg-amber-500' : 'bg-zinc-300'
              }`}
            />
            {unverified}
          </span>
        )}
      </Tooltip>

      <Tooltip
        tone="zinc"
        label="Open questions still to resolve before publishing"
      >
        <span className="flex items-center gap-1 text-zinc-500">
          <span className="size-1.5 rounded-full bg-zinc-400" />
          {gaps}
        </span>
      </Tooltip>
    </div>
  );
}
