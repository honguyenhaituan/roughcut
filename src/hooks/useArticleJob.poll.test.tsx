import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { useArticleJob, type JobView } from './useArticleJob';

const completedPlan: JobView = {
  kind: 'plan',
  status: 'completed',
  phase: 'planning',
  current: 0,
  total: 0,
  error: null,
};

const activeDraft: JobView = {
  kind: 'draft',
  status: 'running',
  phase: 'drafting',
  current: 0,
  total: 2,
  error: null,
  sections: [
    { id: 's1', heading: 'A', status: 'writing' },
    { id: 's2', heading: 'B', status: 'pending' },
  ],
};

let server: JobView | null = completedPlan;
const fetchMock = vi.fn(async (url: string) => ({
  ok: true,
  status: 200,
  json: async () => (url.includes('/job') ? server : null),
}));

beforeEach(() => {
  server = completedPlan;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(
    SWRConfig,
    { value: { provider: () => new Map() } },
    children,
  );

const jobCalls = () =>
  fetchMock.mock.calls.filter(([u]) => String(u).includes('/job')).length;

describe('useArticleJob polling', () => {
  it('keeps polling after the job transitions to active mid-session', async () => {
    const { result } = renderHook(() => useArticleJob('a1', completedPlan), {
      wrapper,
    });
    // Let SWR's one-shot mount revalidation settle.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    // Inactive (completed) job: advancing time must NOT keep polling.
    const baseline = jobCalls();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(jobCalls()).toBe(baseline);

    // Draft starts mid-session: server now returns an active job and the view
    // calls refresh() (exactly what triggerDraft does).
    server = activeDraft;
    await act(async () => {
      await result.current.refresh();
    });
    const afterStart = jobCalls();

    // The job is active, so polling should fire repeatedly (~3x in 5s @1.5s).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(jobCalls()).toBeGreaterThan(afterStart + 1);

    // When the job completes, polling must stop.
    server = { ...activeDraft, status: 'completed' };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    const afterComplete = jobCalls();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(jobCalls()).toBe(afterComplete);
  });
});
