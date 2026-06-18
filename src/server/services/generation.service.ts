import { env } from '@/helpers/env';
import { model, logLlm, callOpts } from '@/server/llm/client';
import {
  DRAFT_SYSTEM,
  draftProseUser,
  attributeUser,
  METADATA_SYSTEM,
  metadataUser,
  PLAN_SYSTEM,
  planUser,
  POLISH_SYSTEM,
  polishUser,
} from '@/server/llm/prompts';
import {
  attributionSchema,
  draftProseSchema,
  metadataOutputSchema,
  planOutputSchema,
  polishOutputSchema,
  type ArticleContent,
  type Claim,
  type Segment,
} from '@/server/validations/article.schema';
import { generateObject } from 'ai';
import 'server-only';

const cid = () => crypto.randomUUID();

export function validateSourceIds(ids: string[], pool: Set<string>): string[] {
  return ids.filter((id) => pool.has(id));
}
export function resolveProvenance<P extends string>(
  provenance: P,
  validatedIds: string[],
): P | 'ai_added' {
  return provenance === 'sourced' && validatedIds.length === 0
    ? 'ai_added'
    : provenance;
}

export async function planOutline(
  segments: Segment[],
  headingHints: string[],
): Promise<{ title: string; articleType: string; content: ArticleContent }> {
  const started = Date.now();
  const { object, usage, finishReason } = await generateObject({
    model: model(),
    schema: planOutputSchema,
    system: PLAN_SYSTEM,
    prompt: planUser(segments, headingHints),
    maxRetries: 1,
    ...callOpts('low'),
  });
  logLlm('plan', Date.now() - started, usage, finishReason);

  const pool = new Set(segments.map((s) => s.id));
  const claim = (c: {
    text: string;
    sourceSegmentIds: string[];
    provenance: 'sourced' | 'ai_added';
  }) => {
    const sourceSegmentIds = validateSourceIds(c.sourceSegmentIds, pool);
    return {
      id: cid(),
      text: c.text,
      sourceSegmentIds,
      provenance: resolveProvenance(c.provenance, sourceSegmentIds),
      verified: false,
    };
  };

  // Track which segments end up bound to a subsection so we can reconcile the rest.
  const bound = new Set<string>();
  const sections = object.sections.map((s) => ({
    id: cid(),
    heading: s.heading,
    intent: s.intent,
    sourceSegmentIds: [] as string[],
    body: [],
    imageId: null,
    subsections: s.subsections.map((sub) => {
      const sourceSegmentIds = validateSourceIds(sub.sourceSegmentIds, pool);
      sourceSegmentIds.forEach((id) => bound.add(id));
      return {
        id: cid(),
        heading: sub.heading,
        intent: sub.intent,
        body: [],
        sourceSegmentIds,
        imageId: null,
      };
    }),
  }));

  // Exhaustive reconcile: any real segment bound to no subsection (plus the
  // model's own declared leftovers) is surfaced in unassignedSegments — never
  // dropped silently. Dedupe and keep input order.
  const declared = validateSourceIds(object.unassignedSegments, pool);
  const leftover = new Set([
    ...declared,
    ...segments.map((s) => s.id).filter((id) => !bound.has(id)),
  ]);
  const unassignedSegments = segments
    .map((s) => s.id)
    .filter((id) => leftover.has(id));

  const subsectionCount = sections.reduce(
    (n, s) => n + s.subsections.length,
    0,
  );
  console.info(
    `[outline] ${sections.length} sections · ${subsectionCount} subsections · ${bound.size}/${segments.length} segments bound · ${unassignedSegments.length} unassigned`,
  );

  const content: ArticleContent = {
    isTravelExperience: object.isTravelExperience,
    hookSubtitle: claim(object.hookSubtitle),
    intro: claim(object.intro),
    sections,
    keyFacts: [],
    bestFor: [],
    notFor: [],
    ethicsSafety: [],
    topTips: [],
    faq: [],
    openQuestions: object.openQuestions,
    unassignedSegments,
    heroImageId: null,
    narrativeArc: object.narrativeArc,
  };
  return { title: object.title, articleType: object.articleType, content };
}

// Two-pass per subsection (D2/D8): pass 1 writes magazine prose (low reasoning),
// pass 2 attributes each paragraph to segment ids (no reasoning — cheap mapping).
// A pass-2 failure never breaks the draft: paragraphs fall back to ai_added/[].
export async function draftSubsection(args: {
  heading: string;
  intent: string;
  articleIntro: string;
  sectionHeading: string;
  siblingHeadings: string[];
  prevHeading?: string;
  nextHeading?: string;
  segments: Segment[];
}): Promise<Claim[]> {
  const pool = new Set(args.segments.map((s) => s.id));

  const t1 = Date.now();
  const prose = await generateObject({
    model: model(),
    schema: draftProseSchema,
    system: DRAFT_SYSTEM,
    prompt: draftProseUser({
      heading: args.heading,
      intent: args.intent,
      articleIntro: args.articleIntro,
      sectionHeading: args.sectionHeading,
      siblingHeadings: args.siblingHeadings,
      prevHeading: args.prevHeading,
      nextHeading: args.nextHeading,
      segments: args.segments.map((s) => ({ id: s.id, text: s.text })),
    }),
    maxRetries: 1,
    ...callOpts('low'),
  });
  logLlm(
    `draft:${args.heading}`,
    Date.now() - t1,
    prose.usage,
    prose.finishReason,
  );
  const paragraphs = prose.object.paragraphs;

  let byIndex = new Map<
    number,
    { sourceSegmentIds: string[]; provenance: 'sourced' | 'ai_added' }
  >();
  try {
    const t2 = Date.now();
    const attr = await generateObject({
      model: model(),
      schema: attributionSchema,
      system: DRAFT_SYSTEM,
      prompt: attributeUser({
        paragraphs,
        segments: args.segments.map((s) => ({ id: s.id, text: s.text })),
      }),
      maxRetries: 1,
      ...callOpts('none'),
    });
    logLlm(
      `attribute:${args.heading}`,
      Date.now() - t2,
      attr.usage,
      attr.finishReason,
    );
    byIndex = new Map(
      attr.object.attributions.map((a) => [
        a.index,
        { sourceSegmentIds: a.sourceSegmentIds, provenance: a.provenance },
      ]),
    );
  } catch {
    // Pass-2 failed: keep the prose, treat every paragraph as connective.
  }

  return paragraphs.map((text, i) => {
    const a = byIndex.get(i);
    const sourceSegmentIds = validateSourceIds(a?.sourceSegmentIds ?? [], pool);
    const provenance = resolveProvenance(
      a?.provenance ?? 'ai_added',
      sourceSegmentIds,
    );
    return { id: cid(), text, sourceSegmentIds, provenance, verified: false };
  });
}

export async function generateMetadata(
  segments: Segment[],
): Promise<
  Pick<
    ArticleContent,
    'keyFacts' | 'bestFor' | 'notFor' | 'ethicsSafety' | 'topTips' | 'faq'
  >
> {
  const pool = new Set(segments.map((s) => s.id));
  const claim = (c: {
    text: string;
    sourceSegmentIds: string[];
    provenance: 'sourced' | 'ai_added';
  }): Claim => {
    const sourceSegmentIds = validateSourceIds(c.sourceSegmentIds, pool);
    return {
      id: cid(),
      text: c.text,
      sourceSegmentIds,
      provenance: resolveProvenance(c.provenance, sourceSegmentIds),
      verified: false,
    };
  };

  const started = Date.now();
  const { object, usage, finishReason } = await generateObject({
    model: model(),
    schema: metadataOutputSchema,
    system: METADATA_SYSTEM,
    prompt: metadataUser(
      segments.map((s) => ({ id: s.id, text: s.text, fileName: s.fileName })),
    ),
    maxRetries: 1,
    ...callOpts('low'),
  });
  logLlm('metadata', Date.now() - started, usage, finishReason);

  return {
    keyFacts: object.keyFacts.map((k) => ({
      ...claim({
        text: k.value,
        sourceSegmentIds: k.sourceSegmentIds,
        provenance: k.provenance,
      }),
      label: k.label,
      value: k.value,
    })),
    bestFor: object.bestFor.map(claim),
    notFor: object.notFor.map(claim),
    ethicsSafety: object.ethicsSafety.map((e) => ({
      ...claim(e),
      needsExternalSource: e.needsExternalSource,
    })),
    topTips: object.topTips.map(claim),
    faq: object.faq.map((f) => ({ id: cid(), q: f.q, a: claim(f.a) })),
  };
}

// Whole-article cohesion pass (D10), gated by env.polishEnabled(). It rewrites
// ONLY paragraph text, matched by claim id; ids the model drops keep their
// original text, and ids it invents are discarded — so polish can never add a
// fact or a segment id that was not already present. Any failure falls back to
// the unpolished content (never blocks "ready").
export async function polishArticle(
  content: ArticleContent,
): Promise<ArticleContent> {
  if (!env.polishEnabled()) return content;

  const targets: Claim[] = [];
  for (const s of content.sections) {
    targets.push(...s.body);
    for (const sub of s.subsections ?? []) {
      targets.push(...sub.body);
      if (sub.tips) targets.push(...sub.tips);
    }
  }
  if (targets.length === 0) return content;

  let rewritten: Map<string, string>;
  try {
    const started = Date.now();
    const { object, usage, finishReason } = await generateObject({
      model: model(),
      schema: polishOutputSchema,
      system: POLISH_SYSTEM,
      prompt: polishUser(targets.map((c) => ({ id: c.id, text: c.text }))),
      maxRetries: 1,
      ...callOpts('low'),
    });
    logLlm('polish', Date.now() - started, usage, finishReason);
    const known = new Set(targets.map((c) => c.id));
    rewritten = new Map(
      object.paragraphs
        .filter((p) => known.has(p.id))
        .map((p) => [p.id, p.text]),
    );
  } catch {
    return content; // polish failure must not block ready
  }

  // Rewrite text only; ids/sourceSegmentIds/provenance/verified are untouched.
  const apply = (c: Claim): Claim =>
    rewritten.has(c.id) ? { ...c, text: rewritten.get(c.id)! } : c;

  return {
    ...content,
    sections: content.sections.map((s) => ({
      ...s,
      body: s.body.map(apply),
      subsections: s.subsections?.map((sub) => ({
        ...sub,
        body: sub.body.map(apply),
        tips: sub.tips?.map(apply),
      })),
    })),
  };
}
