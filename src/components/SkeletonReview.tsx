'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import type {
  ArticleContent,
  ArticleStatus,
  Segment,
  Media,
  Subsection,
} from '@/types';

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
  /** Fired once /draft has been POSTed so the parent can switch to the progress view. */
  onDraftStarted: () => void;
  /** Expose the draft trigger to the parent so the action can live in the header. */
  registerDraft: (fn: (() => void) | null) => void;
  /** Report draft phase/state so the header button can reflect it. */
  onStateChange: (state: PlanState) => void;
}

type Section = ArticleContent['sections'][number];

export type DraftPhase = 'idle' | 'saving' | 'drafting' | 'error';

interface PlanState {
  phase: DraftPhase;
  hasExistingDraft: boolean;
  error: string | null;
}

/** True if a section already has prose — considers both flat (section.body) and
 *  nested (any subsection.body) articles so the re-draft guard never fires
 *  erroneously on nested articles whose section.body is always empty. */
function sectionHasDraft(s: Section): boolean {
  if (s.body.length > 0) return true;
  return (s.subsections ?? []).some((sub) => sub.body.length > 0);
}

/** Collect all segment IDs that are linked anywhere in a section — both at the
 *  section level (flat) and inside every subsection (nested). */
function allLinkedIdsForSection(s: Section): string[] {
  return [
    ...s.sourceSegmentIds,
    ...(s.subsections ?? []).flatMap((sub) => sub.sourceSegmentIds),
  ];
}

export function SkeletonReview({
  article,
  onDraftStarted,
  registerDraft,
  onStateChange,
}: Props) {
  const { content: initialContent } = article;

  const [sections, setSections] = useState<Section[]>(initialContent.sections);
  const [phase, setPhase] = useState<DraftPhase>('idle');
  const [error, setError] = useState<string | null>(null);

  // Segments not assigned to any section — aggregates IDs from both
  // section.sourceSegmentIds AND every subsection.sourceSegmentIds so the
  // warning is accurate for nested articles (where section-level IDs are []).
  const unassignedSegments = useMemo(() => {
    const assigned = new Set(sections.flatMap(allLinkedIdsForSection));
    return article.sourceSegments.filter((seg) => !assigned.has(seg.id));
  }, [sections, article.sourceSegments]);

  const updateSection = (id: string, patch: Partial<Section>) => {
    setSections((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    );
  };

  const moveSection = (index: number, dir: -1 | 1) => {
    const next = [...sections];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setSections(next);
  };

  const removeSection = (id: string) => {
    setSections((prev) => prev.filter((s) => s.id !== id));
  };

  const addSection = () => {
    setSections((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        heading: 'New section',
        intent: '',
        sourceSegmentIds: [],
        body: [],
        imageId: null,
      },
    ]);
  };

  const toggleSegment = (sectionId: string, segmentId: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        const has = s.sourceSegmentIds.includes(segmentId);
        return {
          ...s,
          sourceSegmentIds: has
            ? s.sourceSegmentIds.filter((x) => x !== segmentId)
            : [...s.sourceSegmentIds, segmentId],
        };
      }),
    );
  };

  const updateSubsection = (
    sectionId: string,
    subId: string,
    patch: Partial<Subsection>,
  ) => {
    setSections((prev) =>
      prev.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subsections: (s.subsections ?? []).map((sub) =>
                sub.id === subId ? { ...sub, ...patch } : sub,
              ),
            }
          : s,
      ),
    );
  };

  const toggleSubsectionSegment = (
    sectionId: string,
    subId: string,
    segmentId: string,
  ) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        return {
          ...s,
          subsections: (s.subsections ?? []).map((sub) => {
            if (sub.id !== subId) return sub;
            const has = sub.sourceSegmentIds.includes(segmentId);
            return {
              ...sub,
              sourceSegmentIds: has
                ? sub.sourceSegmentIds.filter((x) => x !== segmentId)
                : [...sub.sourceSegmentIds, segmentId],
            };
          }),
        };
      }),
    );
  };

  const addSubsection = (sectionId: string) => {
    setSections((prev) =>
      prev.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subsections: [
                ...(s.subsections ?? []),
                {
                  id: crypto.randomUUID(),
                  heading: 'New subsection',
                  intent: '',
                  body: [],
                  sourceSegmentIds: [],
                  imageId: null,
                },
              ],
            }
          : s,
      ),
    );
  };

  const removeSubsection = (sectionId: string, subId: string) => {
    setSections((prev) =>
      prev.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              subsections: (s.subsections ?? []).filter(
                (sub) => sub.id !== subId,
              ),
            }
          : s,
      ),
    );
  };

  const handleDraftAll = useCallback(async () => {
    setPhase('saving');
    setError(null);
    try {
      // Persist edits to the skeleton before drafting
      const editedContent: ArticleContent = { ...initialContent, sections };
      const saveRes = await fetch(`/api/articles/${article.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editedContent }),
      });
      if (!saveRes.ok) {
        const j = (await saveRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(j.error ?? 'Failed to save edits');
      }

      setPhase('drafting');
      // Only draft sections without any prose — sectionHasDraft checks both
      // flat (section.body) and nested (subsection.body) so returning to the
      // plan after an initial draft never overwrites already-written subsections.
      const emptyIds = sections
        .filter((s) => !sectionHasDraft(s))
        .map((s) => s.id);
      const draftRes = await fetch(`/api/articles/${article.id}/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionIds: emptyIds }),
      });
      if (!draftRes.ok) {
        const j = (await draftRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(j.error ?? 'Drafting failed');
      }
      // The workflow now owns drafting; the workspace switches to the progress
      // view and polls the job for completion.
      onDraftStarted();
    } catch (e) {
      setError((e as Error).message);
      setPhase('error');
    }
  }, [article.id, initialContent, sections, onDraftStarted]);

  // Returning to the plan after drafting — at least one section already has prose.
  // Uses sectionHasDraft so nested articles (where section.body is always []) are
  // correctly detected as drafted when their subsections carry prose.
  const hasExistingDraft = sections.some(sectionHasDraft);

  // Surface the draft trigger + state to the parent so the action button can
  // live in the global header (where "Reviewing plan" used to be).
  useEffect(() => {
    registerDraft(handleDraftAll);
    return () => registerDraft(null);
  }, [registerDraft, handleDraftAll]);

  useEffect(() => {
    onStateChange({ phase, hasExistingDraft, error });
  }, [phase, hasExistingDraft, error, onStateChange]);

  if (!initialContent.isTravelExperience) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <p className="mb-2 text-lg font-medium text-zinc-800">
          These notes don&apos;t look like a travel experience.
        </p>
        <p className="mb-6 text-sm leading-relaxed text-zinc-600">
          Nothing has been fabricated — we only plan articles from travel notes.
        </p>
        <Link
          href="/new"
          className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700"
        >
          <Icon name="arrow-left" size={16} /> Start over
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      {/* Header */}
      <div className="mb-6">
        <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
          {article.articleType}
        </p>
        <h1 className="text-2xl font-semibold text-zinc-900">
          {article.title}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-zinc-600">
          This is the outline we&apos;ll write from. Each section lists the
          notes it draws from — adjust the sections, link or unlink notes, then
          draft.
        </p>
      </div>

      <div className="space-y-8">
        <section>
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
            Planned sections
          </h2>
          <ol className="space-y-3">
            {sections.map((s, i) => (
              <SectionEditor
                key={s.id}
                section={s}
                index={i}
                total={sections.length}
                allSegments={article.sourceSegments}
                onUpdate={(patch) => updateSection(s.id, patch)}
                onMove={(dir) => moveSection(i, dir)}
                onRemove={() => removeSection(s.id)}
                onToggleSegment={(segId) => toggleSegment(s.id, segId)}
                articleId={article.id}
                onUpdateSubsection={(subId, patch) =>
                  updateSubsection(s.id, subId, patch)
                }
                onToggleSubsectionSegment={(subId, segId) =>
                  toggleSubsectionSegment(s.id, subId, segId)
                }
                onAddSubsection={() => addSubsection(s.id)}
                onRemoveSubsection={(subId) => removeSubsection(s.id, subId)}
              />
            ))}
          </ol>

          <button
            type="button"
            onClick={addSection}
            className="mt-3 w-full rounded-lg border border-dashed border-zinc-300 py-2.5 text-sm font-medium text-zinc-600 transition hover:border-zinc-400 hover:bg-zinc-50 hover:text-zinc-800"
          >
            + Add section
          </button>
        </section>

        {/* Unassigned segments hint */}
        {unassignedSegments.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="mb-1 text-sm font-semibold text-amber-900">
              {unassignedSegments.length} note
              {unassignedSegments.length !== 1 ? 's' : ''} not used in any
              section yet
            </p>
            <p className="mb-2 text-[13px] leading-relaxed text-amber-800">
              Link them to a section above (via &ldquo;Add notes&rdquo;) so
              their details make it into the article.
            </p>
            <ul className="space-y-1">
              {unassignedSegments.map((seg) => (
                <li
                  key={seg.id}
                  className="text-[13px] leading-relaxed text-amber-800"
                >
                  <span className="font-medium">{seg.fileName}</span> —{' '}
                  {seg.text.slice(0, 80)}
                  {seg.text.length > 80 ? '…' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* What else we extracted */}
        <section>
          <h2 className="mb-1 text-sm font-semibold tracking-wide text-zinc-500 uppercase">
            Also pulled from your notes
          </h2>
          <p className="mb-3 text-[13px] leading-relaxed text-zinc-600">
            These travel with the article and help readers find it. You can
            refine them after drafting.
          </p>
          <div className="grid grid-cols-3 gap-3">
            <ExtractCard
              n={initialContent.keyFacts.length}
              label="Key facts"
              hint="Prices, hours, logistics"
            />
            <ExtractCard
              n={initialContent.bestFor.length}
              label="Best for"
              hint="Who this trip suits"
            />
            <ExtractCard
              n={initialContent.openQuestions.length}
              label="Open questions"
              hint="Gaps we'll flag"
            />
          </div>
        </section>
      </div>
    </div>
  );
}

// --- Sub-components ---

// useLayoutEffect on the server warns; fall back to useEffect during SSR.
const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Textarea that grows to fit its content instead of clipping/scrolling a fixed
 * number of rows — so a long section/subsection intent is fully visible.
 * `rows` still sets the minimum height.
 */
function AutoGrowTextarea({
  className,
  ...props
}: React.ComponentProps<'textarea'>) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // box-sizing is border-box, so scrollHeight (content + padding) omits the
    // border — add it back or the last line stays slightly clipped.
    const borderY = el.offsetHeight - el.clientHeight;
    el.style.height = `${el.scrollHeight + borderY}px`;
  }, []);

  // Re-fit whenever the value changes or the viewport width reflows the text.
  useIsomorphicLayoutEffect(resize, [resize, props.value]);
  useEffect(() => {
    window.addEventListener('resize', resize);
    // Web fonts load after first paint and reflow the text — re-fit when ready.
    document.fonts?.ready?.then(resize);
    return () => window.removeEventListener('resize', resize);
  }, [resize]);

  // overflow-hidden: the box is sized to fit its content, so any leftover
  // scrollbar is only sub-pixel rounding — never render one.
  return (
    <textarea
      ref={ref}
      className={`overflow-hidden ${className ?? ''}`}
      {...props}
    />
  );
}

function ExtractCard({
  n,
  label,
  hint,
}: {
  n: number;
  label: string;
  hint: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <p className="text-2xl font-semibold text-zinc-900">{n}</p>
      <p className="mt-0.5 text-sm font-semibold text-zinc-700">{label}</p>
      <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>
    </div>
  );
}

interface SectionEditorProps {
  section: Section;
  index: number;
  total: number;
  allSegments: Segment[];
  onUpdate: (patch: Partial<Section>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onToggleSegment: (segmentId: string) => void;
  articleId: string;
  onUpdateSubsection: (subId: string, patch: Partial<Subsection>) => void;
  onToggleSubsectionSegment: (subId: string, segmentId: string) => void;
  onAddSubsection: () => void;
  onRemoveSubsection: (subId: string) => void;
}

function SectionEditor({
  section,
  index,
  total,
  allSegments,
  onUpdate,
  onMove,
  onRemove,
  onToggleSegment,
  articleId,
  onUpdateSubsection,
  onToggleSubsectionSegment,
  onAddSubsection,
  onRemoveSubsection,
}: SectionEditorProps) {
  // Determine whether this is a nested article section (has subsections with
  // their own sourceSegmentIds) or a flat section (links live at section level).
  const isNested =
    section.subsections !== undefined && section.subsections.length > 0;

  return (
    <li className="rounded-xl border border-zinc-200 bg-white shadow-sm">
      {/* Top bar */}
      <div className="flex items-center gap-2 border-b border-zinc-100 px-3 py-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-600">
          {index + 1}
        </span>

        <div className="flex gap-0.5">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-30"
            title="Move up"
            aria-label="Move section up"
          >
            <Icon name="chevron-up" size={16} />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-30"
            title="Move down"
            aria-label="Move section down"
          >
            <Icon name="chevron-down" size={16} />
          </button>
        </div>

        <div className="flex-1" />

        <button
          type="button"
          onClick={onRemove}
          className="rounded px-1.5 py-0.5 text-[13px] font-medium text-zinc-500 transition hover:bg-red-50 hover:text-red-600"
          title="Remove section"
        >
          Remove
        </button>
      </div>

      <div className="space-y-3 p-4">
        <input
          type="text"
          value={section.heading}
          onChange={(e) => onUpdate({ heading: e.target.value })}
          placeholder="Section heading"
          className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-lg font-semibold text-zinc-900 transition outline-none placeholder:text-zinc-400 hover:border-zinc-200 focus:border-zinc-300"
        />

        <AutoGrowTextarea
          value={section.intent}
          onChange={(e) => onUpdate({ intent: e.target.value })}
          placeholder="What this section covers — e.g. how to get there, what it costs"
          rows={2}
          className="w-full resize-none rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm leading-relaxed text-zinc-600 transition outline-none placeholder:text-zinc-400 hover:border-zinc-200 focus:border-zinc-300"
        />

        {/* Linked notes — nested sections show editable subsections; flat sections
            link notes directly. A hairline (not a nested box) separates them. */}
        <div className="border-t border-zinc-200 pt-3">
          {isNested ? (
            <SubsectionEditor
              articleId={articleId}
              subsections={section.subsections ?? []}
              allSegments={allSegments}
              onUpdateSubsection={onUpdateSubsection}
              onToggleSubsectionSegment={onToggleSubsectionSegment}
              onAddSubsection={onAddSubsection}
              onRemoveSubsection={onRemoveSubsection}
            />
          ) : (
            <NoteManager
              articleId={articleId}
              heading={section.heading}
              intent={section.intent}
              sourceSegmentIds={section.sourceSegmentIds}
              allSegments={allSegments}
              onToggleSegment={onToggleSegment}
            />
          )}
        </div>
      </div>
    </li>
  );
}

function SubsectionEditor({
  articleId,
  subsections,
  allSegments,
  onUpdateSubsection,
  onToggleSubsectionSegment,
  onAddSubsection,
  onRemoveSubsection,
}: {
  articleId: string;
  subsections: Subsection[];
  allSegments: Segment[];
  onUpdateSubsection: (subId: string, patch: Partial<Subsection>) => void;
  onToggleSubsectionSegment: (subId: string, segmentId: string) => void;
  onAddSubsection: () => void;
  onRemoveSubsection: (subId: string) => void;
}) {
  return (
    <div className="space-y-4">
      <ul className="space-y-4">
        {subsections.map((sub) => (
          <SubsectionItem
            key={sub.id}
            articleId={articleId}
            sub={sub}
            allSegments={allSegments}
            onUpdate={(patch) => onUpdateSubsection(sub.id, patch)}
            onToggleSegment={(segId) =>
              onToggleSubsectionSegment(sub.id, segId)
            }
            onRemove={() => onRemoveSubsection(sub.id)}
          />
        ))}
      </ul>
      <button
        type="button"
        onClick={onAddSubsection}
        className="text-[13px] font-medium text-zinc-600 underline-offset-2 transition hover:text-zinc-900 hover:underline"
      >
        + Add subsection
      </button>
    </div>
  );
}

function SubsectionItem({
  articleId,
  sub,
  allSegments,
  onUpdate,
  onToggleSegment,
  onRemove,
}: {
  articleId: string;
  sub: Subsection;
  allSegments: Segment[];
  onUpdate: (patch: Partial<Subsection>) => void;
  onToggleSegment: (segmentId: string) => void;
  onRemove: () => void;
}) {
  return (
    <li className="border-l-2 border-zinc-200 pl-4">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={sub.heading}
          onChange={(e) => onUpdate({ heading: e.target.value })}
          placeholder="Subsection heading"
          className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[15px] font-semibold text-zinc-900 transition outline-none placeholder:text-zinc-400 hover:border-zinc-200 focus:border-zinc-300"
        />
        <span className="shrink-0 text-xs font-medium text-zinc-500">
          {sub.sourceSegmentIds.length} note
          {sub.sourceSegmentIds.length !== 1 ? 's' : ''}
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="shrink-0 rounded p-1 text-zinc-500 transition hover:bg-red-50 hover:text-red-600"
          title="Remove subsection"
          aria-label="Remove subsection"
        >
          <Icon name="x" size={14} />
        </button>
      </div>

      <AutoGrowTextarea
        value={sub.intent ?? ''}
        onChange={(e) => onUpdate({ intent: e.target.value })}
        placeholder="What this subsection covers"
        rows={1}
        className="w-full resize-none rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[13px] leading-relaxed text-zinc-600 transition outline-none placeholder:text-zinc-400 hover:border-zinc-200 focus:border-zinc-300"
      />

      <NoteManager
        articleId={articleId}
        heading={sub.heading}
        intent={sub.intent ?? ''}
        sourceSegmentIds={sub.sourceSegmentIds}
        allSegments={allSegments}
        onToggleSegment={onToggleSegment}
      />
    </li>
  );
}

/**
 * Shared note-linking UI for BOTH flat sections and subsections: a linked-notes
 * list with unlink, a keyword-filtered "Add notes" checklist, and an LLM
 * "Suggest related notes" button. Unifying the two means a user-added flat
 * section gets the same affordances as an AI-planned nested subsection.
 */
function NoteManager({
  articleId,
  heading,
  intent,
  sourceSegmentIds,
  allSegments,
  onToggleSegment,
}: {
  articleId: string;
  heading: string;
  intent: string;
  sourceSegmentIds: string[];
  allSegments: Segment[];
  onToggleSegment: (segmentId: string) => void;
}) {
  const [addingNotes, setAddingNotes] = useState(false);
  const [filter, setFilter] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const [suggested, setSuggested] = useState<
    { id: string; relevance: 'strong' | 'maybe' }[] | null
  >(null);
  // Linked notes are clamped to 2 lines; clicking one expands its full text.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const linkedSegs = allSegments.filter((s) => sourceSegmentIds.includes(s.id));
  const q = filter.trim().toLowerCase();
  const candidates = q
    ? allSegments.filter(
        (s) =>
          s.id.toLowerCase().includes(q) || s.text.toLowerCase().includes(q),
      )
    : allSegments;

  const segById = new Map(allSegments.map((s) => [s.id, s]));
  const suggestionRows = (suggested ?? [])
    .filter((sug) => !sourceSegmentIds.includes(sug.id))
    .map((sug) => ({ seg: segById.get(sug.id), relevance: sug.relevance }))
    .filter((r): r is { seg: Segment; relevance: 'strong' | 'maybe' } =>
      Boolean(r.seg),
    );

  const runSuggest = async () => {
    setSuggesting(true);
    try {
      const res = await fetch(`/api/articles/${articleId}/suggest-segments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ heading, intent }),
      });
      const j = res.ok
        ? ((await res.json()) as {
            suggestions: { id: string; relevance: 'strong' | 'maybe' }[];
          })
        : { suggestions: [] };
      setSuggested(j.suggestions);
    } catch {
      setSuggested([]);
    } finally {
      setSuggesting(false);
    }
  };

  return (
    <div className="mt-2">
      {linkedSegs.length > 0 ? (
        <ul className="divide-y divide-zinc-100">
          {linkedSegs.map((s) => (
            <li key={s.id} className="flex items-start gap-2 py-2">
              <button
                type="button"
                onClick={() => setExpanded((p) => ({ ...p, [s.id]: !p[s.id] }))}
                aria-expanded={!!expanded[s.id]}
                title={expanded[s.id] ? 'Collapse' : 'Show full note'}
                className="min-w-0 flex-1 cursor-pointer text-left"
              >
                <span
                  className={`block text-sm leading-relaxed text-zinc-800 ${
                    expanded[s.id] ? '' : 'line-clamp-2'
                  }`}
                >
                  {s.text}
                </span>
                <span className="mt-1 block text-xs text-zinc-500">
                  {s.fileName}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onToggleSegment(s.id)}
                className="shrink-0 rounded p-1 text-zinc-500 transition hover:text-red-600"
                title="Unlink note"
                aria-label="Unlink note"
              >
                <Icon name="x" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] font-medium text-amber-700">
          No notes linked yet.
        </p>
      )}

      <button
        type="button"
        onClick={() => {
          setAddingNotes((o) => !o);
          setFilter('');
        }}
        className="mt-2 text-[13px] font-medium text-zinc-600 underline-offset-2 transition hover:text-zinc-900 hover:underline"
      >
        {addingNotes ? 'Done' : 'Add notes'}
      </button>

      <button
        type="button"
        onClick={runSuggest}
        disabled={suggesting || !heading.trim()}
        className="ml-4 text-[13px] font-medium text-zinc-600 underline-offset-2 transition hover:text-zinc-900 hover:underline disabled:opacity-40"
      >
        {suggesting ? 'Finding…' : 'Suggest related notes'}
      </button>

      {suggested !== null && (
        <div className="mt-2">
          {suggestionRows.length === 0 ? (
            <p className="text-xs text-zinc-500">No new suggestions.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {suggestionRows.map(({ seg, relevance }) => (
                <li key={seg.id}>
                  <label className="flex cursor-pointer items-start gap-2 py-1.5 text-sm text-zinc-800">
                    {/* Always-unchecked: ticking links the note, which removes it
                        from suggestionRows so the row vanishes as confirmation.
                        Do NOT bind `checked` to membership — that breaks the UX. */}
                    <input
                      type="checkbox"
                      checked={false}
                      onChange={() => onToggleSegment(seg.id)}
                      className="mt-1 shrink-0 accent-zinc-700"
                    />
                    <span className="min-w-0 flex-1 leading-relaxed">
                      {seg.text.slice(0, 120)}
                      {seg.text.length > 120 ? '…' : ''}
                      <span className="mt-1 block text-xs text-zinc-500">
                        {seg.fileName}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-xs font-medium ${relevance === 'strong' ? 'text-emerald-600' : 'text-zinc-500'}`}
                    >
                      {relevance}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {addingNotes && (
        <div className="mt-2">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter notes by keyword…"
            className="mb-1.5 w-full rounded border border-zinc-200 px-2 py-1.5 text-[13px] text-zinc-700 outline-none placeholder:text-zinc-400 focus:border-zinc-400"
          />
          <ul className="max-h-44 space-y-1 overflow-y-auto rounded border border-zinc-200 bg-white p-2">
            {candidates.map((seg) => (
              <li key={seg.id}>
                <label className="flex cursor-pointer items-start gap-2 py-0.5 text-sm text-zinc-800">
                  <input
                    type="checkbox"
                    checked={sourceSegmentIds.includes(seg.id)}
                    onChange={() => onToggleSegment(seg.id)}
                    className="mt-1 shrink-0 accent-zinc-700"
                  />
                  <span className="leading-relaxed">
                    {seg.text.slice(0, 120)}
                    {seg.text.length > 120 ? '…' : ''}
                    <span className="mt-1 block text-xs text-zinc-500">
                      {seg.fileName}
                    </span>
                  </span>
                </label>
              </li>
            ))}
            {candidates.length === 0 && (
              <li className="px-1 py-1 text-xs text-zinc-500">
                No notes match the filter.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
