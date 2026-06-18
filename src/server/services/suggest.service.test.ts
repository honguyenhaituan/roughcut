import { describe, it, expect, vi } from 'vitest';
import { suggestRelatedSegments } from './suggest.service';
import type { Segment } from '@/server/validations/article.schema';

const segs: Segment[] = [
  { id: 'S1', text: 'Linden Centre stay', fileName: 'n.txt' },
  { id: 'S2', text: 'Rice terraces hike', fileName: 'n.txt' },
];

describe('suggestRelatedSegments', () => {
  it('returns ranker suggestions, keeping order and dropping unknown ids', async () => {
    const ranker = vi.fn(async () => [
      { id: 'S2', relevance: 'strong' as const },
      { id: 'GHOST', relevance: 'strong' as const },
      { id: 'S1', relevance: 'maybe' as const },
    ]);
    const out = await suggestRelatedSegments(
      { heading: 'Things to do', intent: '', segments: segs },
      ranker,
    );
    expect(out).toEqual([
      { id: 'S2', relevance: 'strong' },
      { id: 'S1', relevance: 'maybe' },
    ]);
  });

  it('dedupes repeated ids', async () => {
    const ranker = vi.fn(async () => [
      { id: 'S1', relevance: 'strong' as const },
      { id: 'S1', relevance: 'maybe' as const },
    ]);
    const out = await suggestRelatedSegments(
      { heading: 'Stay', intent: '', segments: segs },
      ranker,
    );
    expect(out).toEqual([{ id: 'S1', relevance: 'strong' }]);
  });

  it('returns [] for an empty heading without calling the ranker', async () => {
    const ranker = vi.fn();
    expect(
      await suggestRelatedSegments(
        { heading: '   ', intent: '', segments: segs },
        ranker,
      ),
    ).toEqual([]);
    expect(ranker).not.toHaveBeenCalled();
  });

  it('returns [] when the ranker throws', async () => {
    const ranker = vi.fn(async () => {
      throw new Error('llm down');
    });
    expect(
      await suggestRelatedSegments(
        { heading: 'Stay', intent: '', segments: segs },
        ranker,
      ),
    ).toEqual([]);
  });
});
