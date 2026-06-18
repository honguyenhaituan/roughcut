'use client';

import { useCallback, useState } from 'react';
import type {
  Claim,
  ArticleContent,
  ArticleStatus,
  Segment,
  Media,
} from '@/types';
import {
  splitClaimInSection,
  removeClaimById,
  countDraftErrors,
  sectionStats,
  contentStats,
  readingMinutes,
} from '@/lib/article-content';
import { ClaimText } from './ClaimText';
import { SourceContent } from './SourceContent';
import { OpenQuestionsPanel } from './OpenQuestionsPanel';
import { AssumptionsPanel } from './AssumptionsPanel';
import { ImageSlot } from './ImageSlot';
import { MediaTray } from './MediaTray';
import { SummaryBar } from './SummaryBar';
import { Icon } from './Icon';

interface ArticleRow {
  id: string;
  title: string;
  articleType: string;
  status: ArticleStatus;
  content: ArticleContent;
  sourceSegments: Segment[];
  media: Media[];
}

interface Props {
  article: ArticleRow;
  title: string;
  content: ArticleContent;
  media: Media[];
  selectedClaim: Claim | null;
  onTitleChange: (t: string) => void;
  onClaimChange: (c: Claim) => void;
  onSelect: (c: Claim | null) => void;
  patchContent: (next: ArticleContent) => void;
  onMediaUploaded: (m: Media) => void;
  onServerWriteStart?: () => void;
  onServerWriteEnd?: () => void;
  /** Re-run drafting for sections that failed or are still empty. */
  onRetryFailed?: () => void;
  /** Jump to the next AI-added, still-unverified claim (mobile summary bar). */
  onJumpUnverified?: () => void;
}

interface SectionDraftState {
  loading: boolean;
  error: boolean;
}

/** Subtle "+ Add sentence" / "+ Add" affordance. */
function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded px-1.5 py-0.5 text-xs text-zinc-400 transition hover:text-zinc-700"
    >
      + {label}
    </button>
  );
}

/** One-click revert of a section's last regenerate. */
function UndoButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded px-1.5 py-1 text-xs text-zinc-500 underline-offset-2 transition hover:text-zinc-800 hover:underline"
    >
      Undo rewrite
    </button>
  );
}

export function ArticleEditor({
  article,
  title,
  content,
  media,
  selectedClaim,
  onTitleChange,
  onClaimChange,
  onSelect,
  patchContent,
  onMediaUploaded,
  onServerWriteStart,
  onServerWriteEnd,
  onRetryFailed,
  onJumpUnverified,
}: Props) {
  const [sectionStates, setSectionStates] = useState<
    Record<string, SectionDraftState>
  >({});
  const draftErrorCount = countDraftErrors(content);
  // Id of a freshly-split or freshly-added claim that should grab focus next render.
  const [focusClaimId, setFocusClaimId] = useState<string | null>(null);
  const clearFocus = useCallback(() => setFocusClaimId(null), []);
  // Id of a freshly-added key-fact label / FAQ question input to focus next render.
  const [focusFieldId, setFocusFieldId] = useState<string | null>(null);
  // Pre-regenerate section snapshots, keyed by draft key, so a rewrite that
  // overwrote human-edited prose can be undone in one click.
  const [undoSnapshots, setUndoSnapshots] = useState<
    Record<string, ArticleContent['sections'][number]>
  >({});

  const stats = contentStats(content);

  const newHumanClaim = (): Claim => ({
    id: crypto.randomUUID(),
    text: '',
    sourceSegmentIds: [],
    provenance: 'human',
    verified: false,
  });

  const draftKey = (sectionId: string, subsectionId?: string) =>
    subsectionId ? `${sectionId}::${subsectionId}` : sectionId;

  const claim = (c: Claim, onDelete?: () => void) => (
    <ClaimText
      claim={c}
      isSelected={selectedClaim?.id === c.id}
      onSelect={onSelect}
      onChange={onClaimChange}
      onDelete={onDelete}
    />
  );

  const deleteClaim = (c: Claim) => () =>
    patchContent(removeClaimById(content, c.id));

  const splitBody = (
    sectionId: string,
    claimId: string,
    before: string,
    after: string,
    subsectionId?: string,
  ) => {
    const newClaim: Claim = {
      id: crypto.randomUUID(),
      text: after,
      sourceSegmentIds: [],
      provenance: 'human',
      verified: false,
    };
    patchContent(
      splitClaimInSection(
        content,
        sectionId,
        claimId,
        before,
        newClaim,
        subsectionId,
      ),
    );
    setFocusClaimId(newClaim.id);
  };

  const bodyClaim = (sectionId: string, c: Claim, subsectionId?: string) => (
    <ClaimText
      claim={c}
      isSelected={selectedClaim?.id === c.id}
      onSelect={onSelect}
      onChange={onClaimChange}
      onSplit={(before, after) =>
        splitBody(sectionId, c.id, before, after, subsectionId)
      }
      onDelete={deleteClaim(c)}
      autoFocus={focusClaimId === c.id}
      onFocused={clearFocus}
    />
  );

  // --- Add content (everything starts as an empty, human-provenance claim) ---
  const addBodyClaim = (sectionId: string, subsectionId?: string) => {
    const c = newHumanClaim();
    patchContent({
      ...content,
      sections: content.sections.map((s) => {
        if (s.id !== sectionId) return s;
        if (subsectionId) {
          return {
            ...s,
            subsections: (s.subsections ?? []).map((sub) =>
              sub.id === subsectionId
                ? { ...sub, body: [...sub.body, c] }
                : sub,
            ),
          };
        }
        return { ...s, body: [...s.body, c] };
      }),
    });
    setFocusClaimId(c.id);
  };

  const addListItem = (field: 'bestFor' | 'notFor' | 'topTips') => {
    const c = newHumanClaim();
    patchContent({ ...content, [field]: [...content[field], c] });
    setFocusClaimId(c.id);
  };

  const addEthicsItem = () => {
    const c = { ...newHumanClaim(), needsExternalSource: false };
    patchContent({ ...content, ethicsSafety: [...content.ethicsSafety, c] });
    setFocusClaimId(c.id);
  };

  const addSection = () => {
    const c = newHumanClaim();
    patchContent({
      ...content,
      sections: [
        ...content.sections,
        {
          id: crypto.randomUUID(),
          heading: '',
          intent: '',
          sourceSegmentIds: [],
          body: [c],
          imageId: null,
        },
      ],
    });
    setFocusClaimId(c.id);
  };

  const addKeyFact = () => {
    const c = { ...newHumanClaim(), label: '', value: '' };
    patchContent({ ...content, keyFacts: [...content.keyFacts, c] });
    setFocusFieldId(c.id);
  };

  const updateKeyFactLabel = (id: string, label: string) => {
    patchContent({
      ...content,
      keyFacts: content.keyFacts.map((kf) =>
        kf.id === id ? { ...kf, label } : kf,
      ),
    });
  };

  const addFaq = () => {
    const id = crypto.randomUUID();
    patchContent({
      ...content,
      faq: [...content.faq, { id, q: '', a: newHumanClaim() }],
    });
    setFocusFieldId(id);
  };

  const updateFaqQuestion = (id: string, q: string) => {
    patchContent({
      ...content,
      faq: content.faq.map((f) => (f.id === id ? { ...f, q } : f)),
    });
  };

  const undoRegenerate = (sectionId: string, key: string) => {
    const prior = undoSnapshots[key];
    if (!prior) return;
    patchContent({
      ...content,
      sections: content.sections.map((s) => (s.id === sectionId ? prior : s)),
    });
    setUndoSnapshots((prev) => {
      const next = { ...prev };
      // Other snapshots for this section are now stale — drop them all.
      for (const k of Object.keys(next)) {
        if (k === sectionId || k.startsWith(`${sectionId}::`)) delete next[k];
      }
      return next;
    });
  };

  const regenerateSection = async (
    sectionId: string,
    subsectionId?: string,
  ) => {
    const key = draftKey(sectionId, subsectionId);
    setSectionStates((prev) => ({
      ...prev,
      [key]: { loading: true, error: false },
    }));
    // Suspend autosave so a stale PATCH can't clobber the regenerated body.
    onServerWriteStart?.();
    try {
      const res = await fetch(`/api/articles/${article.id}/regenerate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionId, subsectionId }),
      });
      if (!res.ok) throw new Error('Draft failed');
      const updated = (await res.json()) as ArticleRow;
      const updatedSection = (updated.content as ArticleContent).sections.find(
        (s) => s.id === sectionId,
      );
      if (updatedSection) {
        const prior = content.sections.find((s) => s.id === sectionId);
        patchContent({
          ...content,
          sections: content.sections.map((s) =>
            s.id === sectionId ? updatedSection : s,
          ),
        });
        if (prior) setUndoSnapshots((prev) => ({ ...prev, [key]: prior }));
      }
      setSectionStates((prev) => ({
        ...prev,
        [key]: { loading: false, error: false },
      }));
    } catch {
      setSectionStates((prev) => ({
        ...prev,
        [key]: { loading: false, error: true },
      }));
    } finally {
      onServerWriteEnd?.();
    }
  };

  const updateSectionHeading = (sectionId: string, heading: string) => {
    patchContent({
      ...content,
      sections: content.sections.map((s) =>
        s.id === sectionId ? { ...s, heading } : s,
      ),
    });
  };

  const updateSubsectionHeading = (
    sectionId: string,
    subsectionId: string,
    heading: string,
  ) => {
    patchContent({
      ...content,
      sections: content.sections.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subsections: (s.subsections ?? []).map((ss) =>
                ss.id === subsectionId ? { ...ss, heading } : ss,
              ),
            }
          : s,
      ),
    });
  };

  const updateSubsectionImage = (
    sectionId: string,
    subsectionId: string,
    imageId: string | null,
  ) => {
    patchContent({
      ...content,
      sections: content.sections.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subsections: (s.subsections ?? []).map((ss) =>
                ss.id === subsectionId ? { ...ss, imageId } : ss,
              ),
            }
          : s,
      ),
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 lg:flex-row lg:items-start">
      {/* Main column */}
      <main className="mx-auto w-full max-w-3xl flex-1 py-10">
        {/* Partial-draft failure banner — a draft that completes with some
            sections failed still flips the article to "ready", so flag it here. */}
        {draftErrorCount > 0 && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
            <p className="text-sm text-red-700">
              {draftErrorCount} section{draftErrorCount !== 1 ? 's' : ''}{' '}
              couldn&apos;t be drafted.
            </p>
            {onRetryFailed && (
              <button
                type="button"
                onClick={onRetryFailed}
                className="shrink-0 rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700"
              >
                Retry failed sections
              </button>
            )}
          </div>
        )}

        {/* Provenance health — visible on mobile, where the header SummaryBar is hidden. */}
        <div className="mb-6 lg:hidden">
          <SummaryBar content={content} onJumpUnverified={onJumpUnverified} />
        </div>

        {/* Title */}
        <input
          type="text"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          className="mb-1 w-full border-0 bg-transparent text-2xl font-semibold text-zinc-900 outline-none placeholder:text-zinc-300 focus:ring-0"
          placeholder="Article title"
        />
        <p className="mb-4 text-xs text-zinc-500">
          {stats.words.toLocaleString()} word{stats.words !== 1 ? 's' : ''} ·{' '}
          {readingMinutes(stats.words)} min read
        </p>

        {/* Hero image */}
        <ImageSlot
          label="Hero image"
          imageId={content.heroImageId}
          media={media}
          articleId={article.id}
          onChange={(id) => patchContent({ ...content, heroImageId: id })}
          onUploaded={onMediaUploaded}
        />

        {/* Hook */}
        <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
          Hook
        </p>
        <div className="mb-6 text-base leading-relaxed">
          {claim(content.hookSubtitle)}
        </div>

        {/* Intro */}
        <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
          Intro
        </p>
        <div className="mb-8 text-base leading-relaxed">
          {claim(content.intro)}
        </div>

        {/* Sections */}
        {content.sections.map((section) => {
          const st = sectionStates[section.id];
          const subsections = section.subsections ?? [];
          const prov = sectionStats(section);
          return (
            <section key={section.id} className="mb-10">
              <div className="mb-2 flex items-center gap-2">
                <input
                  type="text"
                  value={section.heading}
                  onChange={(e) =>
                    updateSectionHeading(section.id, e.target.value)
                  }
                  className="flex-1 border-0 bg-transparent text-lg font-semibold text-zinc-800 outline-none focus:ring-0"
                />
                {prov.total > 0 && (
                  <span
                    className="flex shrink-0 items-center gap-1.5 text-xs text-zinc-500"
                    title={`${prov.groundedPct}% grounded · ${prov.sourced} sourced, ${prov.unverified} unverified · ${prov.words} words`}
                  >
                    <span className="text-zinc-400">{prov.words}w</span>
                    <span className="size-1.5 rounded-full bg-green-500" />
                    {prov.sourced}
                    {prov.unverified > 0 && (
                      <>
                        <span className="size-1.5 rounded-full bg-amber-500" />
                        {prov.unverified}
                      </>
                    )}
                  </span>
                )}
                {subsections.length === 0 &&
                  undoSnapshots[section.id] &&
                  !st?.loading && (
                    <UndoButton
                      onClick={() => undoRegenerate(section.id, section.id)}
                    />
                  )}
                {subsections.length === 0 && (
                  <button
                    type="button"
                    onClick={() => regenerateSection(section.id)}
                    disabled={st?.loading}
                    className="shrink-0 rounded border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-500 transition hover:bg-zinc-50 disabled:opacity-50"
                  >
                    {st?.loading ? 'Writing…' : 'Regenerate'}
                  </button>
                )}
              </div>
              {subsections.length === 0 &&
                section.draftError &&
                !st?.loading && (
                  <p className="mb-2 text-xs text-red-600">
                    Couldn&apos;t draft this section —{' '}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => regenerateSection(section.id)}
                    >
                      retry
                    </button>
                  </p>
                )}
              {subsections.length === 0 && st?.error && (
                <p className="mb-2 text-xs text-red-600">
                  Error regenerating —{' '}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => regenerateSection(section.id)}
                  >
                    retry
                  </button>
                </p>
              )}
              <ImageSlot
                label="Section image"
                imageId={section.imageId}
                media={media}
                articleId={article.id}
                onChange={(id) =>
                  patchContent({
                    ...content,
                    sections: content.sections.map((s) =>
                      s.id === section.id ? { ...s, imageId: id } : s,
                    ),
                  })
                }
                onUploaded={onMediaUploaded}
              />
              {/* Section lead-in (optional H2 intro paragraphs) */}
              <div className="mb-4 space-y-1 text-base leading-relaxed">
                {section.body.map((c) => (
                  <div key={c.id}>{bodyClaim(section.id, c)}</div>
                ))}
                {subsections.length === 0 &&
                  section.body.length === 0 &&
                  st?.loading && (
                    <p className="px-1.5 text-zinc-400 italic">Drafting…</p>
                  )}
                {subsections.length === 0 && !st?.loading && (
                  <AddButton
                    label="Add sentence"
                    onClick={() => addBodyClaim(section.id)}
                  />
                )}
              </div>

              {/* Subsections (H3) */}
              {subsections.map((sub) => {
                const sst = sectionStates[draftKey(section.id, sub.id)];
                return (
                  <div
                    key={sub.id}
                    className="mb-6 ml-1 border-l border-zinc-100 pl-4"
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <input
                        type="text"
                        value={sub.heading}
                        onChange={(e) =>
                          updateSubsectionHeading(
                            section.id,
                            sub.id,
                            e.target.value,
                          )
                        }
                        className="flex-1 border-0 bg-transparent text-base font-semibold text-zinc-700 outline-none focus:ring-0"
                      />
                      {undoSnapshots[draftKey(section.id, sub.id)] &&
                        !sst?.loading && (
                          <UndoButton
                            onClick={() =>
                              undoRegenerate(
                                section.id,
                                draftKey(section.id, sub.id),
                              )
                            }
                          />
                        )}
                      <button
                        type="button"
                        onClick={() => regenerateSection(section.id, sub.id)}
                        disabled={sst?.loading}
                        className="shrink-0 rounded border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-500 transition hover:bg-zinc-50 disabled:opacity-50"
                      >
                        {sst?.loading ? 'Writing…' : 'Regenerate'}
                      </button>
                    </div>
                    {sub.draftError && !sst?.loading && (
                      <p className="mb-2 text-xs text-red-600">
                        Couldn&apos;t draft this subsection —{' '}
                        <button
                          type="button"
                          className="underline"
                          onClick={() => regenerateSection(section.id, sub.id)}
                        >
                          retry
                        </button>
                      </p>
                    )}
                    {sst?.error && (
                      <p className="mb-2 text-xs text-red-600">
                        Error regenerating —{' '}
                        <button
                          type="button"
                          className="underline"
                          onClick={() => regenerateSection(section.id, sub.id)}
                        >
                          retry
                        </button>
                      </p>
                    )}
                    <ImageSlot
                      label="Subsection image"
                      imageId={sub.imageId ?? null}
                      media={media}
                      articleId={article.id}
                      onChange={(id) =>
                        updateSubsectionImage(section.id, sub.id, id)
                      }
                      onUploaded={onMediaUploaded}
                    />
                    <div className="mb-2 space-y-1 text-base leading-relaxed">
                      {sub.body.map((c) => (
                        <div key={c.id}>{bodyClaim(section.id, c, sub.id)}</div>
                      ))}
                      {sub.body.length === 0 && sst?.loading && (
                        <p className="px-1.5 text-zinc-400 italic">Drafting…</p>
                      )}
                      {!sst?.loading && (
                        <AddButton
                          label="Add sentence"
                          onClick={() => addBodyClaim(section.id, sub.id)}
                        />
                      )}
                    </div>
                    {sub.tips && sub.tips.length > 0 && (
                      <ul className="mb-2 space-y-1">
                        {sub.tips.map((c) => (
                          <li key={c.id} className="text-sm">
                            {bodyClaim(section.id, c, sub.id)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}

        {/* Key facts */}
        {content.keyFacts.length > 0 && (
          <section className="mb-8">
            <h2 className="mb-3 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
              Key facts
            </h2>
            <dl className="space-y-2">
              {content.keyFacts.map((kf) => (
                <div key={kf.id} className="flex gap-2 text-sm">
                  <dt className="mt-1 shrink-0">
                    <input
                      type="text"
                      value={kf.label}
                      autoFocus={focusFieldId === kf.id}
                      onChange={(e) =>
                        updateKeyFactLabel(kf.id, e.target.value)
                      }
                      placeholder="Label"
                      aria-label="Key fact label"
                      className="w-28 border-0 bg-transparent font-medium text-zinc-600 outline-none placeholder:text-zinc-300 focus:ring-0"
                    />
                  </dt>
                  <dd className="min-w-0 flex-1">{claim(kf)}</dd>
                </div>
              ))}
            </dl>
            <AddButton label="Add" onClick={addKeyFact} />
          </section>
        )}

        {/* Best for / Not for */}
        {(content.bestFor.length > 0 || content.notFor.length > 0) && (
          <section className="mb-8 grid grid-cols-2 gap-6">
            {content.bestFor.length > 0 && (
              <div>
                <h2 className="mb-2 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
                  Best for
                </h2>
                <ul className="space-y-1.5">
                  {content.bestFor.map((c) => (
                    <li key={c.id} className="text-sm">
                      {claim(c, deleteClaim(c))}
                    </li>
                  ))}
                </ul>
                <AddButton label="Add" onClick={() => addListItem('bestFor')} />
              </div>
            )}
            {content.notFor.length > 0 && (
              <div>
                <h2 className="mb-2 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
                  Not for
                </h2>
                <ul className="space-y-1.5">
                  {content.notFor.map((c) => (
                    <li key={c.id} className="text-sm">
                      {claim(c, deleteClaim(c))}
                    </li>
                  ))}
                </ul>
                <AddButton label="Add" onClick={() => addListItem('notFor')} />
              </div>
            )}
            <p className="col-span-2 text-xs text-zinc-400">
              Best for / Not for are kept for search &amp; matching, even if not
              printed in the article.
            </p>
          </section>
        )}

        {/* Ethics & safety */}
        {content.ethicsSafety.length > 0 && (
          <section className="mb-8">
            <h2 className="mb-3 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
              Ethics &amp; safety
            </h2>
            <ul className="space-y-2">
              {content.ethicsSafety.map((c) => (
                <li key={c.id} className="flex items-start gap-2 text-sm">
                  {claim(c, deleteClaim(c))}
                  {c.needsExternalSource && (
                    <span className="mt-1.5 shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700">
                      needs external source
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <AddButton label="Add" onClick={addEthicsItem} />
          </section>
        )}

        {/* Top tips */}
        {content.topTips.length > 0 && (
          <section className="mb-8">
            <h2 className="mb-3 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
              Top tips
            </h2>
            <ul className="space-y-2">
              {content.topTips.map((c) => (
                <li key={c.id} className="text-sm">
                  {claim(c, deleteClaim(c))}
                </li>
              ))}
            </ul>
            <AddButton label="Add" onClick={() => addListItem('topTips')} />
          </section>
        )}

        {/* FAQ */}
        {content.faq.length > 0 && (
          <section className="mb-8">
            <h2 className="mb-3 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
              FAQ
            </h2>
            <dl className="space-y-4">
              {content.faq.map((f) => (
                <div key={f.id}>
                  <dt className="mb-1">
                    <input
                      type="text"
                      value={f.q}
                      autoFocus={focusFieldId === f.id}
                      onChange={(e) => updateFaqQuestion(f.id, e.target.value)}
                      placeholder="Question"
                      aria-label="FAQ question"
                      className="w-full border-0 bg-transparent font-medium text-zinc-700 outline-none placeholder:text-zinc-300 focus:ring-0"
                    />
                  </dt>
                  <dd className="text-sm">{claim(f.a)}</dd>
                </div>
              ))}
            </dl>
            <AddButton label="Add" onClick={addFaq} />
          </section>
        )}

        {/* Add a section that the plan didn't include. */}
        {(() => {
          const missing: { label: string; onClick: () => void }[] = [];
          if (content.keyFacts.length === 0)
            missing.push({ label: 'Key facts', onClick: addKeyFact });
          if (content.bestFor.length === 0)
            missing.push({
              label: 'Best for',
              onClick: () => addListItem('bestFor'),
            });
          if (content.notFor.length === 0)
            missing.push({
              label: 'Not for',
              onClick: () => addListItem('notFor'),
            });
          if (content.ethicsSafety.length === 0)
            missing.push({ label: 'Ethics & safety', onClick: addEthicsItem });
          if (content.topTips.length === 0)
            missing.push({
              label: 'Top tips',
              onClick: () => addListItem('topTips'),
            });
          if (content.faq.length === 0)
            missing.push({ label: 'FAQ', onClick: addFaq });
          if (missing.length === 0) return null;
          return (
            <div className="mb-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4">
              <span className="text-xs text-zinc-500">Add a section:</span>
              {missing.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={m.onClick}
                  className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs text-zinc-600 transition hover:bg-zinc-50"
                >
                  + {m.label}
                </button>
              ))}
            </div>
          );
        })()}

        <button
          type="button"
          onClick={addSection}
          className="mt-2 w-full rounded-lg border border-dashed border-zinc-300 py-2.5 text-sm text-zinc-500 transition hover:border-zinc-400 hover:bg-zinc-50"
        >
          + Add section
        </button>
      </main>

      {/* Right rail */}
      <aside className="w-full shrink-0 space-y-4 py-10 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:w-80 lg:overflow-y-auto">
        {selectedClaim && (
          <div className="rounded-lg border border-zinc-200 bg-white p-3 shadow-sm lg:sticky lg:top-0 lg:z-10">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                Source
              </h3>
              <button
                type="button"
                onClick={() => onSelect(null)}
                aria-label="Close source"
                className="rounded p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600"
              >
                <Icon name="x" size={14} />
              </button>
            </div>
            <SourceContent
              claim={selectedClaim}
              segments={article.sourceSegments}
            />
          </div>
        )}
        <OpenQuestionsPanel questions={content.openQuestions} />
        <AssumptionsPanel />
        <div>
          <p className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
            Images
          </p>
          <MediaTray
            articleId={article.id}
            media={media}
            onUploaded={onMediaUploaded}
          />
        </div>
      </aside>
    </div>
  );
}
