import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ArticleEditor } from './ArticleEditor';
import type { ArticleContent, Claim } from '@/types';

// ImageSlot / MediaTray pull in upload plumbing irrelevant to this test.
vi.mock('./ImageSlot', () => ({ ImageSlot: () => null }));
vi.mock('./MediaTray', () => ({ MediaTray: () => null }));
vi.mock('./SourceContent', () => ({ SourceContent: () => null }));
vi.mock('./OpenQuestionsPanel', () => ({ OpenQuestionsPanel: () => null }));
vi.mock('./AssumptionsPanel', () => ({ AssumptionsPanel: () => null }));

const claim = (id: string, text: string): Claim => ({
  id,
  text,
  sourceSegmentIds: [],
  provenance: 'sourced',
  verified: false,
});

function nestedContent(): ArticleContent {
  return {
    hookSubtitle: claim('hook', 'hook'),
    intro: claim('intro', 'intro'),
    sections: [
      {
        id: 's1',
        heading: 'Section One',
        intent: 'x',
        sourceSegmentIds: [],
        body: [claim('lead1', 'lead paragraph')],
        imageId: null,
        subsections: [
          {
            id: 'ss1',
            heading: 'Sub One',
            intent: 'y',
            sourceSegmentIds: [],
            imageId: null,
            body: [
              claim('p1', 'first paragraph'),
              claim('p2', 'second paragraph'),
            ],
            tips: [claim('t1', 'a tip')],
          },
        ],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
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

function renderEditor(onClaimChange = vi.fn()) {
  const content = nestedContent();
  render(
    <ArticleEditor
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      article={{ id: 'a1', sourceSegments: [], media: [] } as any}
      title="T"
      content={content}
      media={[]}
      selectedClaim={null}
      onTitleChange={() => {}}
      onClaimChange={onClaimChange}
      onSelect={() => {}}
      patchContent={() => {}}
      onMediaUploaded={() => {}}
    />,
  );
  return { content, onClaimChange };
}

describe('ArticleEditor — nested per-paragraph verify', () => {
  it('renders one verify marker per paragraph (lead + subsection body + tips)', () => {
    renderEditor();
    // hook(1) + intro(1) + lead(1) + subsection body(2) + tip(1) = 6 markers
    const markers = screen.getAllByRole('button', {
      name: /verified/i,
    });
    expect(markers).toHaveLength(6);
  });

  it('toggles verify on a single subsection paragraph without touching siblings', () => {
    const onClaimChange = vi.fn();
    renderEditor(onClaimChange);
    // Find the row whose editable text is "second paragraph", click its marker.
    const span = screen.getByText('second paragraph');
    const row = span.closest('[data-claim-row]') as HTMLElement;
    const marker = within(row).getByRole('button', { name: /verified/i });
    fireEvent.click(marker);
    expect(onClaimChange).toHaveBeenCalledTimes(1);
    expect(onClaimChange).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p2', verified: true }),
    );
  });

  it('renders a regenerate button on the subsection, not the section, when nested', () => {
    renderEditor();
    // Exactly one "Regenerate" — on the subsection (section has subsections).
    expect(screen.getAllByRole('button', { name: /regenerate/i })).toHaveLength(
      1,
    );
  });
});

describe('ArticleEditor — partial-draft failure banner', () => {
  it('shows a banner with a retry when a subsection failed to draft', () => {
    const content = nestedContent();
    content.sections[0].subsections![0].draftError = true;
    const onRetryFailed = vi.fn();
    render(
      <ArticleEditor
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        article={{ id: 'a1', sourceSegments: [], media: [] } as any}
        title="T"
        content={content}
        media={[]}
        selectedClaim={null}
        onTitleChange={() => {}}
        onClaimChange={() => {}}
        onSelect={() => {}}
        patchContent={() => {}}
        onMediaUploaded={() => {}}
        onRetryFailed={onRetryFailed}
      />,
    );
    expect(screen.getByText(/couldn.t be drafted/i)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /retry failed sections/i }),
    );
    expect(onRetryFailed).toHaveBeenCalledTimes(1);
  });

  it('shows no banner when every section drafted cleanly', () => {
    renderEditor();
    expect(screen.queryByText(/couldn.t be drafted/i)).toBeNull();
  });
});

describe('ArticleEditor — add content & reading stats', () => {
  function renderWithPatch() {
    const content = nestedContent();
    const patchContent = vi.fn();
    render(
      <ArticleEditor
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        article={{ id: 'a1', sourceSegments: [], media: [] } as any}
        title="T"
        content={content}
        media={[]}
        selectedClaim={null}
        onTitleChange={() => {}}
        onClaimChange={() => {}}
        onSelect={() => {}}
        patchContent={patchContent}
        onMediaUploaded={() => {}}
      />,
    );
    return { content, patchContent };
  }

  it('shows total word count and reading time', () => {
    renderWithPatch();
    // hook + intro + lead + 2 subsection paras + 1 tip = 10 words
    expect(screen.getByText(/10 words/i)).toBeInTheDocument();
    expect(screen.getByText(/min read/i)).toBeInTheDocument();
  });

  it('"+ Add sentence" appends an empty human claim to the subsection body', () => {
    const { patchContent } = renderWithPatch();
    fireEvent.click(screen.getByRole('button', { name: /add sentence/i }));
    expect(patchContent).toHaveBeenCalledTimes(1);
    const next = patchContent.mock.calls[0][0] as ArticleContent;
    const body = next.sections[0].subsections![0].body;
    expect(body).toHaveLength(3);
    expect(body[2]).toMatchObject({ text: '', provenance: 'human' });
  });

  it('"+ Add section" appends a new empty section', () => {
    const { patchContent } = renderWithPatch();
    fireEvent.click(screen.getByRole('button', { name: /^\+ add section$/i }));
    expect(patchContent).toHaveBeenCalledTimes(1);
    const next = patchContent.mock.calls[0][0] as ArticleContent;
    expect(next.sections).toHaveLength(2);
    expect(next.sections[1].body[0]).toMatchObject({ provenance: 'human' });
  });

  it('offers to create missing metadata sections and creates the first item', () => {
    // nestedContent has all metadata lists empty → the "Add a section" toolbar shows them.
    const { patchContent } = renderWithPatch();
    fireEvent.click(screen.getByRole('button', { name: /\+ key facts/i }));
    expect(patchContent).toHaveBeenCalledTimes(1);
    const next = patchContent.mock.calls[0][0] as ArticleContent;
    expect(next.keyFacts).toHaveLength(1);
    expect(next.keyFacts[0]).toMatchObject({ label: '', provenance: 'human' });
  });

  it('renders an editable label for an existing key fact', () => {
    const content = nestedContent();
    content.keyFacts = [
      {
        id: 'kf1',
        text: '120,000 VND',
        label: 'Entry fee',
        value: '120,000 VND',
        sourceSegmentIds: [],
        provenance: 'sourced',
        verified: false,
      },
    ];
    const patchContent = vi.fn();
    render(
      <ArticleEditor
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        article={{ id: 'a1', sourceSegments: [], media: [] } as any}
        title="T"
        content={content}
        media={[]}
        selectedClaim={null}
        onTitleChange={() => {}}
        onClaimChange={() => {}}
        onSelect={() => {}}
        patchContent={patchContent}
        onMediaUploaded={() => {}}
      />,
    );
    const label = screen.getByDisplayValue('Entry fee');
    fireEvent.change(label, { target: { value: 'Ticket' } });
    expect(patchContent).toHaveBeenCalledWith(
      expect.objectContaining({
        keyFacts: [expect.objectContaining({ id: 'kf1', label: 'Ticket' })],
      }),
    );
  });
});
