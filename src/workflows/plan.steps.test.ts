import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  segmentStep,
  planStep,
  metadataStep,
  completePlan,
  failPlan,
} from './plan.steps';
import { articleRepository } from '@/server/repositories/article.repository';
import { jobService } from '@/server/services/job.service';
import * as parse from '@/server/services/parse.service';
import * as resegment from '@/server/services/resegment.service';
import * as generation from '@/server/services/generation.service';

vi.mock('@/server/repositories/article.repository', () => ({
  articleRepository: { findById: vi.fn(), updateById: vi.fn() },
}));
vi.mock('@/server/services/job.service', () => ({
  jobService: { setPhase: vi.fn(), complete: vi.fn(), fail: vi.fn() },
}));
vi.mock('@/server/services/parse.service', () => ({
  atomizeSources: vi.fn(),
}));
vi.mock('@/server/services/resegment.service', () => ({
  segmentAtoms: vi.fn(),
}));
vi.mock('@/server/services/generation.service', () => ({
  planOutline: vi.fn(),
  generateMetadata: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
const repo = vi.mocked(articleRepository);

describe('segmentStep', () => {
  it('runs reading then segmenting, persists segments and heading hints', async () => {
    repo.findById.mockResolvedValue({
      rawSources: [{ fileName: 'a.txt', text: 'hi' }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(parse.atomizeSources).mockReturnValue({
      atoms: [
        { text: 'Why Yunnan?', fileName: 'a.txt', kind: 'heading', para: 0 },
        { text: 'It is great.', fileName: 'a.txt', kind: 'prose', para: 1 },
      ],
      truncated: false,
    });
    vi.mocked(resegment.segmentAtoms).mockResolvedValue([
      { id: 'S1', text: 'It is great.', fileName: 'a.txt', kind: 'prose' },
    ]);

    await segmentStep('a1', 'j1');

    expect(jobService.setPhase).toHaveBeenCalledWith('j1', 'reading');
    expect(jobService.setPhase).toHaveBeenCalledWith('j1', 'segmenting');
    const [, data] = repo.updateById.mock.calls[0];
    expect(data.sourceSegments).toEqual([
      { id: 'S1', text: 'It is great.', fileName: 'a.txt', kind: 'prose' },
    ]);
    // Only heading atoms become hints.
    expect(data.headingHints).toEqual(['Why Yunnan?']);
  });
});

describe('planStep', () => {
  it('outlines from segments + heading hints and persists content + title', async () => {
    repo.findById.mockResolvedValue({
      sourceSegments: [{ id: 'S1', text: 'hi', fileName: 'a.txt' }],
      headingHints: ['Why Yunnan?'],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(generation.planOutline).mockResolvedValue({
      title: 'Trip',
      articleType: 'pocket_guide',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      content: { sections: [] } as any,
    });

    await planStep('a1', 'j1');

    expect(jobService.setPhase).toHaveBeenCalledWith('j1', 'outlining');
    expect(generation.planOutline).toHaveBeenCalledWith(
      [{ id: 'S1', text: 'hi', fileName: 'a.txt' }],
      ['Why Yunnan?'],
    );
    const [, data] = repo.updateById.mock.calls[0];
    expect(data.title).toBe('Trip');
  });

  it('passes [] hints when headingHints is null (legacy article)', async () => {
    repo.findById.mockResolvedValue({
      sourceSegments: [{ id: 'S1', text: 'hi', fileName: 'a.txt' }],
      headingHints: null,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(generation.planOutline).mockResolvedValue({
      title: 'T',
      articleType: 'pocket_guide',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      content: { sections: [] } as any,
    });
    await planStep('a1', 'j1');
    expect(generation.planOutline).toHaveBeenCalledWith(expect.anything(), []);
  });
});

describe('metadataStep', () => {
  it('merges generated metadata into the persisted content', async () => {
    repo.findById.mockResolvedValue({
      sourceSegments: [{ id: 'S1', text: 'hi', fileName: 'a.txt' }],
      content: {
        sections: [],
        keyFacts: [],
        bestFor: [],
        notFor: [],
        ethicsSafety: [],
        topTips: [],
        faq: [],
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(generation.generateMetadata).mockResolvedValue({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      keyFacts: [{ id: 'k1' }] as any,
      bestFor: [],
      notFor: [],
      ethicsSafety: [],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      topTips: [{ id: 't1' }] as any,
      faq: [],
    });

    await metadataStep('a1', 'j1');

    const [, data] = repo.updateById.mock.calls[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const content = data.content as any;
    expect(content.keyFacts).toHaveLength(1);
    expect(content.topTips).toHaveLength(1);
    // Outline-owned fields are untouched.
    expect(content.sections).toEqual([]);
  });
});

describe('completePlan', () => {
  it('marks planned, clears rawSources, completes the job', async () => {
    await completePlan('a1', 'j1');
    expect(jobService.setPhase).toHaveBeenCalledWith('j1', 'finalizing');
    const [, data] = repo.updateById.mock.calls[0];
    expect(data.status).toBe('planned');
    expect(data.rawSources).toBeDefined(); // Prisma.DbNull sentinel
    expect(jobService.complete).toHaveBeenCalledWith('j1');
  });
});

describe('failPlan', () => {
  it('records the failure on the job', async () => {
    await failPlan('j1', 'boom');
    expect(jobService.fail).toHaveBeenCalledWith('j1', 'boom');
  });
});
