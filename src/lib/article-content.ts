import type { ArticleContent, Claim, Subsection } from '@/types';

/**
 * Replace a claim anywhere in the content by id.
 * Preserves any extra fields on the original claim (label/value/needsExternalSource)
 * by spreading original first, then the updated values. Recurses into
 * section.subsections[].body and subsection.tips.
 */
export function replaceClaim(
  c: ArticleContent,
  updated: Claim,
): ArticleContent {
  const m = <T extends Claim>(cl: T): T =>
    cl.id === updated.id ? { ...cl, ...updated } : cl;
  const mapSub = (sub: Subsection): Subsection => ({
    ...sub,
    body: sub.body.map(m),
    ...(sub.tips ? { tips: sub.tips.map(m) } : {}),
  });
  return {
    ...c,
    hookSubtitle: m(c.hookSubtitle),
    intro: m(c.intro),
    sections: c.sections.map((s) => ({
      ...s,
      body: s.body.map(m),
      ...(s.subsections ? { subsections: s.subsections.map(mapSub) } : {}),
    })),
    keyFacts: c.keyFacts.map(m),
    bestFor: c.bestFor.map(m),
    notFor: c.notFor.map(m),
    ethicsSafety: c.ethicsSafety.map(m),
    topTips: c.topTips.map(m),
    faq: c.faq.map((f) => ({ ...f, a: m(f.a) })),
  };
}

/**
 * Split a claim list: set the target claim's text to `beforeText` and insert
 * `newClaim` immediately after it. Returns the list unchanged (same reference)
 * if the target claim isn't found.
 */
function splitList(
  list: Claim[],
  claimId: string,
  beforeText: string,
  newClaim: Claim,
): Claim[] {
  const idx = list.findIndex((cl) => cl.id === claimId);
  if (idx === -1) return list;
  const next = [...list];
  next[idx] = { ...next[idx], text: beforeText };
  next.splice(idx + 1, 0, newClaim);
  return next;
}

/**
 * Split a body claim: truncate the target to `beforeText` and insert `newClaim`
 * after it. Used when the user presses Enter to start a new paragraph as its
 * own claim. When `subsectionId` is given, the split happens inside that
 * subsection's body; otherwise it happens in the section's lead-in body.
 * Returns content unchanged if the section/subsection/claim isn't found.
 */
export function splitClaimInSection(
  c: ArticleContent,
  sectionId: string,
  claimId: string,
  beforeText: string,
  newClaim: Claim,
  subsectionId?: string,
): ArticleContent {
  return {
    ...c,
    sections: c.sections.map((s) => {
      if (s.id !== sectionId) return s;
      if (subsectionId) {
        if (!s.subsections) return s;
        return {
          ...s,
          subsections: s.subsections.map((sub) =>
            sub.id === subsectionId
              ? {
                  ...sub,
                  body: splitList(sub.body, claimId, beforeText, newClaim),
                }
              : sub,
          ),
        };
      }
      return { ...s, body: splitList(s.body, claimId, beforeText, newClaim) };
    }),
  };
}

/**
 * Remove a claim by id from the places where deleting a single claim is
 * structurally valid: section bodies, subsection bodies/tips, and the free-list
 * fields. Required single claims (intro/hook) and keyed entries (keyFacts/faq)
 * are left untouched.
 */
export function removeClaimById(c: ArticleContent, id: string): ArticleContent {
  return {
    ...c,
    sections: c.sections.map((s) => ({
      ...s,
      body: s.body.filter((cl) => cl.id !== id),
      ...(s.subsections
        ? {
            subsections: s.subsections.map((sub) => ({
              ...sub,
              body: sub.body.filter((cl) => cl.id !== id),
              ...(sub.tips
                ? { tips: sub.tips.filter((cl) => cl.id !== id) }
                : {}),
            })),
          }
        : {}),
    })),
    bestFor: c.bestFor.filter((cl) => cl.id !== id),
    notFor: c.notFor.filter((cl) => cl.id !== id),
    ethicsSafety: c.ethicsSafety.filter((cl) => cl.id !== id),
    topTips: c.topTips.filter((cl) => cl.id !== id),
  };
}

export function allClaims(c: ArticleContent): Claim[] {
  return [
    c.hookSubtitle,
    c.intro,
    ...c.sections.flatMap((s) => [
      ...s.body,
      ...(s.subsections ?? []).flatMap((sub) => [
        ...sub.body,
        ...(sub.tips ?? []),
      ]),
    ]),
    ...c.keyFacts,
    ...c.bestFor,
    ...c.notFor,
    ...c.ethicsSafety,
    ...c.topTips,
    ...c.faq.map((f) => f.a),
  ];
}

export function summarize(c: ArticleContent) {
  const claims = allClaims(c);
  return {
    grounded: claims.filter((x) => x.provenance === 'sourced').length,
    unverified: claims.filter((x) => x.provenance === 'ai_added' && !x.verified)
      .length,
    gaps: c.openQuestions.length,
  };
}

function wordCount(text: string): number {
  const t = text.trim();
  return t === '' ? 0 : t.split(/\s+/).length;
}

/** Words per minute used for the reading-time estimate (average adult prose). */
const WORDS_PER_MINUTE = 200;

/** Reading time in whole minutes (min 1 when there is any prose). */
export function readingMinutes(words: number): number {
  return words === 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/** Provenance breakdown over a flat claim list, counting only non-empty claims
 *  (empty hook/intro placeholders would otherwise skew the grounded ratio). */
export function provenanceStats(claims: Claim[]) {
  const written = claims.filter((c) => c.text.trim().length > 0);
  const sourced = written.filter((c) => c.provenance === 'sourced').length;
  const human = written.filter((c) => c.provenance === 'human').length;
  const aiAdded = written.filter((c) => c.provenance === 'ai_added').length;
  const unverified = written.filter(
    (c) => c.provenance === 'ai_added' && !c.verified,
  ).length;
  const total = written.length;
  const words = written.reduce((sum, c) => sum + wordCount(c.text), 0);
  return {
    sourced,
    human,
    aiAdded,
    unverified,
    total,
    words,
    groundedPct: total === 0 ? 0 : Math.round((sourced / total) * 100),
  };
}

/** Article-wide provenance stats plus the open-question count. */
export function contentStats(c: ArticleContent) {
  return { ...provenanceStats(allClaims(c)), gaps: c.openQuestions.length };
}

/** Per-section provenance stats — counts the section's lead-in body plus every
 *  subsection body/tips, so a nested section (empty section.body) is measured. */
export function sectionStats(s: ArticleContent['sections'][number]) {
  const claims: Claim[] = [
    ...s.body,
    ...(s.subsections ?? []).flatMap((sub) => [
      ...sub.body,
      ...(sub.tips ?? []),
    ]),
  ];
  return provenanceStats(claims);
}

/** Ordered ids of the AI-added, still-unverified claims — drives the
 *  "jump to next unverified" affordance. Order matches the reading order of
 *  allClaims so jumping walks the document top to bottom. */
export function unverifiedClaimIds(c: ArticleContent): string[] {
  return allClaims(c)
    .filter((x) => x.provenance === 'ai_added' && !x.verified && x.text.trim())
    .map((x) => x.id);
}

/** Count of sections/subsections whose last draft attempt failed. */
export function countDraftErrors(c: ArticleContent): number {
  let n = 0;
  for (const s of c.sections) {
    const subs = s.subsections ?? [];
    if (subs.length === 0) {
      if (s.draftError) n += 1;
    } else {
      n += subs.filter((sub) => sub.draftError).length;
    }
  }
  return n;
}
