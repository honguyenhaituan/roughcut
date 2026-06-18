import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { isJobActive, useArticleJob, type JobView } from './useArticleJob';

describe('isJobActive', () => {
  it('is true only for queued/running', () => {
    expect(isJobActive('queued')).toBe(true);
    expect(isJobActive('running')).toBe(true);
    expect(isJobActive('completed')).toBe(false);
    expect(isJobActive('failed')).toBe(false);
    expect(isJobActive(undefined)).toBe(false);
  });
});

describe('useArticleJob polling', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('re-fetches the job repeatedly while it is active', async () => {
    const active: JobView = {
      kind: 'plan',
      status: 'running',
      phase: 'planning',
      current: 0,
      total: 0,
      error: null,
    };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => active,
    }));
    vi.stubGlobal('fetch', fetchMock);

    // Isolate the SWR cache per test and force visible/online so polling isn't
    // paused by jsdom's document visibility.
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(
        SWRConfig,
        {
          value: {
            provider: () => new Map(),
            isVisible: () => true,
            isOnline: () => true,
          },
        },
        children,
      );

    const { unmount } = renderHook(() => useArticleJob('a1', active), {
      wrapper,
    });

    // The hook polls every 1.5s while the job is active, so a second network
    // fetch must land within a few seconds. Before the fix, useQuery's 20s
    // dedupingInterval clamps the poll and this never happens.
    await waitFor(
      () => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2),
      { timeout: 6000 },
    );

    unmount();
  }, 8000);
});
