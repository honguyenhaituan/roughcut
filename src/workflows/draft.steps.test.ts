import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  draftLeafStep,
  finalizeDraft,
  polishStep,
  type DraftedLeaf,
} from './draft.steps';
import { articleRepository } from '@/server/repositories/article.repository';
import { jobService } from '@/server/services/job.service';
import * as generation from '@/server/services/generation.service';
import { env } from '@/helpers/env';
import type { Leaf } from '@/server/services/draft-leaves';

vi.mock('@/server/repositories/article.repository', () => ({
  articleRepository: { findById: vi.fn(), updateById: vi.fn() },
}));
vi.mock('@/server/services/job.service', () => ({
  jobService: { setPhase: vi.fn(), complete: vi.fn(), bumpProgress: vi.fn() },
}));
vi.mock('@/server/services/generation.service', () => ({
  draftSubsection: vi.fn(),
  polishArticle: vi.fn(),
}));
vi.mock('@/helpers/env', () => ({ env: { polishEnabled: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());
const repo = vi.mocked(articleRepository);

const leaf = (over: Partial<Leaf> = {}): Leaf => ({
  id: 'sub1',
  heading: 'Rice terraces',
  sectionId: 'sec1',
  sectionHeading: 'Things to do',
  isSubsection: true,
  ...over,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const article = (sections: any[]): any => ({
  content: {
    intro: { text: 'intro' },
    sections,
    keyFacts: [],
    bestFor: [],
    notFor: [],
    ethicsSafety: [],
    topTips: [],
    faq: [],
  },
  sourceSegments: [],
});

describe('draftLeafStep', () => {
  it('drafts a subsection leaf and bumps progress', async () => {
    repo.findById.mockResolvedValue(
      article([
        {
          id: 'sec1',
          heading: 'Things to do',
          intent: 'do',
          body: [],
          subsections: [
            {
              id: 'sub1',
              heading: 'Rice terraces',
              intent: 'see them',
              sourceSegmentIds: [],
              body: [],
            },
            { id: 'sub2', heading: 'Homestay', intent: 'sleep', body: [] },
          ],
        },
      ]),
    );
    vi.mocked(generation.draftSubsection).mockResolvedValue([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: 'c1', text: 'prose' } as any,
    ]);

    const res = await draftLeafStep('a1', 'j1', leaf());

    expect(res).toEqual({
      leafId: 'sub1',
      body: expect.any(Array),
      draftError: false,
    });
    expect(res.body).toHaveLength(1);
    // Sibling one-liners and parent context are passed through.
    const callArg = vi.mocked(generation.draftSubsection).mock.calls[0][0];
    expect(callArg.sectionHeading).toBe('Things to do');
    expect(callArg.siblingHeadings).toEqual(['Rice terraces', 'Homestay']);
    expect(callArg.articleIntro).toBe('intro');
    expect(jobService.bumpProgress).toHaveBeenCalledWith('j1');
  });

  it('drafts a section-as-leaf (no subsections)', async () => {
    repo.findById.mockResolvedValue(
      article([{ id: 'sec1', heading: 'Intro', intent: 'open', body: [] }]),
    );
    vi.mocked(generation.draftSubsection).mockResolvedValue([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: 'c1', text: 'prose' } as any,
    ]);
    const res = await draftLeafStep(
      'a1',
      'j1',
      leaf({ id: 'sec1', heading: 'Intro', isSubsection: false }),
    );
    expect(res.leafId).toBe('sec1');
    expect(res.draftError).toBe(false);
    const callArg = vi.mocked(generation.draftSubsection).mock.calls[0][0];
    expect(callArg.siblingHeadings).toEqual([]);
  });

  it('returns draftError without throwing when drafting fails', async () => {
    repo.findById.mockResolvedValue(
      article([
        {
          id: 'sec1',
          heading: 'Things to do',
          intent: 'do',
          body: [],
          subsections: [
            {
              id: 'sub1',
              heading: 'Rice terraces',
              intent: 'see',
              sourceSegmentIds: [],
              body: [],
            },
          ],
        },
      ]),
    );
    vi.mocked(generation.draftSubsection).mockRejectedValue(new Error('llm'));
    const res = await draftLeafStep('a1', 'j1', leaf());
    expect(res.draftError).toBe(true);
    expect(res.body).toEqual([]);
    expect(jobService.bumpProgress).toHaveBeenCalledWith('j1');
  });

  it('returns draftError when the leaf is missing from content', async () => {
    repo.findById.mockResolvedValue(article([]));
    const res = await draftLeafStep('a1', 'j1', leaf({ id: 'gone' }));
    expect(res.draftError).toBe(true);
    expect(jobService.bumpProgress).toHaveBeenCalledWith('j1');
  });
});

describe('finalizeDraft', () => {
  it('writes subsection bodies and marks ready', async () => {
    repo.findById.mockResolvedValue(
      article([
        {
          id: 'sec1',
          heading: 'Things to do',
          body: [],
          subsections: [
            { id: 'sub1', heading: 'Rice terraces', body: [] },
            { id: 'sub2', heading: 'Homestay', body: [] },
          ],
        },
      ]),
    );
    const drafted: DraftedLeaf[] = [
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { leafId: 'sub1', body: [{ id: 'c1' }] as any, draftError: false },
      { leafId: 'sub2', body: [], draftError: true },
    ];
    await finalizeDraft('a1', 'j1', drafted);
    const [, data] = repo.updateById.mock.calls[0];
    expect(data.status).toBe('ready');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const content = data.content as any;
    expect(content.sections[0].subsections[0].body).toHaveLength(1);
    expect(content.sections[0].subsections[0].draftError).toBe(false);
    expect(content.sections[0].subsections[1].draftError).toBe(true);
    // finalizeDraft does NOT complete the job — polishStep does.
    expect(jobService.complete).not.toHaveBeenCalled();
  });

  it('writes a section-as-leaf body when the section has no subsections', async () => {
    repo.findById.mockResolvedValue(
      article([{ id: 'sec1', heading: 'Intro', body: [] }]),
    );
    await finalizeDraft('a1', 'j1', [
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { leafId: 'sec1', body: [{ id: 'c1' }] as any, draftError: false },
    ]);
    const [, data] = repo.updateById.mock.calls[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const content = data.content as any;
    expect(content.sections[0].body).toHaveLength(1);
    expect(content.sections[0].draftError).toBe(false);
  });
});

describe('polishStep', () => {
  it('skips polish and completes the job when disabled', async () => {
    vi.mocked(env.polishEnabled).mockReturnValue(false);
    await polishStep('a1', 'j1');
    expect(generation.polishArticle).not.toHaveBeenCalled();
    expect(repo.updateById).not.toHaveBeenCalled();
    expect(jobService.complete).toHaveBeenCalledWith('j1');
  });

  it('polishes, persists, sets phase, and completes when enabled', async () => {
    vi.mocked(env.polishEnabled).mockReturnValue(true);
    repo.findById.mockResolvedValue(article([{ id: 'sec1', body: [] }]));
    vi.mocked(generation.polishArticle).mockResolvedValue(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { sections: [{ id: 'sec1', body: [{ id: 'p1' }] }] } as any,
    );
    await polishStep('a1', 'j1');
    expect(jobService.setPhase).toHaveBeenCalledWith('j1', 'polishing');
    const [, data] = repo.updateById.mock.calls[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((data.content as any).sections[0].body).toHaveLength(1);
    expect(jobService.complete).toHaveBeenCalledWith('j1');
  });

  it('falls back to unpolished content and still completes when polish throws', async () => {
    vi.mocked(env.polishEnabled).mockReturnValue(true);
    repo.findById.mockResolvedValue(article([{ id: 'sec1', body: [] }]));
    vi.mocked(generation.polishArticle).mockRejectedValue(new Error('llm'));
    await polishStep('a1', 'j1');
    // No content write on failure — the finalized draft stands.
    expect(repo.updateById).not.toHaveBeenCalled();
    expect(jobService.complete).toHaveBeenCalledWith('j1');
  });
});
