import { describe, it, expect } from 'vitest';
import {
  planOutputSchema,
  metadataOutputSchema,
  contentSchema,
  emptyArticleContent,
  segmentSchema,
  subsectionSchema,
  sectionSchema,
  draftProseSchema,
  attributionSchema,
} from './article.schema';

const claim = {
  text: 't',
  sourceSegmentIds: [],
  provenance: 'sourced' as const,
};

const subsection = {
  heading: 'Rice terraces',
  intent: 'views',
  sourceSegmentIds: ['s1'],
};

const planWith = (sectionCount: number) => ({
  isTravelExperience: true,
  reason: null,
  articleType: 'guide',
  purpose: 'p',
  title: 't',
  narrativeArc: 'arrive, explore, reflect',
  hookSubtitle: claim,
  intro: claim,
  sections: Array.from({ length: sectionCount }, (_, i) => ({
    heading: `H${i}`,
    intent: 'i',
    subsections: [subsection],
  })),
  openQuestions: [],
  unassignedSegments: [],
});

describe('planOutputSchema', () => {
  it('accepts more than 8 sections (the AI decides the count)', () => {
    expect(() => planOutputSchema.parse(planWith(12))).not.toThrow();
  });

  it('parses nested subsections with their own source ids', () => {
    const parsed = planOutputSchema.parse(planWith(1));
    expect(parsed.sections[0].subsections[0].sourceSegmentIds).toEqual(['s1']);
  });

  it('requires narrativeArc', () => {
    const p = planWith(1) as Record<string, unknown>;
    delete p.narrativeArc;
    expect(() => planOutputSchema.parse(p)).toThrow();
  });

  it('no longer carries metadata arrays', () => {
    expect('keyFacts' in planWith(1)).toBe(false);
  });
});

describe('metadataOutputSchema', () => {
  it('parses the bounded metadata blocks', () => {
    expect(() =>
      metadataOutputSchema.parse({
        keyFacts: [
          {
            label: 'Best season',
            value: 'Feb',
            sourceSegmentIds: ['s1'],
            provenance: 'sourced',
          },
        ],
        bestFor: [
          {
            text: 'slow travelers',
            sourceSegmentIds: [],
            provenance: 'ai_added',
          },
        ],
        notFor: [],
        ethicsSafety: [
          {
            text: 'Respect local customs',
            sourceSegmentIds: [],
            provenance: 'ai_added',
            needsExternalSource: true,
          },
        ],
        topTips: [],
        faq: [
          {
            q: 'When to go?',
            a: {
              text: 'February',
              sourceSegmentIds: ['s1'],
              provenance: 'sourced',
            },
          },
        ],
      }),
    ).not.toThrow();
  });
});

describe('segmentSchema kind', () => {
  it('parses a segment without kind (back-compat)', () => {
    expect(() =>
      segmentSchema.parse({ id: 's1', text: 't', fileName: 'f.docx' }),
    ).not.toThrow();
  });

  it('accepts kind prose|heading', () => {
    expect(() =>
      segmentSchema.parse({
        id: 's1',
        text: 't',
        fileName: 'f.docx',
        kind: 'heading',
      }),
    ).not.toThrow();
  });

  it('rejects an unknown kind', () => {
    expect(() =>
      segmentSchema.parse({
        id: 's1',
        text: 't',
        fileName: 'f.docx',
        kind: 'audience',
      }),
    ).toThrow();
  });
});

const paragraphClaim = {
  id: 'c1',
  text: 'A paragraph.',
  sourceSegmentIds: ['s1'],
  provenance: 'sourced' as const,
  verified: false,
};

describe('subsectionSchema', () => {
  it('parses a minimal subsection', () => {
    expect(() =>
      subsectionSchema.parse({
        id: 'ss1',
        heading: 'Rice terraces',
        body: [paragraphClaim],
        sourceSegmentIds: ['s1'],
      }),
    ).not.toThrow();
  });

  it('parses a full subsection with intent, tips, imageId, draftError', () => {
    expect(() =>
      subsectionSchema.parse({
        id: 'ss1',
        heading: 'Rice terraces',
        intent: 'show the views',
        body: [paragraphClaim],
        sourceSegmentIds: ['s1'],
        imageId: null,
        tips: [paragraphClaim],
        draftError: true,
      }),
    ).not.toThrow();
  });
});

describe('sectionSchema subsections (back-compat)', () => {
  const flatSection = {
    id: 'sec1',
    heading: 'Things to do',
    intent: 'overview',
    sourceSegmentIds: ['s1'],
    body: [paragraphClaim],
    imageId: null,
  };

  it('parses an old flat section without subsections', () => {
    expect(() => sectionSchema.parse(flatSection)).not.toThrow();
  });

  it('parses a nested section with subsections', () => {
    expect(() =>
      sectionSchema.parse({
        ...flatSection,
        subsections: [
          {
            id: 'ss1',
            heading: 'Rice terraces',
            body: [paragraphClaim],
            sourceSegmentIds: ['s1'],
          },
        ],
      }),
    ).not.toThrow();
  });
});

describe('emptyArticleContent', () => {
  it('produces a schema-valid empty content object', () => {
    const c = emptyArticleContent();
    expect(() => contentSchema.parse(c)).not.toThrow();
    expect(c.sections).toEqual([]);
    expect(c.faq).toEqual([]);
    expect(c.hookSubtitle.text).toBe('');
    expect(c.heroImageId).toBeNull();
  });
});

describe('contentSchema narrativeArc (fix #6)', () => {
  const baseContent = {
    hookSubtitle: paragraphClaim,
    intro: paragraphClaim,
    sections: [],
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

  it('accepts an article with narrativeArc (new)', () => {
    expect(() =>
      contentSchema.parse({
        ...baseContent,
        narrativeArc: 'arrive, explore, reflect',
      }),
    ).not.toThrow();
  });

  it('accepts an article without narrativeArc (back-compat)', () => {
    expect(() => contentSchema.parse(baseContent)).not.toThrow();
  });
});

describe('draftProseSchema', () => {
  it('parses a paragraphs array', () => {
    expect(() =>
      draftProseSchema.parse({ paragraphs: ['First para.', 'Second para.'] }),
    ).not.toThrow();
  });

  it('rejects a non-string paragraph', () => {
    expect(() => draftProseSchema.parse({ paragraphs: [1] })).toThrow();
  });
});

describe('attributionSchema', () => {
  it('parses per-paragraph attributions', () => {
    expect(() =>
      attributionSchema.parse({
        attributions: [
          { index: 0, sourceSegmentIds: ['s1'], provenance: 'sourced' },
          { index: 1, sourceSegmentIds: [], provenance: 'ai_added' },
        ],
      }),
    ).not.toThrow();
  });

  it('rejects a negative index', () => {
    expect(() =>
      attributionSchema.parse({
        attributions: [
          { index: -1, sourceSegmentIds: [], provenance: 'ai_added' },
        ],
      }),
    ).toThrow();
  });
});

import type { Subsection as SubsectionFromBarrel } from '@/types';
import type { Subsection } from './article.schema';

describe('Subsection type re-export', () => {
  it('is exported from the @/types barrel with the same shape', () => {
    const ss: SubsectionFromBarrel = {
      id: 'ss1',
      heading: 'h',
      body: [],
      sourceSegmentIds: [],
    };
    const same: Subsection = ss;
    expect(same.id).toBe('ss1');
  });
});
