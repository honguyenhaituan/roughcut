import { describe, it, expect, beforeEach, vi } from 'vitest';
import { validateSourceIds, resolveProvenance } from './generation.service';
import { callOpts } from '@/server/llm/client';

const generateObjectMock = vi.fn();
vi.mock('ai', () => ({
  generateObject: (args: unknown) => generateObjectMock(args),
}));
vi.mock('@/server/llm/client', () => ({
  model: vi.fn(() => 'MODEL'),
  logLlm: vi.fn(),
  callOpts: vi.fn((effort: string) => ({
    providerOptions: { openai: { reasoningEffort: effort } },
  })),
}));

import { planOutline } from './generation.service';
import type { Segment } from '@/server/validations/article.schema';

const seg = (id: string, text = id): Segment => ({
  id,
  text,
  fileName: 'n.txt',
});

describe('validateSourceIds', () => {
  const pool = new Set(['S1', 'S2']);
  it('keeps real ids, drops ghosts', () => {
    expect(validateSourceIds(['S1', 'S9', 'S2'], pool)).toEqual(['S1', 'S2']);
  });
  it('returns empty when all ghosts', () => {
    expect(validateSourceIds(['S7'], pool)).toEqual([]);
  });
});

describe('resolveProvenance', () => {
  it('downgrades sourced to ai_added when no real ids remain', () => {
    expect(resolveProvenance('sourced', [])).toBe('ai_added');
  });
  it('keeps sourced when at least one real id remains', () => {
    expect(resolveProvenance('sourced', ['S1'])).toBe('sourced');
  });
  it('leaves ai_added unchanged', () => {
    expect(resolveProvenance('ai_added', [])).toBe('ai_added');
  });
  it('does not downgrade human provenance', () => {
    expect(resolveProvenance('human', [])).toBe('human');
  });
});

const planObject = {
  isTravelExperience: true,
  reason: null,
  articleType: 'guide',
  purpose: 'help travellers',
  title: 'Yunnan in February',
  narrativeArc: 'From Kunming north to the gorges.',
  hookSubtitle: {
    text: 'Subtitle',
    sourceSegmentIds: ['S1'],
    provenance: 'sourced',
  },
  intro: { text: 'Intro', sourceSegmentIds: ['S1'], provenance: 'sourced' },
  sections: [
    {
      heading: 'Things to do',
      intent: 'highlights',
      subsections: [
        {
          heading: 'Rice terraces',
          intent: 'walk them',
          sourceSegmentIds: ['S1', 'S2'],
        },
        { heading: 'Ghost id', intent: 'x', sourceSegmentIds: ['S9'] },
      ],
    },
  ],
  openQuestions: ['What is the entry fee?'],
  unassignedSegments: [],
};

describe('planOutline', () => {
  beforeEach(() => generateObjectMock.mockReset());

  it('builds a nested section->subsection tree and validates sub source ids', async () => {
    generateObjectMock.mockResolvedValue({
      object: planObject,
      usage: {},
      finishReason: 'stop',
    });
    const { title, articleType, content } = await planOutline(
      [seg('S1'), seg('S2'), seg('S3')],
      ['Why Yunnan?'],
    );
    expect(title).toBe('Yunnan in February');
    expect(articleType).toBe('guide');
    expect(content.sections).toHaveLength(1);
    const subs = content.sections[0].subsections!;
    expect(subs).toHaveLength(2);
    expect(subs[0].heading).toBe('Rice terraces');
    expect(subs[0].sourceSegmentIds).toEqual(['S1', 'S2']);
    expect(subs[0].body).toEqual([]);
    expect(subs[0].id).toEqual(expect.any(String));
    // ghost id S9 is dropped by validateSourceIds
    expect(subs[1].sourceSegmentIds).toEqual([]);
    // section keeps an (empty) lead-in body
    expect(content.sections[0].body).toEqual([]);
  });

  it('reconciles segments bound to no subsection into unassignedSegments', async () => {
    generateObjectMock.mockResolvedValue({
      object: planObject,
      usage: {},
      finishReason: 'stop',
    });
    // S1,S2 used in subsections; S3 used nowhere -> must surface as unassigned
    const { content } = await planOutline(
      [seg('S1'), seg('S2'), seg('S3')],
      [],
    );
    expect(content.unassignedSegments).toEqual(['S3']);
  });

  it('dedupes model-declared unassigned with reconciled leftovers and drops ghosts', async () => {
    generateObjectMock.mockResolvedValue({
      object: { ...planObject, unassignedSegments: ['S3', 'S99'] },
      usage: {},
      finishReason: 'stop',
    });
    const { content } = await planOutline(
      [seg('S1'), seg('S2'), seg('S3')],
      [],
    );
    expect(content.unassignedSegments).toEqual(['S3']); // S99 ghost dropped, S3 not duplicated
  });

  it('passes reasoningEffort "low" to the model call', async () => {
    generateObjectMock.mockResolvedValue({
      object: planObject,
      usage: {},
      finishReason: 'stop',
    });
    await planOutline([seg('S1')], []);
    const arg = generateObjectMock.mock.calls[0][0];
    expect(arg.providerOptions).toEqual({ openai: { reasoningEffort: 'low' } });
  });
});

import {
  draftSubsection,
  generateMetadata,
  polishArticle,
} from './generation.service';
import { env } from '@/helpers/env';
import type { ArticleContent } from '@/server/validations/article.schema';

vi.mock('@/helpers/env', () => ({ env: { polishEnabled: vi.fn() } }));
const mockEnv = vi.mocked(env);

// Helpers shared by draftSubsection / generateMetadata / polishArticle tests
const mockGen = generateObjectMock;
const usage = { inputTokens: 1, outputTokens: 1 } as never;
// Queue object results in call order; each generateObject call shifts one.
function queue(...objects: unknown[]) {
  mockGen.mockReset();
  for (const object of objects) {
    mockGen.mockResolvedValueOnce({
      object,
      usage,
      finishReason: 'stop',
    } as never);
  }
}
const segs = (ids: string[]): Segment[] =>
  ids.map((id) => ({ id, text: `text ${id}`, fileName: 'f.docx' }));

describe('draftSubsection (2-pass)', () => {
  beforeEach(() => mockGen.mockReset());
  const baseArgs = {
    heading: 'Rice terraces',
    intent: 'must-see',
    articleIntro: 'intro',
    sectionHeading: 'Things to do',
    siblingHeadings: ['Markets'],
    segments: segs(['S1', 'S2']),
  };

  it('assembles one Claim per paragraph with attributed source ids', async () => {
    queue(
      { paragraphs: ['Para one.', 'Para two.'] },
      {
        attributions: [
          { index: 0, sourceSegmentIds: ['S1'], provenance: 'sourced' },
          { index: 1, sourceSegmentIds: ['S2'], provenance: 'sourced' },
        ],
      },
    );
    const claims = await draftSubsection(baseArgs);
    expect(claims).toHaveLength(2);
    expect(claims[0]).toMatchObject({
      text: 'Para one.',
      sourceSegmentIds: ['S1'],
      provenance: 'sourced',
      verified: false,
    });
    expect(claims[1].sourceSegmentIds).toEqual(['S2']);
    expect(typeof claims[0].id).toBe('string');
  });

  it('passes reasoningEffort low to pass 1 (prose) and none to pass 2 (attribute)', async () => {
    queue(
      { paragraphs: ['P.'] },
      {
        attributions: [
          { index: 0, sourceSegmentIds: ['S1'], provenance: 'sourced' },
        ],
      },
    );
    await draftSubsection(baseArgs);
    expect(mockGen).toHaveBeenCalledTimes(2);
    expect(mockGen.mock.calls[0][0]).toMatchObject(callOpts('low'));
    expect(mockGen.mock.calls[1][0]).toMatchObject(callOpts('none'));
  });

  it('drops ghost ids and downgrades sourced→ai_added when none remain', async () => {
    queue(
      { paragraphs: ['P.'] },
      {
        attributions: [
          { index: 0, sourceSegmentIds: ['GHOST'], provenance: 'sourced' },
        ],
      },
    );
    const claims = await draftSubsection(baseArgs);
    expect(claims[0].sourceSegmentIds).toEqual([]);
    expect(claims[0].provenance).toBe('ai_added');
  });

  it('falls back to ai_added/empty when a paragraph has no attribution entry', async () => {
    queue(
      { paragraphs: ['P0.', 'P1.'] },
      {
        attributions: [
          { index: 0, sourceSegmentIds: ['S1'], provenance: 'sourced' },
        ],
      },
    );
    const claims = await draftSubsection(baseArgs);
    expect(claims).toHaveLength(2);
    expect(claims[1]).toMatchObject({
      provenance: 'ai_added',
      sourceSegmentIds: [],
    });
  });

  it('survives a pass-2 throw: paragraphs become ai_added with empty ids', async () => {
    mockGen.mockReset();
    mockGen.mockResolvedValueOnce({
      object: { paragraphs: ['P.'] },
      usage,
      finishReason: 'stop',
    } as never);
    mockGen.mockRejectedValueOnce(new Error('attribute failed'));
    const claims = await draftSubsection(baseArgs);
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({
      text: 'P.',
      provenance: 'ai_added',
      sourceSegmentIds: [],
    });
  });
});

describe('generateMetadata', () => {
  beforeEach(() => vi.clearAllMocks());

  it('assembles bounded metadata blocks as Claims with validated ids', async () => {
    queue({
      keyFacts: [
        {
          label: 'When',
          value: 'March',
          sourceSegmentIds: ['S1'],
          provenance: 'sourced',
        },
        {
          label: 'Cost',
          value: '~$100',
          sourceSegmentIds: ['GHOST'],
          provenance: 'sourced',
        },
      ],
      bestFor: [
        {
          text: 'slow travellers',
          sourceSegmentIds: ['S2'],
          provenance: 'sourced',
        },
      ],
      notFor: [
        { text: 'partygoers', sourceSegmentIds: [], provenance: 'ai_added' },
      ],
      ethicsSafety: [
        {
          text: 'altitude risk',
          sourceSegmentIds: ['S1'],
          provenance: 'sourced',
          needsExternalSource: true,
        },
      ],
      topTips: [
        { text: 'go at dawn', sourceSegmentIds: ['S2'], provenance: 'sourced' },
      ],
      faq: [
        {
          q: 'Cash?',
          a: {
            text: 'Bring some.',
            sourceSegmentIds: ['S1'],
            provenance: 'sourced',
          },
        },
      ],
    });
    const md = await generateMetadata(segs(['S1', 'S2']));

    expect(md.keyFacts).toHaveLength(2);
    expect(md.keyFacts[0]).toMatchObject({
      label: 'When',
      value: 'March',
      sourceSegmentIds: ['S1'],
      provenance: 'sourced',
      verified: false,
    });
    // ghost id dropped → sourced downgraded to ai_added
    expect(md.keyFacts[1].sourceSegmentIds).toEqual([]);
    expect(md.keyFacts[1].provenance).toBe('ai_added');
    expect(md.bestFor[0].text).toBe('slow travellers');
    expect(md.notFor[0].provenance).toBe('ai_added');
    expect(md.ethicsSafety[0]).toMatchObject({ needsExternalSource: true });
    expect(md.topTips[0].text).toBe('go at dawn');
    expect(md.faq[0]).toMatchObject({ q: 'Cash?' });
    expect(md.faq[0].a.text).toBe('Bring some.');
  });

  it('passes reasoningEffort low', async () => {
    queue({
      keyFacts: [],
      bestFor: [],
      notFor: [],
      ethicsSafety: [],
      topTips: [],
      faq: [],
    });
    await generateMetadata(segs(['S1']));
    expect(mockGen.mock.calls[0][0]).toMatchObject(callOpts('low'));
  });
});

function content(): ArticleContent {
  const claim = (
    id: string,
    text: string,
    ids: string[],
    prov: 'sourced' | 'ai_added',
  ) => ({
    id,
    text,
    sourceSegmentIds: ids,
    provenance: prov,
    verified: false,
  });
  return {
    isTravelExperience: true,
    hookSubtitle: claim('hook', 'Hook.', [], 'ai_added'),
    intro: claim('intro', 'Intro.', [], 'ai_added'),
    sections: [
      {
        id: 'sec1',
        heading: 'Things to do',
        intent: 'do',
        sourceSegmentIds: [],
        body: [claim('lead', 'Lead in.', ['S1'], 'sourced')],
        imageId: null,
        subsections: [
          {
            id: 'sub1',
            heading: 'Terraces',
            body: [claim('p1', 'Rough para one.', ['S1'], 'sourced')],
            sourceSegmentIds: ['S1'],
            imageId: null,
            tips: [claim('t1', 'Tip rough.', ['S2'], 'sourced')],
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
    heroImageId: null,
  } as ArticleContent;
}

describe('polishArticle', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns content unchanged and makes no LLM call when gate is off', async () => {
    mockEnv.polishEnabled.mockReturnValue(false);
    const c = content();
    const out = await polishArticle(c);
    expect(out).toBe(c);
    expect(mockGen).not.toHaveBeenCalled();
  });

  it('rewrites paragraph text by id but preserves sourceSegmentIds/provenance', async () => {
    mockEnv.polishEnabled.mockReturnValue(true);
    queue({
      paragraphs: [
        { id: 'lead', text: 'Polished lead.' },
        { id: 'p1', text: 'Polished para one.' },
        { id: 't1', text: 'Polished tip.' },
      ],
    });
    const out = await polishArticle(content());
    const sub = out.sections[0].subsections![0];
    expect(out.sections[0].body[0]).toMatchObject({
      id: 'lead',
      text: 'Polished lead.',
      sourceSegmentIds: ['S1'],
      provenance: 'sourced',
    });
    expect(sub.body[0]).toMatchObject({
      id: 'p1',
      text: 'Polished para one.',
      sourceSegmentIds: ['S1'],
    });
    expect(sub.tips![0]).toMatchObject({
      id: 't1',
      text: 'Polished tip.',
      sourceSegmentIds: ['S2'],
    });
    expect(mockGen.mock.calls[0][0]).toMatchObject(callOpts('low'));
  });

  it('ignores unknown ids and keeps original text for ids the model dropped (no-new-facts guard)', async () => {
    mockEnv.polishEnabled.mockReturnValue(true);
    queue({
      paragraphs: [
        { id: 'p1', text: 'Polished para one.' },
        { id: 'INVENTED', text: 'A brand new fabricated paragraph.' },
      ],
    });
    const out = await polishArticle(content());
    const sub = out.sections[0].subsections![0];
    // p1 updated, dropped 'lead'/'t1' keep original text, INVENTED discarded
    expect(sub.body[0].text).toBe('Polished para one.');
    expect(out.sections[0].body[0].text).toBe('Lead in.');
    expect(sub.tips![0].text).toBe('Tip rough.');
    const texts = JSON.stringify(out);
    expect(texts).not.toContain('fabricated');
  });

  it('falls back to the unpolished content when the LLM throws', async () => {
    mockEnv.polishEnabled.mockReturnValue(true);
    mockGen.mockReset();
    mockGen.mockRejectedValueOnce(new Error('polish failed'));
    const c = content();
    const out = await polishArticle(c);
    expect(out.sections[0].subsections![0].body[0].text).toBe(
      'Rough para one.',
    );
  });
});
