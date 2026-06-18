'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import type {
  ArticleContent,
  ArticleStatus,
  Claim,
  Segment,
  Media,
} from '@/types';
import {
  replaceClaim,
  contentStats,
  unverifiedClaimIds,
  allClaims,
} from '@/lib/article-content';
import { ArticleEditor } from '@/components/ArticleEditor';
import { ArticleReader } from '@/components/ArticleReader';
import { SkeletonReview, type DraftPhase } from '@/components/SkeletonReview';
import { GenerationProgress } from '@/components/GenerationProgress';
import { useArticleJob, type JobView } from '@/hooks/useArticleJob';
import { AppHeader } from '@/components/AppHeader';
import { PublishControl } from '@/components/PublishControl';
import { SummaryBar } from '@/components/SummaryBar';
import ExportMarkdownButton from '@/components/ExportMarkdownButton';

interface ArticleRow {
  id: string;
  title: string;
  articleType: string;
  status: ArticleStatus;
  content: ArticleContent;
  sourceSegments: Segment[];
  media: Media[];
  published: boolean;
  publicId: string | null;
}

interface Props {
  article: ArticleRow;
  initialJob: JobView | null;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export default function ArticleWorkspace({
  article: initial,
  initialJob,
}: Props) {
  const [article, setArticle] = useState<ArticleRow>(initial);
  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState<ArticleContent>(initial.content);
  const [status, setStatus] = useState(initial.status);
  const [media, setMedia] = useState<Media[]>(initial.media);
  const [selectedClaim, setSelectedClaim] = useState<Claim | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');

  // Outline draft state — lifted from SkeletonReview so the draft action can
  // live in the app header (where the "Reviewing plan" badge used to be).
  const [planPhase, setPlanPhase] = useState<DraftPhase>('idle');
  const [planHasDraft, setPlanHasDraft] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const planDraftRef = useRef<(() => void) | null>(null);

  const registerPlanDraft = useCallback((fn: (() => void) | null) => {
    planDraftRef.current = fn;
  }, []);
  const onPlanStateChange = useCallback(
    (s: {
      phase: DraftPhase;
      hasExistingDraft: boolean;
      error: string | null;
    }) => {
      setPlanPhase(s.phase);
      setPlanHasDraft(s.hasExistingDraft);
      setPlanError(s.error);
    },
    [],
  );

  const addMediaToState = (m: Media) => setMedia((prev) => [...prev, m]);

  const isFirstRender = useRef(true);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // While a server-side write is running (drafting / regenerating a section),
  // autosave is suspended so an in-flight PATCH carrying stale section bodies
  // can't race the draft write and clobber it (no version guard on the row).
  const serverWriteInFlight = useRef(false);

  // Persist title + content; driven by the debounced autosave effect below.
  // On failure the edits stay in React state (nothing is discarded) and the
  // header surfaces a retry — a silent failure here is a data-loss path.
  const doSave = useCallback(async () => {
    if (serverWriteInFlight.current) return;
    setSaveState('saving');
    try {
      const res = await fetch(`/api/articles/${article.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content }),
      });
      if (!res.ok) throw new Error('save failed');
      setSaveState('saved');
      setTimeout(() => setSaveState((s) => (s === 'saved' ? 'idle' : s)), 2000);
    } catch {
      setSaveState('error');
    }
  }, [article.id, title, content]);

  const beginServerWrite = useCallback(() => {
    serverWriteInFlight.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
  }, []);
  const endServerWrite = useCallback(() => {
    serverWriteInFlight.current = false;
  }, []);

  const { job, refresh: refreshJob } = useArticleJob(initial.id, initialJob);
  const syncingRef = useRef(false);

  // Full re-sync from the server row when a working job completes — pulls the
  // freshly generated content/segments/status that the poll endpoint omits.
  const syncFromServer = useCallback((full: ArticleRow) => {
    setArticle((prev) => ({ ...prev, ...full }));
    setContent(full.content);
    setTitle(full.title);
    setStatus(full.status);
    setMedia(full.media);
  }, []);

  useEffect(() => {
    const working = status === 'planning' || status === 'drafting';
    if (!working || job?.status !== 'completed' || syncingRef.current) return;
    syncingRef.current = true;
    // Hold the server-write gate across the fetch so the debounced autosave
    // can't PATCH stale content over the freshly synced row mid-flight.
    beginServerWrite();
    (async () => {
      try {
        const res = await fetch(`/api/articles/${initial.id}`);
        if (res.ok) syncFromServer((await res.json()) as ArticleRow);
      } finally {
        endServerWrite();
        syncingRef.current = false;
      }
    })();
  }, [
    job,
    status,
    initial.id,
    syncFromServer,
    beginServerWrite,
    endServerWrite,
  ]);

  // Debounced autosave whenever title or content changes (skip first render)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(doSave, 800);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // doSave is excluded intentionally — we only want to trigger on data changes,
    // not on the stable callback reference updating. The callback always captures
    // the latest title/content via its own closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content]);

  const onClaimChange = useCallback(
    (c: Claim) => setContent((prev) => replaceClaim(prev, c)),
    [],
  );

  const patchContent = useCallback(
    (next: ArticleContent) => setContent(next),
    [],
  );

  // Start (or restart) the draft workflow. The route returns immediately; the
  // job poll drives the progress view and the completion sync above.
  const triggerDraft = useCallback(
    async (sectionIds?: string[]) => {
      setStatus('drafting');
      try {
        await fetch(`/api/articles/${initial.id}/draft`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sectionIds ? { sectionIds } : {}),
        });
      } finally {
        await refreshJob();
      }
    },
    [initial.id, refreshJob],
  );

  // Retry only the sections still missing prose or flagged with a draft error;
  // a fresh run (all empty) drafts everything.
  const retryDraft = useCallback(() => {
    const ids = content.sections
      .filter((s) => s.body.length === 0 || s.draftError)
      .map((s) => s.id);
    return triggerDraft(ids.length ? ids : undefined);
  }, [content.sections, triggerDraft]);

  const retryPlan = useCallback(async () => {
    setStatus('planning');
    try {
      await fetch(`/api/articles/${initial.id}/plan`, { method: 'POST' });
    } finally {
      await refreshJob();
    }
  }, [initial.id, refreshJob]);

  // SkeletonReview has already PATCH-saved edits and POSTed /draft; this only
  // flips the view to the progress UI and kicks off polling.
  const onDraftStarted = useCallback(() => {
    void triggerDraft(undefined);
  }, [triggerDraft]);

  // Return to the skeleton/plan view to add, remove, or relink sections.
  // Optimistic: switch the view immediately, then persist the status so a reload
  // still lands on the plan. Drafted bodies stay in `content` and are preserved.
  const editPlan = useCallback(async () => {
    setStatus('planned');
    try {
      await fetch(`/api/articles/${article.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'planned' }),
      });
    } catch {
      // View already switched; a failed persist only loses the "editing plan"
      // memory across a reload.
    }
  }, [article.id]);

  // Walk the AI-added, still-unverified claims top-to-bottom: switch to edit
  // mode, select the claim (opens its source in the rail) and scroll to it.
  const unverifiedCursor = useRef(0);
  const jumpToNextUnverified = useCallback(() => {
    const ids = unverifiedClaimIds(content);
    if (ids.length === 0) return;
    setMode('edit');
    const i = unverifiedCursor.current % ids.length;
    unverifiedCursor.current = i + 1;
    const id = ids[i];
    const target = allClaims(content).find((c) => c.id === id) ?? null;
    setSelectedClaim(target);
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-claim-id="${id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [content]);

  const headerRight =
    status === 'planned' ? (
      <>
        {planPhase === 'error' && planError && (
          <span className="hidden max-w-48 truncate text-xs text-red-600 sm:inline">
            {planError}
          </span>
        )}
        <button
          type="button"
          onClick={() => planDraftRef.current?.()}
          disabled={planPhase === 'saving' || planPhase === 'drafting'}
          className="rounded-md bg-zinc-900 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-zinc-700 disabled:opacity-60"
        >
          {planPhase === 'saving'
            ? 'Saving edits…'
            : planPhase === 'drafting'
              ? 'Writing…'
              : planHasDraft
                ? 'Save & update draft'
                : 'Draft all sections'}
        </button>
      </>
    ) : status === 'ready' ? (
      <>
        {saveState === 'error' ? (
          <button
            type="button"
            onClick={doSave}
            className="flex items-center gap-1 rounded text-xs font-medium text-red-600 transition hover:bg-red-50"
          >
            Couldn&apos;t save · Retry
          </button>
        ) : (
          <span className="w-14 text-xs text-zinc-400" aria-live="polite">
            {saveState === 'saving'
              ? 'Saving…'
              : saveState === 'saved'
                ? 'Saved'
                : ''}
          </span>
        )}
        <SummaryBar
          content={content}
          className="hidden lg:flex"
          onJumpUnverified={jumpToNextUnverified}
        />

        <div className="flex rounded-md border border-zinc-200 bg-white p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={editPlan}
            className="rounded px-2.5 py-1 text-zinc-600 transition hover:bg-zinc-100"
          >
            Outline
          </button>
          {(['edit', 'preview'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded px-2.5 py-1 capitalize transition ${
                mode === m
                  ? 'bg-zinc-900 text-white'
                  : 'text-zinc-600 hover:bg-zinc-100'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <ExportMarkdownButton article={{ title, content, media }} />
          <PublishControl
            articleId={initial.id}
            published={initial.published}
            publicId={initial.publicId}
            unverifiedCount={contentStats(content).unverified}
          />
        </div>
      </>
    ) : null;

  return (
    <div className="min-h-screen bg-zinc-50">
      <AppHeader
        back
        wide
        title={status === 'ready' || status === 'planned' ? title : undefined}
        right={headerRight}
      />

      {(status === 'planning' || status === 'drafting') &&
        (job ? (
          <GenerationProgress
            job={job}
            onRetry={status === 'planning' ? retryPlan : retryDraft}
          />
        ) : (
          <div className="mx-auto max-w-xl px-4 py-20 text-center text-sm text-zinc-500">
            Starting…
          </div>
        ))}

      {status === 'planned' && (
        <SkeletonReview
          article={{ ...article, content, title }}
          onDraftStarted={onDraftStarted}
          registerDraft={registerPlanDraft}
          onStateChange={onPlanStateChange}
        />
      )}

      {status === 'ready' &&
        (mode === 'preview' ? (
          <ArticleReader title={title} content={content} media={media} />
        ) : (
          <ArticleEditor
            article={article}
            title={title}
            content={content}
            media={media}
            selectedClaim={selectedClaim}
            onTitleChange={setTitle}
            onClaimChange={onClaimChange}
            onSelect={setSelectedClaim}
            patchContent={patchContent}
            onMediaUploaded={addMediaToState}
            onServerWriteStart={beginServerWrite}
            onServerWriteEnd={endServerWrite}
            onRetryFailed={retryDraft}
            onJumpUnverified={jumpToNextUnverified}
          />
        ))}
    </div>
  );
}
