import {
  beginDraft,
  draftLeafStep,
  markBatchWriting,
  markBatchDone,
  finalizeDraft,
  polishStep,
  failDraft,
  type DraftedLeaf,
} from './draft.steps';
import type { Leaf } from '@/server/services/draft-leaves';

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export async function draftWorkflow(
  articleId: string,
  jobId: string,
  leaves: Leaf[],
) {
  'use workflow';
  try {
    await beginDraft(jobId);
    const drafted: DraftedLeaf[] = [];
    // Cap at 4 concurrent to respect LLM rate limits (matches the old POOL).
    for (const batch of chunk(leaves, 4)) {
      await markBatchWriting(
        jobId,
        batch.map((l) => l.id),
      );
      const results = await Promise.all(
        batch.map((l) => draftLeafStep(articleId, jobId, l)),
      );
      await markBatchDone(jobId, results);
      drafted.push(...results);
    }
    await finalizeDraft(articleId, jobId, drafted);
    // polishStep is gated on env.polishEnabled() and completes the job either
    // way, so it always runs last.
    await polishStep(articleId, jobId);
  } catch (err) {
    await failDraft(jobId, (err as Error).message ?? 'Drafting failed');
    throw err;
  }
}
