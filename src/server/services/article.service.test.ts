import { describe, it, expect, vi, beforeEach } from 'vitest';
import { articleService } from './article.service';
import { articleRepository } from '@/server/repositories/article.repository';
import { parseFiles } from '@/server/services/parse.service';
import { jobService } from '@/server/services/job.service';
import {
  draftSubsection,
  resolveProvenance,
} from '@/server/services/generation.service';
import type { ArticleContent } from '@/server/validations/article.schema';

vi.mock('@/server/repositories/article.repository', () => ({
  articleRepository: {
    findByIdForUser: vi.fn(),
    findByPublicId: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));
vi.mock('@/server/services/parse.service', () => ({ parseFiles: vi.fn() }));
vi.mock('@/server/services/media.service', () => ({
  mediaService: { uploadExtracted: vi.fn() },
}));
vi.mock('@/server/services/job.service', () => ({
  jobService: {
    startGuarded: vi.fn(),
    setTotal: vi.fn(),
    seedSections: vi.fn(),
  },
}));
vi.mock('@/server/services/generation.service', () => ({
  resolveProvenance: vi.fn(),
  draftSubsection: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
const repo = vi.mocked(articleRepository);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const row = (over: Record<string, unknown> = {}): any => ({
  id: 'a1',
  userId: 'u1',
  title: 'T',
  articleType: 'pocket_guide',
  status: 'ready',
  content: {},
  sourceSegments: [],
  media: [],
  published: false,
  publishedAt: null,
  publicId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

describe('articleService.publish', () => {
  it('generates a publicId and sets the publish flags on first publish', async () => {
    repo.findByIdForUser.mockResolvedValue(row());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);
    const { publicId } = await articleService.publish('a1', 'u1');
    expect(publicId).toMatch(/.+/);
    const data = repo.update.mock.calls[0][2];
    expect(data).toMatchObject({ published: true, publicId });
    expect(data.publishedAt).toBeInstanceOf(Date);
  });

  it('reuses an existing publicId', async () => {
    repo.findByIdForUser.mockResolvedValue(row({ publicId: 'fixed-token' }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);
    const { publicId } = await articleService.publish('a1', 'u1');
    expect(publicId).toBe('fixed-token');
  });

  it('throws NOT_FOUND when the article is not owned', async () => {
    repo.findByIdForUser.mockResolvedValue(null);
    await expect(articleService.publish('a1', 'u1')).rejects.toThrow(
      'NOT_FOUND',
    );
  });
});

describe('articleService.unpublish', () => {
  it('clears published but keeps publicId', async () => {
    repo.findByIdForUser.mockResolvedValue(
      row({ published: true, publicId: 'tok' }),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);
    await articleService.unpublish('a1', 'u1');
    const data = repo.update.mock.calls[0][2];
    expect(data).toMatchObject({ published: false });
    expect(data.publicId).toBeUndefined();
  });

  it('throws NOT_FOUND when the article is not owned', async () => {
    repo.findByIdForUser.mockResolvedValue(null);
    await expect(articleService.unpublish('a1', 'u1')).rejects.toThrow(
      'NOT_FOUND',
    );
  });
});

describe('articleService.update', () => {
  it('passes a valid status through to the repository', async () => {
    repo.findByIdForUser.mockResolvedValue(row({ sourceSegments: [] }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);
    await articleService.update('a1', 'u1', { status: 'planned' });
    const data = repo.update.mock.calls[0][2];
    expect(data).toMatchObject({ status: 'planned' });
  });

  it('rejects an unknown status without writing', async () => {
    repo.findByIdForUser.mockResolvedValue(row({ sourceSegments: [] }));
    await expect(
      articleService.update('a1', 'u1', { status: 'bogus' }),
    ).rejects.toThrow();
    expect(repo.update).not.toHaveBeenCalled();
  });
});

describe('articleService.getPublic', () => {
  it('returns a safe projection (title/content/media + byline meta) for a published article', async () => {
    repo.findByPublicId.mockResolvedValue(
      row({ published: true, publicId: 'tok', title: 'Hi' }),
    );
    const res = await articleService.getPublic('tok');
    expect(res).toEqual({
      title: 'Hi',
      content: {},
      media: [],
      articleType: 'pocket_guide',
      publishedAt: null,
    });
    // The raw notes and ownership must never reach the public payload.
    expect(res).not.toHaveProperty('userId');
    expect(res).not.toHaveProperty('sourceSegments');
  });

  it('returns null when not found / unpublished', async () => {
    repo.findByPublicId.mockResolvedValue(null);
    expect(await articleService.getPublic('nope')).toBeNull();
  });
});

describe('articleService.createShellFromFiles', () => {
  it('creates a planning shell, stores rawSources, and starts a plan job', async () => {
    vi.mocked(parseFiles).mockResolvedValue({
      segments: [{ id: 'S1', text: 'hi', fileName: 'a.txt' }],
      sources: [{ fileName: 'a.txt', text: 'hi' }],
      images: [],
      truncated: false,
      skipped: [],
    });
    repo.create.mockResolvedValue(row({ id: 'a9', status: 'planning' }));
    vi.mocked(jobService.startGuarded).mockResolvedValue(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: 'job9' } as any,
    );
    const res = await articleService.createShellFromFiles('u1', [
      { name: 'a.txt', buffer: Buffer.from('hi'), mimeType: 'text/plain' },
    ]);
    expect(res).toEqual({
      articleId: 'a9',
      jobId: 'job9',
      truncated: false,
      skipped: [],
    });
    const createArg = repo.create.mock.calls[0][0];
    expect(createArg.status).toBe('planning');
    expect(createArg.rawSources).toEqual([{ fileName: 'a.txt', text: 'hi' }]);
    expect(jobService.startGuarded).toHaveBeenCalledWith('a9', 'plan');
  });

  it('throws before creating a row when there is no usable text', async () => {
    vi.mocked(parseFiles).mockResolvedValue({
      segments: [],
      sources: [],
      images: [],
      truncated: false,
      skipped: [{ name: 'x', reason: 'Unsupported file type' }],
    });
    await expect(articleService.createShellFromFiles('u1', [])).rejects.toThrow(
      'Unsupported file type',
    );
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe('articleService.beginDraft', () => {
  it('starts a draft job sized to the leaves and returns them', async () => {
    repo.findByIdForUser.mockResolvedValue(
      row({
        content: {
          sections: [
            {
              id: 's1',
              heading: 'Things to do',
              subsections: [
                { id: 'sub1', heading: 'Rice terraces' },
                { id: 'sub2', heading: 'Homestay' },
              ],
            },
            { id: 's2', heading: 'Intro' },
          ],
        },
      }),
    );
    vi.mocked(jobService.startGuarded).mockResolvedValue(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: 'job1' } as any,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    const res = await articleService.beginDraft('a1', 'u1', ['s1']);

    // Only section s1's two subsections are leaves; s2 was not targeted.
    expect(res).toEqual({
      jobId: 'job1',
      leaves: [
        {
          id: 'sub1',
          heading: 'Rice terraces',
          sectionId: 's1',
          sectionHeading: 'Things to do',
          isSubsection: true,
        },
        {
          id: 'sub2',
          heading: 'Homestay',
          sectionId: 's1',
          sectionHeading: 'Things to do',
          isSubsection: true,
        },
      ],
    });
    expect(jobService.setTotal).toHaveBeenCalledWith('job1', 2);
    expect(jobService.seedSections).toHaveBeenCalledWith('job1', [
      { id: 'sub1', heading: 'Rice terraces', status: 'pending' },
      { id: 'sub2', heading: 'Homestay', status: 'pending' },
    ]);
    expect(repo.update).toHaveBeenCalledWith('a1', 'u1', {
      status: 'drafting',
    });
  });

  it('throws NOT_FOUND when the article is not owned', async () => {
    repo.findByIdForUser.mockResolvedValue(null);
    await expect(articleService.beginDraft('a1', 'u1')).rejects.toThrow(
      'NOT_FOUND',
    );
  });
});

describe('articleService.beginReplan', () => {
  it('starts a new plan job and sets planning when rawSources exist', async () => {
    repo.findByIdForUser.mockResolvedValue(
      row({ status: 'planning', rawSources: [{ fileName: 'a', text: 'b' }] }),
    );
    vi.mocked(jobService.startGuarded).mockResolvedValue(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: 'job2' } as any,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);
    const res = await articleService.beginReplan('a1', 'u1');
    expect(res).toEqual({ jobId: 'job2' });
    expect(repo.update).toHaveBeenCalledWith('a1', 'u1', {
      status: 'planning',
    });
  });

  it('throws NO_RAW_SOURCES when there is nothing to replan', async () => {
    repo.findByIdForUser.mockResolvedValue(row({ rawSources: null }));
    await expect(articleService.beginReplan('a1', 'u1')).rejects.toThrow(
      'NO_RAW_SOURCES',
    );
  });
});

const sectionContent = () => ({
  hookSubtitle: {
    id: 'h1',
    text: 'Hook text',
    sourceSegmentIds: [],
    provenance: 'ai_added' as const,
    verified: false,
  },
  intro: {
    id: 'i1',
    text: 'intro',
    sourceSegmentIds: [],
    provenance: 'ai_added' as const,
    verified: false,
  },
  sections: [
    {
      id: 's1',
      heading: 'Section One',
      intent: 'Describe X',
      sourceSegmentIds: ['seg1'],
      body: [],
      imageId: null,
      subsections: [
        {
          id: 'ss1',
          heading: 'Sub One',
          intent: 'detail',
          sourceSegmentIds: ['seg1'],
          imageId: null,
          body: [],
        },
      ],
    },
    {
      id: 's2',
      heading: 'Section Two',
      intent: 'Describe Y',
      sourceSegmentIds: [],
      body: [],
      imageId: null,
    },
  ],
  keyFacts: [],
  bestFor: [],
  notFor: [],
  ethicsSafety: [],
  topTips: [],
  faq: [],
  openQuestions: [],
  unassignedSegments: [],
  isTravelExperience: true,
  heroImageId: null,
});

describe('articleService.regenerateSection', () => {
  it('drafts a named subsection body and clears its draftError', async () => {
    const content = sectionContent();
    repo.findByIdForUser
      .mockResolvedValueOnce(
        row({
          status: 'ready',
          content,
          sourceSegments: [{ id: 'seg1', text: 'hi', fileName: 'a.txt' }],
        }),
      )
      .mockResolvedValueOnce(row({ status: 'ready', content }));
    const newBody = [
      {
        id: 'c1',
        text: 'drafted',
        sourceSegmentIds: ['seg1'],
        provenance: 'sourced' as const,
        verified: false,
      },
    ];
    vi.mocked(draftSubsection).mockResolvedValue(newBody);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    await articleService.regenerateSection('a1', 'u1', 's1', 'ss1');

    const updateArg = repo.update.mock.calls[0][2];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updatedContent = updateArg.content as any;
    const s1 = updatedContent.sections.find(
      (s: { id: string }) => s.id === 's1',
    );
    const ss1 = s1.subsections.find((x: { id: string }) => x.id === 'ss1');
    expect(ss1.body).toEqual(newBody);
    expect(ss1.draftError).toBe(false);
    expect(updateArg.status).toBeUndefined();
    expect(repo.findByIdForUser).toHaveBeenCalledTimes(2);

    // draftSubsection received the subsection heading/intent + sibling context
    const arg = vi.mocked(draftSubsection).mock.calls[0][0];
    expect(arg.heading).toBe('Sub One');
    expect(arg.sectionHeading).toBe('Section One');
    expect(arg.segments).toEqual([
      { id: 'seg1', text: 'hi', fileName: 'a.txt' },
    ]);
  });

  it('drafts every subsection when no subsectionId is given', async () => {
    const content = sectionContent();
    // give s1 two subsections
    content.sections[0].subsections = [
      {
        id: 'ss1',
        heading: 'Sub One',
        intent: 'detail',
        sourceSegmentIds: ['seg1'],
        imageId: null,
        body: [],
      },
      {
        id: 'ss2',
        heading: 'Sub Two',
        intent: 'detail2',
        sourceSegmentIds: [],
        imageId: null,
        body: [],
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any;
    repo.findByIdForUser
      .mockResolvedValueOnce(
        row({
          status: 'ready',
          content,
          sourceSegments: [{ id: 'seg1', text: 'hi', fileName: 'a.txt' }],
        }),
      )
      .mockResolvedValueOnce(row({ status: 'ready', content }));
    vi.mocked(draftSubsection).mockResolvedValue([
      {
        id: 'c1',
        text: 'd',
        sourceSegmentIds: [],
        provenance: 'ai_added' as const,
        verified: false,
      },
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    await articleService.regenerateSection('a1', 'u1', 's1');

    expect(vi.mocked(draftSubsection)).toHaveBeenCalledTimes(2);
    // No full-pool fallback: ss2 has no assigned ids, must call with segments: []
    const ss2Call = vi
      .mocked(draftSubsection)
      .mock.calls.find((c) => c[0].heading === 'Sub Two');
    expect(ss2Call![0].segments).toEqual([]);
  });

  it('calls draftSubsection with segments:[] (no fallback) when a subsection has no assigned ids', async () => {
    const content = sectionContent();
    // ss1 has no assigned source segments
    content.sections[0].subsections![0].sourceSegmentIds = [];
    repo.findByIdForUser
      .mockResolvedValueOnce(
        row({
          status: 'ready',
          content,
          sourceSegments: [{ id: 'seg1', text: 'hi', fileName: 'a.txt' }],
        }),
      )
      .mockResolvedValueOnce(row({ status: 'ready', content }));
    vi.mocked(draftSubsection).mockResolvedValue([]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    await articleService.regenerateSection('a1', 'u1', 's1', 'ss1');

    const arg = vi.mocked(draftSubsection).mock.calls[0][0];
    expect(arg.segments).toEqual([]);
  });

  it('regenerates a subsection-less section as its own leaf', async () => {
    const content = sectionContent();
    // s2 has no subsections
    const seg2 = { id: 'seg2', text: 'notes', fileName: 'b.txt' };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (content.sections[1] as any).sourceSegmentIds = ['seg2'];
    repo.findByIdForUser
      .mockResolvedValueOnce(
        row({
          status: 'ready',
          content,
          sourceSegments: [{ id: 'seg1', text: 'hi', fileName: 'a.txt' }, seg2],
        }),
      )
      .mockResolvedValueOnce(row({ status: 'ready', content }));
    const newBody = [
      {
        id: 'c2',
        text: 'flat section drafted',
        sourceSegmentIds: ['seg2'],
        provenance: 'sourced' as const,
        verified: false,
      },
    ];
    vi.mocked(draftSubsection).mockResolvedValue(newBody);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    await articleService.regenerateSection('a1', 'u1', 's2');

    expect(vi.mocked(draftSubsection)).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(draftSubsection).mock.calls[0][0];
    expect(arg.heading).toBe('Section Two');
    expect(arg.sectionHeading).toBe('Section Two');
    expect(arg.segments).toEqual([seg2]);

    const updateArg = repo.update.mock.calls[0][2];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updatedContent = updateArg.content as any;
    const s2 = updatedContent.sections.find(
      (s: { id: string }) => s.id === 's2',
    );
    expect(s2.body).toEqual(newBody);
    expect(s2.draftError).toBe(false);
  });

  it('sets draftError:true on a subsection-less section when draftSubsection throws', async () => {
    const content = sectionContent();
    const existingBody = [
      {
        id: 'old',
        text: 'old body',
        sourceSegmentIds: [],
        provenance: 'ai_added' as const,
        verified: false,
      },
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (content.sections[1] as any).body = existingBody;
    repo.findByIdForUser
      .mockResolvedValueOnce(
        row({ status: 'ready', content, sourceSegments: [] }),
      )
      .mockResolvedValueOnce(row({ status: 'ready', content }));
    vi.mocked(draftSubsection).mockRejectedValue(new Error('LLM error'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    await expect(
      articleService.regenerateSection('a1', 'u1', 's2'),
    ).resolves.toBeDefined();

    const updateArg = repo.update.mock.calls[0][2];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updatedContent = updateArg.content as any;
    const s2 = updatedContent.sections.find(
      (s: { id: string }) => s.id === 's2',
    );
    expect(s2.draftError).toBe(true);
    expect(s2.body).toEqual(existingBody);
  });

  it('throws NOT_FOUND when the article is not owned by the user', async () => {
    repo.findByIdForUser.mockResolvedValue(null);
    await expect(
      articleService.regenerateSection('a1', 'u1', 's1'),
    ).rejects.toThrow('NOT_FOUND');
  });

  it('throws SECTION_NOT_FOUND when the sectionId does not exist', async () => {
    repo.findByIdForUser.mockResolvedValue(
      row({ content: sectionContent(), sourceSegments: [] }),
    );
    await expect(
      articleService.regenerateSection('a1', 'u1', 'no-such-section'),
    ).rejects.toThrow('SECTION_NOT_FOUND');
  });

  it('throws SUBSECTION_NOT_FOUND when the subsectionId does not exist', async () => {
    repo.findByIdForUser.mockResolvedValue(
      row({ content: sectionContent(), sourceSegments: [] }),
    );
    await expect(
      articleService.regenerateSection('a1', 'u1', 's1', 'no-such-sub'),
    ).rejects.toThrow('SUBSECTION_NOT_FOUND');
  });

  it('sets draftError:true on the subsection and does not throw when draftSubsection fails', async () => {
    const content = sectionContent();
    repo.findByIdForUser
      .mockResolvedValueOnce(
        row({ status: 'ready', content, sourceSegments: [] }),
      )
      .mockResolvedValueOnce(row({ status: 'ready', content }));
    vi.mocked(draftSubsection).mockRejectedValue(new Error('LLM error'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    await expect(
      articleService.regenerateSection('a1', 'u1', 's1', 'ss1'),
    ).resolves.toBeDefined();

    const updateArg = repo.update.mock.calls[0][2];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updatedContent = updateArg.content as any;
    const ss1 = updatedContent.sections
      .find((s: { id: string }) => s.id === 's1')
      .subsections.find((x: { id: string }) => x.id === 'ss1');
    expect(ss1.draftError).toBe(true);
    expect(ss1.body).toEqual([]);
  });
});

describe('articleService.update — nested sanitize', () => {
  it('strips invalid sourceSegmentIds inside subsection body and tips', async () => {
    const nested: ArticleContent = {
      ...sectionContent(),
      sections: [
        {
          id: 's1',
          heading: 'Section One',
          intent: 'Describe X',
          sourceSegmentIds: ['seg1'],
          body: [],
          imageId: null,
          subsections: [
            {
              id: 'ss1',
              heading: 'Sub One',
              intent: 'detail',
              sourceSegmentIds: ['seg1', 'BAD'],
              imageId: null,
              body: [
                {
                  id: 'p1',
                  text: 'para',
                  sourceSegmentIds: ['seg1', 'BAD'],
                  provenance: 'sourced',
                  verified: false,
                },
              ],
              tips: [
                {
                  id: 't1',
                  text: 'tip',
                  sourceSegmentIds: ['BAD'],
                  provenance: 'sourced',
                  verified: false,
                },
              ],
            },
          ],
        },
      ],
    } as unknown as ArticleContent;

    repo.findByIdForUser.mockResolvedValue(
      row({
        sourceSegments: [{ id: 'seg1', text: 'hi', fileName: 'a.txt' }],
      }),
    );
    vi.mocked(resolveProvenance).mockImplementation(
      (p: string, ids: string[]) => (ids.length ? 'sourced' : 'ai_added'),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    repo.update.mockResolvedValue({ count: 1 } as any);

    await articleService.update('a1', 'u1', { content: nested });

    const data = repo.update.mock.calls[0][2];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = data.content as any;
    const ss = out.sections[0].subsections[0];
    expect(ss.body[0].sourceSegmentIds).toEqual(['seg1']);
    expect(ss.sourceSegmentIds).toEqual(['seg1']);
    expect(ss.tips[0].sourceSegmentIds).toEqual([]);
    // resolveProvenance is re-applied to body/tip claims after filtering
    expect(ss.tips[0].provenance).toBe('ai_added');
  });
});
