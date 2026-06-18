import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  screen,
  waitFor,
  act,
  fireEvent,
} from '@testing-library/react';
import { SkeletonReview } from './SkeletonReview';
import type { ArticleContent, Segment } from '@/types';

function emptyClaim(id: string) {
  return {
    id,
    text: '',
    sourceSegmentIds: [],
    provenance: 'sourced' as const,
    verified: false,
  };
}

// --- Flat (legacy) article fixtures ---

function flatContent(): ArticleContent {
  return {
    hookSubtitle: emptyClaim('hook'),
    intro: emptyClaim('intro'),
    sections: [
      {
        id: 'drafted',
        heading: 'Drafted',
        intent: '',
        sourceSegmentIds: [],
        body: [emptyClaim('b1')], // already has a flat body
        imageId: null,
      },
      {
        id: 'fresh',
        heading: 'Fresh',
        intent: '',
        sourceSegmentIds: [],
        body: [], // newly added, empty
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
  };
}

// --- Nested article fixtures ---

function nestedContent(): ArticleContent {
  return {
    hookSubtitle: emptyClaim('hook'),
    intro: emptyClaim('intro'),
    sections: [
      {
        id: 'sec-nested-drafted',
        heading: 'Drafted Nested Section',
        intent: '',
        sourceSegmentIds: [], // always [] for nested sections
        body: [], // always [] for nested sections
        imageId: null,
        subsections: [
          {
            id: 'sub-a',
            heading: 'Sub A',
            body: [emptyClaim('sub-a-b1')], // drafted subsection
            sourceSegmentIds: ['seg-1'],
          },
          {
            id: 'sub-b',
            heading: 'Sub B',
            body: [],
            sourceSegmentIds: ['seg-2'],
          },
        ],
      },
      {
        id: 'sec-nested-fresh',
        heading: 'Fresh Nested Section',
        intent: '',
        sourceSegmentIds: [],
        body: [],
        imageId: null,
        subsections: [
          {
            id: 'sub-c',
            heading: 'Sub C',
            body: [], // not yet drafted
            sourceSegmentIds: ['seg-3'],
          },
        ],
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
  };
}

const flatArticle = {
  id: 'a1',
  title: 'Trip',
  articleType: 'pocket_guide',
  status: 'planned' as const,
  content: flatContent(),
  sourceSegments: [] as Segment[],
  media: [],
};

const segments: Segment[] = [
  { id: 'seg-1', text: 'Note about seg 1', fileName: 'notes.txt' },
  { id: 'seg-2', text: 'Note about seg 2', fileName: 'notes.txt' },
  { id: 'seg-3', text: 'Note about seg 3', fileName: 'notes.txt' },
  { id: 'seg-unassigned', text: 'Unassigned note', fileName: 'notes.txt' },
];

const nestedArticle = {
  id: 'a2',
  title: 'Nested Trip',
  articleType: 'pocket_guide',
  status: 'planned' as const,
  content: nestedContent(),
  sourceSegments: segments,
  media: [],
};

describe('SkeletonReview — flat (legacy) articles', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ...flatArticle, status: 'ready' }),
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('drafts only sections whose body is empty (preserves drafted ones)', async () => {
    let draftFn: (() => void) | null = null;
    const onDraftStarted = vi.fn();
    render(
      <SkeletonReview
        article={flatArticle}
        onDraftStarted={onDraftStarted}
        registerDraft={(fn) => {
          draftFn = fn;
        }}
        onStateChange={() => {}}
      />,
    );
    await act(async () => {
      draftFn!();
    });

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/articles/a1/draft',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    const draftCall = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls.find(([url]) => url === '/api/articles/a1/draft');
    const body = JSON.parse(draftCall![1].body);
    // Only 'fresh' is sent — 'drafted' is skipped because it has body content
    expect(body.sectionIds).toEqual(['fresh']);

    await waitFor(() => expect(onDraftStarted).toHaveBeenCalledTimes(1));
  });

  it('gives flat sections the same Add-notes + Suggest tools as subsections', () => {
    const flatWithSegments = {
      ...flatArticle,
      content: {
        ...flatContent(),
        sections: [
          {
            id: 'flat-1',
            heading: 'Getting there',
            intent: '',
            sourceSegmentIds: [],
            body: [],
            imageId: null,
          },
        ],
      },
      sourceSegments: segments,
    };
    render(
      <SkeletonReview
        article={flatWithSegments}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={() => {}}
      />,
    );
    // Unified note linker — these were previously subsection-only.
    expect(screen.getByText('Add notes')).toBeInTheDocument();
    expect(screen.getByText('Suggest related notes')).toBeInTheDocument();
    // The old flat-only "Edit links" control is gone.
    expect(screen.queryByText('Edit links')).toBeNull();
  });

  it('reports hasExistingDraft=true when any flat section has a body', () => {
    const states: boolean[] = [];
    render(
      <SkeletonReview
        article={flatArticle}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={(s) => states.push(s.hasExistingDraft)}
      />,
    );
    expect(states.some(Boolean)).toBe(true);
  });
});

describe('SkeletonReview — nested articles', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ...nestedArticle, status: 'ready' }),
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('drafts only sections with no subsection prose (preserves drafted subsections)', async () => {
    let draftFn: (() => void) | null = null;
    const onDraftStarted = vi.fn();
    render(
      <SkeletonReview
        article={nestedArticle}
        onDraftStarted={onDraftStarted}
        registerDraft={(fn) => {
          draftFn = fn;
        }}
        onStateChange={() => {}}
      />,
    );
    await act(async () => {
      draftFn!();
    });

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/articles/a2/draft',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    const draftCall = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls.find(([url]) => url === '/api/articles/a2/draft');
    const body = JSON.parse(draftCall![1].body);
    // sec-nested-drafted has a drafted subsection (sub-a has body), so it's skipped.
    // sec-nested-fresh has no drafted subsections, so it's included.
    expect(body.sectionIds).toEqual(['sec-nested-fresh']);

    await waitFor(() => expect(onDraftStarted).toHaveBeenCalledTimes(1));
  });

  it('reports hasExistingDraft=true when a subsection carries prose (section.body is always [])', () => {
    const states: boolean[] = [];
    render(
      <SkeletonReview
        article={nestedArticle}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={(s) => states.push(s.hasExistingDraft)}
      />,
    );
    // At least one state update should have hasExistingDraft=true
    expect(states.some(Boolean)).toBe(true);
  });

  it('does NOT show unassigned warning when all segments are linked via subsections', () => {
    // Build article where all segments are covered by subsections
    const allAssignedContent: ArticleContent = {
      ...nestedContent(),
      sections: [
        {
          id: 'sec-all-linked',
          heading: 'All Linked',
          intent: '',
          sourceSegmentIds: [],
          body: [],
          imageId: null,
          subsections: [
            {
              id: 'sub-x',
              heading: 'Sub X',
              body: [],
              sourceSegmentIds: ['seg-1', 'seg-2', 'seg-3', 'seg-unassigned'],
            },
          ],
        },
      ],
    };
    render(
      <SkeletonReview
        article={{ ...nestedArticle, content: allAssignedContent }}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={() => {}}
      />,
    );
    // Should NOT show the amber "not used in any section" warning
    expect(screen.queryByText(/not used in any section/)).toBeNull();
  });

  it('shows unassigned warning for segments not linked in any subsection', () => {
    // seg-unassigned is NOT in any subsection's sourceSegmentIds
    render(
      <SkeletonReview
        article={nestedArticle}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={() => {}}
      />,
    );
    // seg-unassigned is not linked anywhere — warning should appear
    expect(screen.getByText(/not used in any section/)).toBeTruthy();
  });

  it('renders each subsection heading as an editable field with its linked note text', () => {
    render(
      <SkeletonReview
        article={nestedArticle}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={() => {}}
      />,
    );
    // Subsection headings are now editable inputs.
    expect(screen.getByDisplayValue('Sub A')).toBeTruthy();
    expect(screen.getByDisplayValue('Sub C')).toBeTruthy();
    // Sub A is linked to seg-1 — its note text must appear inside the
    // SubsectionItem linked-notes list, evidenced by at least one unlink
    // button (title="Unlink note") which only the SubsectionItem renders,
    // not the SourceNotesRail.
    expect(screen.getAllByTitle('Unlink note').length).toBeGreaterThan(0);
  });

  it('filters the add-notes checklist by keyword', () => {
    const oneSub = {
      ...nestedArticle,
      content: {
        ...nestedContent(),
        sections: [
          {
            id: 'sec-1',
            heading: 'Stay',
            intent: '',
            sourceSegmentIds: [],
            body: [],
            imageId: null,
            subsections: [
              {
                id: 'only-sub',
                heading: 'Only Sub',
                body: [],
                sourceSegmentIds: [],
              },
            ],
          },
        ],
      },
    };
    render(
      <SkeletonReview
        article={oneSub}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={() => {}}
      />,
    );
    fireEvent.click(screen.getByText('Add notes'));
    // Checkboxes only appear in the open add-notes checklist, so their count is
    // a collision-free proxy for "how many candidates are visible". All 4 first.
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    fireEvent.change(screen.getByPlaceholderText('Filter notes by keyword…'), {
      target: { value: 'seg 1' },
    });
    // Only seg-1 matches "seg 1" (by text) → one checkbox left.
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });

  it('fetches and lists LLM-suggested notes for a subsection', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        suggestions: [{ id: 'seg-unassigned', relevance: 'strong' }],
      }),
    });
    render(
      <SkeletonReview
        article={nestedArticle}
        onDraftStarted={vi.fn()}
        registerDraft={vi.fn()}
        onStateChange={() => {}}
      />,
    );
    // Each subsection has its own Suggest button — click the first.
    await act(async () => {
      fireEvent.click(screen.getAllByText('Suggest related notes')[0]);
    });
    await waitFor(() =>
      expect(
        (global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(
          ([url]) => url === '/api/articles/a2/suggest-segments',
        ),
      ).toBe(true),
    );
    // The suggestion row renders its relevance label, which is unique to that
    // area (seg-unassigned's text also appears in the unassigned warning, so we
    // assert on "strong" instead to avoid a multi-match).
    await waitFor(() => expect(screen.getByText('strong')).toBeTruthy());
  });
});
