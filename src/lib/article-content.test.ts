import { describe, it, expect } from 'vitest';
import {
  replaceClaim,
  summarize,
  splitClaimInSection,
  removeClaimById,
  allClaims,
  provenanceStats,
  contentStats,
  sectionStats,
  unverifiedClaimIds,
  countDraftErrors,
  readingMinutes,
} from './article-content';
import type { ArticleContent, Claim } from '@/types';

function claimOf(over: Partial<Claim>): Claim {
  return {
    id: over.id ?? 'x',
    text: over.text ?? 'text',
    sourceSegmentIds: over.sourceSegmentIds ?? [],
    provenance: over.provenance ?? 'sourced',
    verified: over.verified ?? false,
  };
}

function makeContent(overrides?: Partial<ArticleContent>): ArticleContent {
  return {
    hookSubtitle: {
      id: 'hook',
      text: 'hook text',
      sourceSegmentIds: [],
      provenance: 'sourced',
      verified: true,
    },
    intro: {
      id: 'intro',
      text: 'intro text',
      sourceSegmentIds: [],
      provenance: 'sourced',
      verified: true,
    },
    sections: [
      {
        id: 's1',
        heading: 'Section 1',
        intent: 'Cover the basics',
        sourceSegmentIds: ['seg1'],
        body: [
          {
            id: 'c1',
            text: 'original body',
            sourceSegmentIds: ['seg1'],
            provenance: 'sourced',
            verified: false,
          },
        ],
        imageId: null,
        subsections: [
          {
            id: 'sub1',
            heading: 'Subsection 1',
            intent: 'detail',
            sourceSegmentIds: ['seg2'],
            imageId: null,
            body: [
              {
                id: 'sc1',
                text: 'sub body',
                sourceSegmentIds: ['seg2'],
                provenance: 'sourced',
                verified: false,
              },
            ],
            tips: [
              {
                id: 'st1',
                text: 'sub tip',
                sourceSegmentIds: ['seg2'],
                provenance: 'sourced',
                verified: false,
              },
            ],
          },
        ],
      },
    ],
    keyFacts: [
      {
        id: 'kf1',
        text: 'fact value',
        label: 'Fact Label',
        value: 'fact value',
        sourceSegmentIds: [],
        provenance: 'sourced',
        verified: true,
      },
    ],
    bestFor: [],
    notFor: [],
    ethicsSafety: [],
    topTips: [],
    faq: [],
    openQuestions: ['Why?', 'How?'],
    unassignedSegments: [],
    isTravelExperience: true,
    heroImageId: null,
    ...overrides,
  };
}

describe('replaceClaim', () => {
  it('updates a section-body claim text and provenance', () => {
    const c = makeContent();
    const result = replaceClaim(c, {
      id: 'c1',
      text: 'updated body',
      sourceSegmentIds: ['seg1'],
      provenance: 'human',
      verified: false,
    });
    expect(result.sections[0].body[0].text).toBe('updated body');
    expect(result.sections[0].body[0].provenance).toBe('human');
  });

  it('preserves extra fields (label/value) on a keyFact when updating', () => {
    const c = makeContent();
    const result = replaceClaim(c, {
      id: 'kf1',
      text: 'new value',
      sourceSegmentIds: [],
      provenance: 'human',
      verified: true,
    });
    const kf = result.keyFacts[0];
    expect(kf.text).toBe('new value');
    expect(kf.provenance).toBe('human');
    // label/value must survive — they are extra fields on the original
    expect(kf.label).toBe('Fact Label');
    expect(kf.value).toBe('fact value');
  });

  it('does not mutate other claims when replacing by id', () => {
    const c = makeContent();
    const result = replaceClaim(c, {
      id: 'hook',
      text: 'new hook',
      sourceSegmentIds: [],
      provenance: 'human',
      verified: false,
    });
    expect(result.hookSubtitle.text).toBe('new hook');
    // intro untouched
    expect(result.intro.text).toBe('intro text');
  });
});

describe('splitClaimInSection', () => {
  const newClaim: Claim = {
    id: 'new1',
    text: '',
    sourceSegmentIds: [],
    provenance: 'human',
    verified: false,
  };

  it('inserts the new claim right after the target claim (caret at end)', () => {
    const c = makeContent();
    const result = splitClaimInSection(
      c,
      's1',
      'c1',
      'original body',
      newClaim,
    );
    const body = result.sections[0].body;
    expect(body.map((b) => b.id)).toEqual(['c1', 'new1']);
    // target claim text unchanged when caret is at the end
    expect(body[0].text).toBe('original body');
    expect(body[1]).toEqual(newClaim);
  });

  it('truncates the target to beforeText when split mid-sentence', () => {
    const c = makeContent();
    const after: Claim = { ...newClaim, text: 'body' };
    const result = splitClaimInSection(c, 's1', 'c1', 'original ', after);
    const body = result.sections[0].body;
    expect(body[0].text).toBe('original ');
    expect(body[1].text).toBe('body');
    expect(body[0].id).toBe('c1');
  });

  it('preserves other claims in the section and other sections', () => {
    const c = makeContent({
      sections: [
        {
          id: 's1',
          heading: 'S1',
          intent: '',
          sourceSegmentIds: [],
          body: [
            {
              id: 'a',
              text: 'a',
              sourceSegmentIds: [],
              provenance: 'sourced',
              verified: false,
            },
            {
              id: 'b',
              text: 'b',
              sourceSegmentIds: [],
              provenance: 'sourced',
              verified: false,
            },
          ],
          imageId: null,
        },
        {
          id: 's2',
          heading: 'S2',
          intent: '',
          sourceSegmentIds: [],
          body: [
            {
              id: 'z',
              text: 'z',
              sourceSegmentIds: [],
              provenance: 'sourced',
              verified: false,
            },
          ],
          imageId: null,
        },
      ],
    });
    const result = splitClaimInSection(c, 's1', 'a', 'a', newClaim);
    expect(result.sections[0].body.map((b) => b.id)).toEqual([
      'a',
      'new1',
      'b',
    ]);
    expect(result.sections[1].body.map((b) => b.id)).toEqual(['z']);
  });

  it('returns content unchanged when the claim is not found', () => {
    const c = makeContent();
    const result = splitClaimInSection(c, 's1', 'missing', 'x', newClaim);
    expect(result.sections[0].body.map((b) => b.id)).toEqual(['c1']);
  });

  it('does not mutate the input content', () => {
    const c = makeContent();
    splitClaimInSection(c, 's1', 'c1', 'original body', newClaim);
    expect(c.sections[0].body).toHaveLength(1);
  });
});

describe('summarize', () => {
  it('counts ai_added unverified claims', () => {
    const c = makeContent({
      bestFor: [
        {
          id: 'bf1',
          text: 'good for families',
          sourceSegmentIds: [],
          provenance: 'ai_added',
          verified: false,
        },
      ],
    });
    const s = summarize(c);
    expect(s.unverified).toBe(1);
  });

  it('counts grounded (sourced) claims', () => {
    const c = makeContent();
    const s = summarize(c);
    // hook + intro + c1 + kf1 + sc1 + st1 = 6 sourced
    expect(s.grounded).toBe(6);
  });

  it('counts open questions as gaps', () => {
    const c = makeContent();
    const s = summarize(c);
    expect(s.gaps).toBe(2);
  });

  it('does not count ai_added verified claims as unverified', () => {
    const c = makeContent({
      topTips: [
        {
          id: 'tt1',
          text: 'tip',
          sourceSegmentIds: [],
          provenance: 'ai_added',
          verified: true,
        },
      ],
    });
    const s = summarize(c);
    expect(s.unverified).toBe(0);
  });
});

describe('removeClaimById', () => {
  it('removes a claim from a section body', () => {
    const c = makeContent();
    const result = removeClaimById(c, 'c1');
    expect(result.sections[0].body).toHaveLength(0);
  });

  it('removes a claim from a free-list field', () => {
    const c = makeContent({
      bestFor: [
        {
          id: 'bf1',
          text: 'families',
          sourceSegmentIds: [],
          provenance: 'sourced',
          verified: true,
        },
      ],
    });
    const result = removeClaimById(c, 'bf1');
    expect(result.bestFor).toHaveLength(0);
  });

  it('leaves required single claims and keyed entries untouched', () => {
    const c = makeContent();
    // intro/hook/keyFacts ids should never be removed by this helper
    expect(removeClaimById(c, 'intro').intro.text).toBe('intro text');
    expect(removeClaimById(c, 'hook').hookSubtitle.text).toBe('hook text');
    expect(removeClaimById(c, 'kf1').keyFacts).toHaveLength(1);
  });

  it('does not mutate the input content', () => {
    const c = makeContent();
    removeClaimById(c, 'c1');
    expect(c.sections[0].body).toHaveLength(1);
  });
});

describe('nested subsection recursion', () => {
  it('replaceClaim updates a subsection body claim', () => {
    const c = makeContent();
    const result = replaceClaim(c, {
      id: 'sc1',
      text: 'updated sub body',
      sourceSegmentIds: ['seg2'],
      provenance: 'human',
      verified: false,
    });
    expect(result.sections[0].subsections![0].body[0].text).toBe(
      'updated sub body',
    );
    expect(result.sections[0].subsections![0].body[0].provenance).toBe('human');
  });

  it('replaceClaim updates a subsection tip claim', () => {
    const c = makeContent();
    const result = replaceClaim(c, {
      id: 'st1',
      text: 'updated tip',
      sourceSegmentIds: ['seg2'],
      provenance: 'human',
      verified: false,
    });
    expect(result.sections[0].subsections![0].tips![0].text).toBe(
      'updated tip',
    );
  });

  it('removeClaimById removes a subsection body claim', () => {
    const c = makeContent();
    const result = removeClaimById(c, 'sc1');
    expect(result.sections[0].subsections![0].body).toHaveLength(0);
  });

  it('removeClaimById removes a subsection tip claim', () => {
    const c = makeContent();
    const result = removeClaimById(c, 'st1');
    expect(result.sections[0].subsections![0].tips).toHaveLength(0);
  });

  it('allClaims includes subsection body and tip claims', () => {
    const c = makeContent();
    const ids = allClaims(c).map((cl) => cl.id);
    expect(ids).toContain('sc1');
    expect(ids).toContain('st1');
  });

  it('summarize counts subsection claims as grounded', () => {
    const c = makeContent();
    // hook + intro + c1 + kf1 + sc1 + st1 = 6 sourced
    expect(summarize(c).grounded).toBe(6);
  });

  it('splitClaimInSection splits inside a subsection body when subsectionId is given', () => {
    const c = makeContent();
    const newClaim: Claim = {
      id: 'sub-new',
      text: 'body',
      sourceSegmentIds: [],
      provenance: 'human',
      verified: false,
    };
    const result = splitClaimInSection(
      c,
      's1',
      'sc1',
      'sub ',
      newClaim,
      'sub1',
    );
    const body = result.sections[0].subsections![0].body;
    expect(body.map((b) => b.id)).toEqual(['sc1', 'sub-new']);
    expect(body[0].text).toBe('sub ');
    expect(body[1].text).toBe('body');
    // top-level section body untouched
    expect(result.sections[0].body.map((b) => b.id)).toEqual(['c1']);
  });

  it('splitClaimInSection still splits the section body when no subsectionId', () => {
    const c = makeContent();
    const newClaim: Claim = {
      id: 'top-new',
      text: '',
      sourceSegmentIds: [],
      provenance: 'human',
      verified: false,
    };
    const result = splitClaimInSection(
      c,
      's1',
      'c1',
      'original body',
      newClaim,
    );
    expect(result.sections[0].body.map((b) => b.id)).toEqual(['c1', 'top-new']);
    // subsection body untouched
    expect(result.sections[0].subsections![0].body.map((b) => b.id)).toEqual([
      'sc1',
    ]);
  });
});

describe('provenanceStats', () => {
  it('counts only non-empty claims and computes the grounded ratio', () => {
    const stats = provenanceStats([
      claimOf({ id: 'a', provenance: 'sourced' }),
      claimOf({ id: 'b', provenance: 'sourced' }),
      claimOf({ id: 'c', provenance: 'ai_added', verified: false }),
      claimOf({ id: 'd', provenance: 'human' }),
      claimOf({
        id: 'e',
        provenance: 'ai_added',
        verified: false,
        text: '   ',
      }),
    ]);
    // 'e' is blank → excluded. total = 4, sourced = 2 → 50%.
    expect(stats.total).toBe(4);
    expect(stats.sourced).toBe(2);
    expect(stats.human).toBe(1);
    expect(stats.aiAdded).toBe(1);
    expect(stats.unverified).toBe(1);
    expect(stats.groundedPct).toBe(50);
  });

  it('a verified ai_added claim is no longer counted as unverified', () => {
    const stats = provenanceStats([
      claimOf({ id: 'a', provenance: 'ai_added', verified: true }),
    ]);
    expect(stats.unverified).toBe(0);
    expect(stats.aiAdded).toBe(1);
  });

  it('groundedPct is 0 for an empty/blank list (no divide-by-zero)', () => {
    expect(provenanceStats([]).groundedPct).toBe(0);
  });

  it('sums word counts of written claims', () => {
    const stats = provenanceStats([
      claimOf({ id: 'a', text: 'two words' }),
      claimOf({ id: 'b', text: 'three little words' }),
      claimOf({ id: 'c', text: '   ' }),
    ]);
    expect(stats.words).toBe(5);
  });
});

describe('readingMinutes', () => {
  it('is 0 with no prose', () => {
    expect(readingMinutes(0)).toBe(0);
  });
  it('is at least 1 for any prose', () => {
    expect(readingMinutes(10)).toBe(1);
  });
  it('rounds to the nearest minute at 200 wpm', () => {
    expect(readingMinutes(500)).toBe(3);
  });
});

describe('sectionStats / contentStats / unverifiedClaimIds / countDraftErrors', () => {
  it('sectionStats measures nested subsection body + tips', () => {
    const c = makeContent();
    const stats = sectionStats(c.sections[0]);
    // c1 (sourced) + sc1 (sourced) + st1 (sourced) = 3 written, all grounded.
    expect(stats.total).toBe(3);
    expect(stats.groundedPct).toBe(100);
  });

  it('contentStats carries the open-question count as gaps', () => {
    const c = makeContent({ openQuestions: ['q1', 'q2'] });
    expect(contentStats(c).gaps).toBe(2);
  });

  it('unverifiedClaimIds lists ai_added unverified claims in reading order', () => {
    const c = makeContent({
      intro: claimOf({ id: 'intro', provenance: 'ai_added', verified: false }),
      topTips: [
        claimOf({ id: 'tip-ai', provenance: 'ai_added', verified: false }),
        claimOf({ id: 'tip-ok', provenance: 'ai_added', verified: true }),
      ],
    });
    const ids = unverifiedClaimIds(c);
    expect(ids).toContain('intro');
    expect(ids).toContain('tip-ai');
    expect(ids).not.toContain('tip-ok');
    // intro comes before topTips in reading order
    expect(ids.indexOf('intro')).toBeLessThan(ids.indexOf('tip-ai'));
  });

  it('countDraftErrors counts failed sections and subsections', () => {
    const c = makeContent();
    // flat section with draftError
    c.sections.push({
      id: 's2',
      heading: 'Flat',
      intent: '',
      sourceSegmentIds: [],
      body: [],
      imageId: null,
      draftError: true,
    });
    // nested section with one failed subsection
    c.sections[0].subsections![0].draftError = true;
    expect(countDraftErrors(c)).toBe(2);
  });
});
