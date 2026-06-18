import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ArticleReader } from './ArticleReader';
import type { ArticleContent, Media } from '@/types';

const claim = (text: string) => ({
  id: crypto.randomUUID(),
  text,
  sourceSegmentIds: [],
  provenance: 'sourced' as const,
  verified: false,
});

const content: ArticleContent = {
  isTravelExperience: true,
  hookSubtitle: claim('A catchy hook'),
  intro: claim('An intro paragraph'),
  sections: [
    {
      id: 's1',
      heading: 'Getting there',
      intent: '',
      sourceSegmentIds: [],
      body: [claim('Take the night bus.')],
      imageId: null,
    },
  ],
  keyFacts: [],
  bestFor: [claim('Solo travelers')],
  notFor: [],
  ethicsSafety: [],
  topTips: [],
  faq: [],
  openQuestions: ['internal gap note'],
  unassignedSegments: [],
  heroImageId: null,
};

describe('ArticleReader', () => {
  it('renders the title, hook, section heading, body and best-for', () => {
    render(<ArticleReader title="My Trip" content={content} media={[]} />);
    expect(screen.getByText('My Trip')).toBeInTheDocument();
    expect(screen.getByText('A catchy hook')).toBeInTheDocument();
    expect(screen.getByText('Getting there')).toBeInTheDocument();
    expect(screen.getByText('Take the night bus.')).toBeInTheDocument();
    expect(screen.getByText('Solo travelers')).toBeInTheDocument();
  });

  it('does not leak editorial internals (open questions)', () => {
    render(<ArticleReader title="My Trip" content={content} media={[]} />);
    expect(screen.queryByText('internal gap note')).not.toBeInTheDocument();
  });

  it('renders multi-entry section body as separate paragraphs', () => {
    const multi: ArticleContent = {
      ...content,
      sections: [
        {
          id: 's1',
          heading: 'Getting there',
          intent: '',
          sourceSegmentIds: [],
          imageId: null,
          body: [claim('First para.'), claim('Second para.')],
        },
      ],
    };
    const { container } = render(
      <ArticleReader title="My Trip" content={multi} media={[]} />,
    );
    expect(screen.getByText('First para.')).toBeInTheDocument();
    expect(screen.getByText('Second para.')).toBeInTheDocument();
    // each entry is its own <p>, not one joined paragraph
    const paras = Array.from(container.querySelectorAll('p')).map(
      (p) => p.textContent,
    );
    expect(paras).toContain('First para.');
    expect(paras).toContain('Second para.');
  });

  it('renders subsections as H3 with body paragraphs and tip bullets', () => {
    const nested: ArticleContent = {
      ...content,
      sections: [
        {
          id: 's1',
          heading: 'Things to do',
          intent: '',
          sourceSegmentIds: [],
          imageId: null,
          body: [claim('Section lead-in.')],
          subsections: [
            {
              id: 'sub1',
              heading: 'Rice terraces',
              intent: '',
              sourceSegmentIds: [],
              imageId: null,
              body: [claim('Walk the terraces.')],
              tips: [claim('Bring water.')],
            },
          ],
        },
      ],
    };
    const { container } = render(
      <ArticleReader title="My Trip" content={nested} media={[]} />,
    );
    expect(screen.getByText('Section lead-in.')).toBeInTheDocument();
    const h3 = container.querySelector('h3');
    expect(h3?.textContent).toBe('Rice terraces');
    expect(screen.getByText('Walk the terraces.')).toBeInTheDocument();
    expect(screen.getByText('Bring water.')).toBeInTheDocument();
  });

  it('renders a byline with type, date and reading time when meta is given', () => {
    render(
      <ArticleReader
        title="My Trip"
        content={content}
        media={[]}
        meta={{
          publishedAt: '2026-06-01T00:00:00.000Z',
          articleType: 'pocket_guide',
        }}
      />,
    );
    expect(screen.getByText(/Pocket guide/)).toBeInTheDocument();
    expect(screen.getByText(/min read/)).toBeInTheDocument();
    expect(screen.getByText(/2026/)).toBeInTheDocument();
  });

  it('renders a table of contents when there are 2+ sections', () => {
    const multi: ArticleContent = {
      ...content,
      sections: [
        { ...content.sections[0], id: 's1', heading: 'Getting there' },
        {
          id: 's2',
          heading: 'Where to stay',
          intent: '',
          sourceSegmentIds: [],
          imageId: null,
          body: [claim('A guesthouse.')],
        },
      ],
    };
    render(<ArticleReader title="My Trip" content={multi} media={[]} />);
    const toc = screen.getByRole('navigation', { name: /contents/i });
    const link = within(toc).getByRole('link', { name: /Where to stay/ });
    expect(link).toHaveAttribute('href', '#s-s2');
  });

  it('renders the hero image below the title', () => {
    const media: Media[] = [
      {
        id: 'hero1',
        src: '/hero.jpg',
        sourceFileName: 'hero.jpg',
        origin: 'uploaded',
        mimeType: 'image/jpeg',
      },
    ];
    const { container } = render(
      <ArticleReader
        title="My Trip"
        content={{ ...content, heroImageId: 'hero1' }}
        media={media}
      />,
    );
    const h1 = container.querySelector('h1') as HTMLElement;
    const img = container.querySelector('img') as HTMLElement;
    expect(h1).not.toBeNull();
    expect(img).not.toBeNull();
    const heroFollowsTitle =
      h1.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(heroFollowsTitle).toBeTruthy();
  });
});
