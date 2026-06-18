import { describe, it, expect } from 'vitest';
import {
  RESEGMENT_SYSTEM,
  resegmentUser,
  PLAN_SYSTEM,
  planUser,
  DRAFT_SYSTEM,
  draftProseUser,
  attributeUser,
} from './prompts';

describe('RESEGMENT_SYSTEM', () => {
  it('is merge-biased: groups adjacent atoms of one idea, drops the fine-bias', () => {
    expect(RESEGMENT_SYSTEM).toMatch(/group adjacent atoms/i);
    expect(RESEGMENT_SYSTEM).toMatch(/one single idea/i);
    expect(RESEGMENT_SYSTEM).not.toMatch(/prefer fine/i);
  });

  it('starts a new segment when the point changes', () => {
    expect(RESEGMENT_SYSTEM).toMatch(/new segment when the point changes/i);
    expect(RESEGMENT_SYSTEM).toMatch(/different place, dish/i);
  });

  it('uses the same-paragraph hint', () => {
    expect(RESEGMENT_SYSTEM).toMatch(/same source paragraph/i);
  });

  it('constrains the model to boundaries only (verbatim, no edits)', () => {
    expect(RESEGMENT_SYSTEM).toMatch(/segmentStarts/);
    expect(RESEGMENT_SYSTEM).toMatch(/NEVER reorder, add, remove, or edit/i);
    expect(RESEGMENT_SYSTEM).toMatch(/strictly increasing/i);
  });
});

describe('resegmentUser', () => {
  it('renders atoms as a 0-based index:text list with a paragraph gap', () => {
    const out = resegmentUser([
      { text: 'First.', fileName: 'n.txt', para: 0 },
      { text: 'Still first.', fileName: 'n.txt', para: 0 },
      { text: 'New para.', fileName: 'n.txt', para: 1 },
    ]);
    expect(out).toContain('0: First.');
    expect(out).toContain('1: Still first.');
    expect(out).toContain('2: New para.');
    // A blank line precedes the first atom of the new paragraph (index 2).
    expect(out).toMatch(/1: Still first\.\n\n2: New para\./);
  });
});

describe('PLAN_SYSTEM (nested outline)', () => {
  it('embeds the magazine-curation block (no internal/operational notes)', () => {
    expect(PLAN_SYSTEM).toMatch(/reader-facing travel-magazine/i);
    expect(PLAN_SYSTEM).toMatch(/Do NOT reproduce internal/i);
    expect(PLAN_SYSTEM).toMatch(/deposit terms/i);
    expect(PLAN_SYSTEM).toMatch(/never quote or surface them/i);
  });
  it('forces English output', () => {
    expect(PLAN_SYSTEM).toMatch(/Write in English/i);
  });
  it('asks for a two-level section -> subsection tree', () => {
    expect(PLAN_SYSTEM).toMatch(/subsection/i);
    expect(PLAN_SYSTEM).toMatch(/narrativeArc/);
  });
  it('gives two-way granularity guidance (do not under-split, do not pad)', () => {
    expect(PLAN_SYSTEM).toMatch(/under-split/i);
    expect(PLAN_SYSTEM).toMatch(/pad/i);
  });
  it('keeps the junk guard', () => {
    expect(PLAN_SYSTEM).toMatch(/isTravelExperience=false/);
  });
});

describe('planUser', () => {
  it('lists segments with id, fileName and text, plus heading hints', () => {
    const out = planUser(
      [{ id: 'S1', text: 'Lijiang old town.', fileName: 'a.txt' }],
      ['Why Yunnan?'],
    );
    expect(out).toContain('[S1] (a.txt) Lijiang old town.');
    expect(out).toContain('Why Yunnan?');
  });
  it('omits the heading-hints block when there are none', () => {
    const out = planUser([{ id: 'S1', text: 'x', fileName: 'a.txt' }], []);
    expect(out).not.toMatch(/HEADING HINTS/i);
  });
});

describe('DRAFT_SYSTEM', () => {
  it('carries the magazine-curation block (no internal/commercial notes)', () => {
    expect(DRAFT_SYSTEM).toMatch(/reader-facing travel-magazine/i);
    expect(DRAFT_SYSTEM).toMatch(/deposit terms/i);
    expect(DRAFT_SYSTEM).toMatch(/PIC\/contact names/i);
    expect(DRAFT_SYSTEM).toMatch(/never quote or surface them/i);
  });
  it('writes in English and uses a "we" voice', () => {
    expect(DRAFT_SYSTEM).toMatch(/English/);
    expect(DRAFT_SYSTEM).toMatch(/\bwe\b/i);
  });
  it('asks for multi-paragraph prose (not per-sentence claims)', () => {
    expect(DRAFT_SYSTEM).toMatch(/paragraph/i);
  });
});

describe('draftProseUser', () => {
  it('renders cross-section context and assigned segments', () => {
    const out = draftProseUser({
      heading: 'Rice terraces',
      intent: 'the must-see hike',
      articleIntro: 'Yunnan in spring.',
      sectionHeading: 'Things to do',
      siblingHeadings: ['Homestays', 'Markets'],
      prevHeading: 'Getting there',
      nextHeading: 'Homestays',
      segments: [{ id: 'S1', text: 'Terraces flood in March.' }],
    });
    expect(out).toContain('Rice terraces');
    expect(out).toContain('the must-see hike');
    expect(out).toContain('Yunnan in spring.');
    expect(out).toContain('Things to do');
    expect(out).toContain('Homestays');
    expect(out).toContain('Getting there');
    expect(out).toContain('[S1]');
    expect(out).toContain('Terraces flood in March.');
  });
  it('omits the prev/next lines when not provided', () => {
    const out = draftProseUser({
      heading: 'H',
      intent: 'I',
      articleIntro: 'intro',
      sectionHeading: 'Sec',
      siblingHeadings: [],
      segments: [],
    });
    expect(out).not.toMatch(/PREVIOUS SUBSECTION/);
    expect(out).not.toMatch(/NEXT SUBSECTION/);
  });
});

describe('attributeUser', () => {
  it('numbers each paragraph and lists candidate segments', () => {
    const out = attributeUser({
      paragraphs: ['First para.', 'Second para.'],
      segments: [{ id: 'S1', text: 'fact one' }],
    });
    expect(out).toMatch(/0:\s*First para\./);
    expect(out).toMatch(/1:\s*Second para\./);
    expect(out).toContain('[S1] fact one');
  });
});

import { METADATA_SYSTEM, metadataUser } from './prompts';

describe('METADATA_SYSTEM', () => {
  it('carries the magazine-curation block and bounds the lists', () => {
    expect(METADATA_SYSTEM).toMatch(/reader-facing travel-magazine/i);
    expect(METADATA_SYSTEM).toMatch(/deposit terms/i);
    expect(METADATA_SYSTEM).toMatch(/keyFacts/);
    expect(METADATA_SYSTEM).toMatch(/faq/i);
    // bounded counts to fight padding
    expect(METADATA_SYSTEM).toMatch(/\b3\b/);
  });
});

describe('metadataUser', () => {
  it('lists the segments as the only fact pool', () => {
    const out = metadataUser([
      { id: 'S1', text: 'open 9am', fileName: 'f.docx' },
    ]);
    expect(out).toContain('[S1]');
    expect(out).toContain('open 9am');
  });
});

import { POLISH_SYSTEM, polishUser } from './prompts';

describe('POLISH_SYSTEM', () => {
  it('forbids new facts and id changes', () => {
    expect(POLISH_SYSTEM).toMatch(/do not (add|introduce)/i);
    expect(POLISH_SYSTEM).toMatch(/\bid\b/i);
    expect(POLISH_SYSTEM).toMatch(/segment ids/i);
  });
});

describe('polishUser', () => {
  it('renders each paragraph with its id for round-trip matching', () => {
    const out = polishUser([
      { id: 'c1', text: 'Rough one.' },
      { id: 'c2', text: 'Rough two.' },
    ]);
    expect(out).toContain('c1');
    expect(out).toContain('Rough one.');
    expect(out).toContain('c2');
  });
});

import { SUGGEST_SYSTEM, suggestUser } from './prompts';

describe('SUGGEST_SYSTEM', () => {
  it('ranks relevant segment ids and forbids inventing ids', () => {
    expect(SUGGEST_SYSTEM).toMatch(/relevant/i);
    expect(SUGGEST_SYSTEM).toMatch(/most-relevant first/i);
    expect(SUGGEST_SYSTEM).toMatch(/never invent ids/i);
    expect(SUGGEST_SYSTEM).toMatch(/strong/);
    expect(SUGGEST_SYSTEM).toMatch(/maybe/);
  });
});

describe('suggestUser', () => {
  it('renders heading, intent and candidate segments', () => {
    const out = suggestUser({
      heading: 'Where to stay',
      intent: 'lodging picks',
      segments: [{ id: 'S1', text: 'Linden Centre courtyard stay' }],
    });
    expect(out).toContain('SECTION HEADING: Where to stay');
    expect(out).toContain('lodging picks');
    expect(out).toContain('[S1] Linden Centre courtyard stay');
  });
});
