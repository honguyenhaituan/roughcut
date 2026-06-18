import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';

// Live eval — hits the real LiteLLM gateway. Gated so it never runs (or costs
// tokens) in the default `pnpm test`. Enable with: GOLDEN=1 pnpm test golden
const GOLDEN = !!process.env.GOLDEN;

// Per-step reasoning ceilings (tokens). Budget keys match the prefix of the
// logLlm() label: planOutline logs 'plan', grouping logs 'group:Natoms', etc.
// Do NOT key on 'outline' — logLlm uses 'plan', not 'outline'.
const BUDGET: Record<string, number> = {
  plan: 4000,
  group: 4000,
  metadata: 4000,
  draft: 4000,
  attribute: 0,
};

// Internal / B2B / commercial notes that MUST NOT surface in reader-facing copy
// (curation lives in the prompt, not a stage — so we spot-check the OUTPUT).
// NOTE: "deposit" is intentionally NOT here — it's a normal reader-facing travel
// word ("some homestays ask for a deposit"); only genuinely internal/operational
// phrases belong on this list.
const FORBIDDEN = ['PIC', 'not worth 2k', 'pause for now', 'WTF', '2k RMB/day'];

describe.skipIf(!GOLDEN)('golden: Yunnan pipeline', () => {
  // Imported lazily so the module graph (which pulls server-only LLM client)
  // is only evaluated when the gate is on.
  type Mod = {
    parse: typeof import('@/server/services/parse.service');
    reseg: typeof import('@/server/services/resegment.service');
    gen: typeof import('@/server/services/generation.service');
    schema: typeof import('@/server/validations/article.schema');
  };
  const mod = {} as Mod;

  // Captured stdout from logLlm() across the whole run, for reasoning parsing.
  let logBuf = '';
  const origInfo = console.info;

  let result: {
    segmentCount: number;
    truncated: boolean;
    title: string;
    content: import('@/server/validations/article.schema').ArticleContent;
    renderedText: string;
  };

  beforeAll(async () => {
    loadEnv(); // .env carries LITELLM_BASE_URL / _API_KEY / _MODEL
    loadEnv({ path: '.env.local', override: false });

    mod.parse = await import('@/server/services/parse.service');
    mod.reseg = await import('@/server/services/resegment.service');
    mod.gen = await import('@/server/services/generation.service');
    mod.schema = await import('@/server/validations/article.schema');

    console.info = (...args: unknown[]) => {
      logBuf += args.map(String).join(' ') + '\n';
      origInfo(...args);
    };

    try {
      const docPath = resolve(
        process.cwd(),
        'Yunnan Trip Feb 2026 Brain Dump.docx',
      );
      const buffer = readFileSync(docPath);
      const file = {
        name: 'Yunnan Trip Feb 2026 Brain Dump.docx',
        buffer,
        mimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };

      const parsed = await mod.parse.parseFiles([file]);

      // Re-derive atoms from the FULL sources (no truncation path).
      const atoms = parsed.sources.flatMap((s) =>
        mod.parse.atomize(s.text, s.fileName),
      );
      const segments = await mod.reseg.segmentAtoms(atoms);
      const headingHints = atoms
        .filter((a) => a.kind === 'heading')
        .map((a) => a.text);

      const { title, content } = await mod.gen.planOutline(
        segments,
        headingHints,
      );
      const metadata = await mod.gen.generateMetadata(segments);
      const fullContent = { ...content, ...metadata };

      // Draft every subsection (and section without subsections as a leaf).
      const intro = fullContent.intro.text;
      for (const section of fullContent.sections) {
        const subs = section.subsections ?? [];
        const siblingHeadings = subs.map((s) => s.heading);
        for (let i = 0; i < subs.length; i++) {
          const sub = subs[i];
          const assigned = segments.filter((s) =>
            sub.sourceSegmentIds.includes(s.id),
          );
          sub.body = await mod.gen.draftSubsection({
            heading: sub.heading,
            intent: sub.intent ?? '',
            articleIntro: intro,
            sectionHeading: section.heading,
            siblingHeadings,
            prevHeading: subs[i - 1]?.heading,
            nextHeading: subs[i + 1]?.heading,
            segments: assigned,
          });
        }
      }

      // Flatten ALL rendered prose for the curation spot-check.
      const renderedText = [
        fullContent.hookSubtitle.text,
        fullContent.intro.text,
        ...fullContent.sections.flatMap((s) => [
          s.heading,
          ...s.body.map((c) => c.text),
          ...(s.subsections ?? []).flatMap((sub) => [
            sub.heading,
            ...sub.body.map((c) => c.text),
            ...(sub.tips ?? []).map((t) => t.text),
          ]),
        ]),
        ...fullContent.bestFor.map((c) => c.text),
        ...fullContent.notFor.map((c) => c.text),
        ...fullContent.topTips.map((c) => c.text),
        ...fullContent.ethicsSafety.map((c) => c.text),
        ...fullContent.faq.flatMap((f) => [f.q, f.a.text]),
        ...fullContent.keyFacts.map((k) => `${k.label} ${k.value}`),
      ].join('\n');

      result = {
        segmentCount: segments.length,
        truncated: parsed.truncated,
        title,
        content: fullContent,
        renderedText,
      };
    } finally {
      console.info = origInfo;
    }
  }, 600_000);

  it('segments the doc much finer than the old 52', () => {
    expect(result.segmentCount).toBeGreaterThan(120);
  });

  it('does not truncate the source', () => {
    expect(result.truncated).toBe(false);
  });

  it('produces a 2-level structure: sections carry subsections', () => {
    const withSubs = result.content.sections.filter(
      (s) => (s.subsections ?? []).length > 0,
    );
    expect(result.content.sections.length).toBeGreaterThan(0);
    expect(withSubs.length).toBeGreaterThan(0);
  });

  it('writes multi-paragraph prose in at least one subsection', () => {
    const multiPara = result.content.sections
      .flatMap((s) => s.subsections ?? [])
      .some((sub) => sub.body.length >= 2);
    expect(multiPara).toBe(true);
  });

  it('keeps internal / B2B notes OUT of the reader-facing output', () => {
    // All-caps acronyms (PIC, WTF) match as whole UPPERCASE tokens — a bare
    // lowercased substring would false-positive on "PICturesque"/"tyPICal"/etc.
    // Multi-word phrases use case-insensitive substring (long enough to be safe).
    const text = result.renderedText;
    const leaks = (term: string) =>
      /^[A-Z]+$/.test(term)
        ? new RegExp(`\\b${term}\\b`).test(text)
        : text.toLowerCase().includes(term.toLowerCase());
    // Check ALL phrases in one pass so a failure reports every real leak.
    const leaked = FORBIDDEN.filter(leaks);
    expect(
      leaked,
      `forbidden internal phrases leaked: ${leaked.join(', ')}`,
    ).toEqual([]);
  });

  it('keeps every step within its reasoning budget', async () => {
    const { maxReasoningByStep } = await import('./reasoning-log');
    const seen = maxReasoningByStep(logBuf);
    for (const [step, max] of Object.entries(seen)) {
      const budget = BUDGET[step];
      if (budget === undefined) continue; // ignore unbudgeted steps
      expect(
        max,
        `${step} reasoning ${max} > budget ${budget}`,
      ).toBeLessThanOrEqual(budget);
    }
    // sanity: the grouping step actually ran and was logged
    expect(Object.keys(seen).length).toBeGreaterThan(0);
  });
});
