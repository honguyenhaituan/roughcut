import { describe, it, expect } from 'vitest';
import { flattenLeaves } from './draft-leaves';
import type { ArticleContent } from '@/server/validations/article.schema';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const content = (sections: any[]): ArticleContent =>
  ({ sections }) as ArticleContent;

describe('flattenLeaves', () => {
  it('emits one leaf per subsection for sections that have them', () => {
    const leaves = flattenLeaves(
      content([
        {
          id: 'sec1',
          heading: 'Things to do',
          subsections: [
            { id: 'sub1', heading: 'Rice terraces' },
            { id: 'sub2', heading: 'Homestay' },
          ],
        },
      ]),
    );
    expect(leaves).toEqual([
      {
        id: 'sub1',
        heading: 'Rice terraces',
        sectionId: 'sec1',
        sectionHeading: 'Things to do',
        isSubsection: true,
      },
      {
        id: 'sub2',
        heading: 'Homestay',
        sectionId: 'sec1',
        sectionHeading: 'Things to do',
        isSubsection: true,
      },
    ]);
  });

  it('treats a section with no subsections as its own leaf', () => {
    const leaves = flattenLeaves(
      content([{ id: 'sec1', heading: 'Intro', subsections: [] }]),
    );
    expect(leaves).toEqual([
      {
        id: 'sec1',
        heading: 'Intro',
        sectionId: 'sec1',
        sectionHeading: 'Intro',
        isSubsection: false,
      },
    ]);
  });

  it('treats a section with undefined subsections (legacy) as its own leaf', () => {
    const leaves = flattenLeaves(content([{ id: 'sec1', heading: 'Intro' }]));
    expect(leaves).toHaveLength(1);
    expect(leaves[0].isSubsection).toBe(false);
  });

  it('preserves document order across sections', () => {
    const leaves = flattenLeaves(
      content([
        { id: 'a', heading: 'A' },
        {
          id: 'b',
          heading: 'B',
          subsections: [{ id: 'b1', heading: 'B1' }],
        },
        { id: 'c', heading: 'C' },
      ]),
    );
    expect(leaves.map((l) => l.id)).toEqual(['a', 'b1', 'c']);
  });
});
