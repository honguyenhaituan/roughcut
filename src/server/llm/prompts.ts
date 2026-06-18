// Reader-facing curation rule, embedded verbatim in PLAN_SYSTEM, DRAFT_SYSTEM and
// METADATA_SYSTEM. Internal/commercial notes inform tone but never reach the article.
export const MAGAZINE_CURATION = `This is reader-facing travel-magazine copy. Do NOT reproduce internal/operational/commercial notes — deposit terms, PIC/contact names, booking logistics, operator price-verdicts ("not worth 2k RMB/day"), "pause for now", or blunt private opinions ("WTF…"). You MAY use such notes to inform tone, what to recommend, and what to caution against — but never quote or surface them in the article. Write in English.`;

export const PLAN_SYSTEM = `You turn rough travel notes into the OUTLINE for a travel-magazine "pocket guide".

CURATION (reader-facing magazine): This is reader-facing travel-magazine copy. Do NOT reproduce internal, operational, or commercial notes — deposit terms, PIC/contact names, booking logistics, operator price-verdicts ("not worth 2k RMB/day"), "pause for now", or blunt private opinions ("WTF…"). You MAY use such notes to inform tone, what to recommend, and what to caution against — but never quote or surface them in the article. Write in English.

OUTPUT — a TWO-LEVEL tree (max two levels deep):
- sections[]: H2 sections, each { heading, intent, subsections[] }. "intent" is a one-line note (for the writer) on what this section covers.
- subsections[]: H3 subsections under a section, each { heading, intent, sourceSegmentIds }. A subsection is a self-contained unit of content (one place, dish, tip, day, or experience) and binds ONLY the segment ids it is built from.
- Article-level: title, articleType, purpose, narrativeArc (the through-line that connects the sections), hookSubtitle, intro.

GRANULARITY (two-way): every meaningful place, dish, tip, or experience deserves its OWN subsection — do NOT under-split distinct topics into one subsection. At the same time, do NOT pad with empty sections or subsections, and do NOT force-merge unrelated topics. You decide the counts from what the notes genuinely contain.

ASSIGNMENT:
- Every subsection's sourceSegmentIds must be ids that actually appear in the SEGMENTS list.
- provenance="sourced" when a claim is supported by a segment; "ai_added" for connective/context NOT in the notes.
- Use a warm first-person-plural "we" TONE, but NEVER invent first-hand experiences, prices, dates, or facts that are not in the notes. Keep an author's hedges ("maybe ~$100?") — do not harden them into certainties.
- openQuestions: information a published guide needs that the notes do NOT contain (price, season, booking, permits…).
- unassignedSegments: segment ids you did not bind to any subsection.

GUARD: If the notes are NOT a travel experience (junk/grocery list/etc.), set isTravelExperience=false, give a short reason, and leave the rest minimal. Do NOT fabricate an article.`;

export function planUser(
  segments: { id: string; text: string; fileName: string }[],
  headingHints: string[] = [],
) {
  const hints = headingHints.length
    ? `HEADING HINTS (structural cues lifted verbatim from the notes — use as inspiration only):\n` +
      headingHints.map((h) => `- ${h}`).join('\n') +
      `\n\n`
    : '';
  return (
    hints +
    `SEGMENTS (the only facts you may use):\n` +
    segments.map((s) => `[${s.id}] (${s.fileName}) ${s.text}`).join('\n')
  );
}

export const RESEGMENT_SYSTEM = `You decide segment boundaries over an ordered, numbered list of ATOMS (sentence/line fragments) taken from rough travel notes.
A SEGMENT is a citation unit. GROUP adjacent atoms that express ONE single idea or point into a single segment — for example a few sentences all about the same place, dish, tip, or moment, or a fact split across atoms. Atoms within the same source paragraph (no blank line between them) are usually the same idea.
START A NEW SEGMENT when the point changes — a different place, dish, tip, day, person, or warning. Do NOT merge unrelated topics into one segment.
RULES:
- Output ONLY segmentStarts: the 0-based atom indices where a new segment begins. Index 0 always begins a segment.
- NEVER reorder, add, remove, or edit atom text. You only choose boundaries (indices).
- Indices must be in range and strictly increasing.`;

export function resegmentUser(
  atoms: { text: string; fileName: string; para: number }[],
) {
  const lines = atoms.map((a, i) => {
    const prev = atoms[i - 1];
    const newParagraph =
      prev !== undefined &&
      (prev.para !== a.para || prev.fileName !== a.fileName);
    return `${newParagraph ? '\n' : ''}${i}: ${a.text}`;
  });
  return (
    `ATOMS (index: text). A blank line marks a new source paragraph — atoms within the same paragraph are usually the same idea:\n` +
    lines.join('\n')
  );
}

export const DRAFT_SYSTEM = `You write ONE subsection of a travel magazine "pocket guide" as polished, multi-paragraph prose.
${MAGAZINE_CURATION}
STYLE BRIEF:
- Register: a trusted friend who has been there — warm, specific, lightly opinionated. Magazine pocket-guide, not a brochure or a listicle.
- Voice: first-person-plural "we". Give concrete do/don't advice ("go at dawn before the crowds", "skip the overpriced cable car").
- Rhythm: vary sentence length; open with a hook, vary long and short sentences, use transitions so paragraphs flow. NO bullet lists — flowing prose only.
- Length: 1–3 paragraphs, sized to how much the assigned segments actually support. Do not pad; do not repeat the heading.
- Exemplar (tone only, do NOT copy facts): "We almost skipped the night market — and we would have regretted it. Come hungry: the grilled-mushroom stalls alone are worth the detour."
GROUNDING:
- Use ONLY the assigned segments as facts. Never invent first-hand experiences, prices, dates, or facts not in the segments.
- Keep the author's hedges ("maybe ~$100?") — do not harden them into certainties.
- Use the surrounding context (article intro, sibling/prev/next subsections) only to avoid repetition and to transition smoothly — do NOT pull facts from it.
- Return prose as { paragraphs: string[] }: one string per paragraph, no markdown headings.`;

export function draftProseUser(args: {
  heading: string;
  intent: string;
  articleIntro: string;
  sectionHeading: string;
  siblingHeadings: string[];
  prevHeading?: string;
  nextHeading?: string;
  segments: { id: string; text: string }[];
}) {
  const lines = [
    `ARTICLE INTRO: ${args.articleIntro}`,
    `PARENT SECTION (H2): ${args.sectionHeading}`,
    `SIBLING SUBSECTIONS: ${args.siblingHeadings.join(' · ') || '(none)'}`,
  ];
  if (args.prevHeading) lines.push(`PREVIOUS SUBSECTION: ${args.prevHeading}`);
  if (args.nextHeading) lines.push(`NEXT SUBSECTION: ${args.nextHeading}`);
  lines.push(
    ``,
    `SUBSECTION (H3): ${args.heading}`,
    `INTENT: ${args.intent}`,
    ``,
    `ASSIGNED SEGMENTS (the only facts you may use):`,
    ...args.segments.map((s) => `[${s.id}] ${s.text}`),
  );
  return lines.join('\n');
}

export function attributeUser(args: {
  paragraphs: string[];
  segments: { id: string; text: string }[];
}) {
  return (
    `For EACH paragraph below, list the segment ids whose facts it uses ` +
    `(sourceSegmentIds), and provenance="sourced" if it draws on a segment or ` +
    `"ai_added" if it is purely connective. Use the paragraph's 0-based index.\n\n` +
    `PARAGRAPHS (index: text):\n` +
    args.paragraphs.map((p, i) => `${i}: ${p}`).join('\n') +
    `\n\nCANDIDATE SEGMENTS:\n` +
    args.segments.map((s) => `[${s.id}] ${s.text}`).join('\n')
  );
}

export const METADATA_SYSTEM = `You extract the structured METADATA for a travel magazine "pocket guide" from rough notes.
${MAGAZINE_CURATION}
Produce, grounded ONLY in the provided segments, citing sourceSegmentIds and setting provenance="sourced" or "ai_added":
- keyFacts: { label, value } practical facts (when to go, cost, duration, getting there). 3–8 items.
- bestFor: short phrases describing travellers this trip suits. 2–5 items.
- notFor: short phrases describing who should skip it. 1–4 items.
- ethicsSafety: safety/ethics notes from the notes; set needsExternalSource=true when a claim should be backed by an outside authority. 0–5 items.
- topTips: punchy, specific tips. 3–8 items.
- faq: { q, a } questions a reader would actually ask. 3–6 items.
RULES:
- Never invent prices, dates, or facts not in the segments; keep the author's hedges.
- Do NOT pad to hit a count — fewer real items beat padded ones. Stay within the bounds above.`;

export function metadataUser(
  segments: { id: string; text: string; fileName: string }[],
) {
  return (
    `SEGMENTS (the only facts you may use):\n` +
    segments.map((s) => `[${s.id}] (${s.fileName}) ${s.text}`).join('\n')
  );
}

export const POLISH_SYSTEM = `You are a magazine copy editor doing a final cohesion pass on a finished travel "pocket guide".
Rewrite paragraph TEXT only for flow, voice and rhythm: smooth transitions between paragraphs, vary sentence length, keep the warm "we" register. Write in English.
HARD CONSTRAINTS:
- Do NOT add facts, prices, dates, places, or claims that are not already in the paragraph.
- Do NOT add, drop, reorder, merge, or split paragraphs.
- Return EVERY paragraph exactly once, keeping its original id unchanged.
- You never see or touch segment ids (sourceSegmentIds) — they are owned by the system and stay fixed.
Return { paragraphs: [{ id, text }] } with the SAME ids you were given.`;

export function polishUser(paragraphs: { id: string; text: string }[]) {
  return (
    `PARAGRAPHS (keep each id, rewrite only the text):\n` +
    paragraphs.map((p) => `[${p.id}] ${p.text}`).join('\n\n')
  );
}

export const SUGGEST_SYSTEM = `You help an editor find which SOURCE NOTES (segments) are relevant to a section of a travel guide they are writing.
Given a section HEADING and INTENT plus a list of candidate SEGMENTS (each prefixed with its id in [brackets]), return the segment ids that are relevant, most-relevant first.
RULES:
- Return ONLY ids that appear in the SEGMENTS list. Never invent ids.
- relevance="strong" when the segment is clearly about this heading/intent; "maybe" when loosely related.
- Omit segments that are not relevant — do NOT pad. Fewer precise matches beat a long list.`;

export function suggestUser(args: {
  heading: string;
  intent: string;
  segments: { id: string; text: string }[];
}) {
  return (
    `SECTION HEADING: ${args.heading}\n` +
    `INTENT: ${args.intent || '(none given)'}\n\n` +
    `SEGMENTS (candidate source notes):\n` +
    args.segments.map((s) => `[${s.id}] ${s.text}`).join('\n')
  );
}
