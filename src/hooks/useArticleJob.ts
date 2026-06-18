'use client';

import { useState } from 'react';
import { useQuery } from '@/hooks/useQuery';

export type JobKind = 'plan' | 'draft';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type SectionStatus = 'pending' | 'writing' | 'done' | 'error';

export interface SectionProgress {
  id: string;
  heading: string;
  status: SectionStatus;
}

export interface JobView {
  kind: JobKind;
  status: JobStatus;
  phase: string | null;
  current: number;
  total: number;
  error: string | null;
  // Per-section progress for draft jobs; undefined for plan jobs.
  sections?: SectionProgress[];
}

export function isJobActive(status: JobStatus | undefined): boolean {
  return status === 'queued' || status === 'running';
}

/**
 * Polls the latest job for an article while it is active (queued/running) and
 * stops once it is terminal. Seeded with the server-fetched job so the first
 * render — and any F5 — is correct without a round-trip.
 *
 * Polling is driven by a numeric `refreshInterval` (0 ↔ 1500) derived from
 * `active` state, NOT the function form. The React Compiler (reactCompiler:
 * true) memoizes an inline `refreshInterval` function to a stable identity, and
 * SWR only restarts a stopped poll when that value/identity changes — so a job
 * that goes active mid-session (drafting starts without a reload) would never
 * resume polling. A number that flips 0→1500 re-runs SWR's polling effect
 * reliably. `active` is kept in sync on every fetch via onSuccess.
 */
export function useArticleJob(articleId: string, initial: JobView | null) {
  const [active, setActive] = useState(() => isJobActive(initial?.status));
  const { data, mutate } = useQuery<JobView | null>(
    `/api/articles/${articleId}/job`,
    {
      fallbackData: initial,
      refreshInterval: active ? 1500 : 0,
      // useQuery defaults dedupingInterval to 20s, which would otherwise clamp
      // the 1.5s poll (SWR skips refreshes inside the deduping window).
      dedupingInterval: 0,
      onSuccess: (job) => setActive(isJobActive(job?.status)),
    },
  );
  return { job: data ?? null, refresh: mutate };
}
