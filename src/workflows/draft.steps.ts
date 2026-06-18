import { Prisma } from '@/generated/prisma/client';
import { articleRepository } from '@/server/repositories/article.repository';
import { jobService } from '@/server/services/job.service';
import {
  draftSubsection,
  polishArticle,
} from '@/server/services/generation.service';
import { env } from '@/helpers/env';
import type { Leaf } from '@/server/services/draft-leaves';
import type {
  ArticleContent,
  Claim,
  Segment,
} from '@/server/validations/article.schema';

export interface DraftedLeaf {
  leafId: string;
  body: Claim[];
  draftError: boolean;
}

export async function beginDraft(jobId: string) {
  'use step';
  await jobService.setPhase(jobId, 'drafting');
}

export async function draftLeafStep(
  articleId: string,
  jobId: string,
  leaf: Leaf,
): Promise<DraftedLeaf> {
  'use step';
  const article = await articleRepository.findById(articleId);
  if (!article) throw new Error('ARTICLE_NOT_FOUND');
  const content = article.content as ArticleContent;
  const segments = article.sourceSegments as Segment[];
  const section = content.sections.find((s) => s.id === leaf.sectionId);
  const node = leaf.isSubsection
    ? section?.subsections?.find((sub) => sub.id === leaf.id)
    : section;
  if (!section || !node) {
    await jobService.bumpProgress(jobId);
    return { leafId: leaf.id, body: [], draftError: true };
  }
  const subs = section.subsections ?? [];
  const siblingHeadings = subs.map((sub) => sub.heading);
  const myIdx = subs.findIndex((sub) => sub.id === leaf.id);
  let body: Claim[] = [];
  let draftError = false;
  try {
    body = await draftSubsection({
      heading: node.heading,
      intent: node.intent ?? '',
      articleIntro: content.intro.text,
      sectionHeading: section.heading,
      siblingHeadings,
      prevHeading: myIdx > 0 ? subs[myIdx - 1].heading : undefined,
      nextHeading:
        myIdx >= 0 && myIdx < subs.length - 1
          ? subs[myIdx + 1].heading
          : undefined,
      segments: segments.filter((s) =>
        (node.sourceSegmentIds ?? []).includes(s.id),
      ),
    });
  } catch {
    draftError = true;
  }
  await jobService.bumpProgress(jobId);
  return { leafId: leaf.id, body, draftError };
}

// Batch status writes live in the orchestrator (sequential), not in the
// concurrent draftLeafStep calls, so per-leaf progress can't race.
export async function markBatchWriting(jobId: string, leafIds: string[]) {
  'use step';
  await jobService.markSectionsWriting(jobId, leafIds);
}

export async function markBatchDone(jobId: string, results: DraftedLeaf[]) {
  'use step';
  await jobService.markSectionsDone(
    jobId,
    results.map((r) => ({ sectionId: r.leafId, draftError: r.draftError })),
  );
}

export async function finalizeDraft(
  articleId: string,
  jobId: string,
  drafted: DraftedLeaf[],
) {
  'use step';
  const article = await articleRepository.findById(articleId);
  if (!article) throw new Error('ARTICLE_NOT_FOUND');
  const content = article.content as ArticleContent;
  const byId = new Map(drafted.map((d) => [d.leafId, d]));
  content.sections = content.sections.map((s) => {
    const subs = s.subsections ?? [];
    if (subs.length > 0) {
      return {
        ...s,
        subsections: subs.map((sub) =>
          byId.has(sub.id)
            ? {
                ...sub,
                body: byId.get(sub.id)!.body,
                draftError: byId.get(sub.id)!.draftError,
              }
            : sub,
        ),
      };
    }
    return byId.has(s.id)
      ? {
          ...s,
          body: byId.get(s.id)!.body,
          draftError: byId.get(s.id)!.draftError,
        }
      : s;
  });
  await articleRepository.updateById(articleId, {
    content: content as unknown as Prisma.InputJsonValue,
    status: 'ready',
  });
  // The job is completed by polishStep, which always runs after finalize.
}

export async function polishStep(articleId: string, jobId: string) {
  'use step';
  if (!env.polishEnabled()) {
    await jobService.complete(jobId);
    return;
  }
  await jobService.setPhase(jobId, 'polishing');
  const article = await articleRepository.findById(articleId);
  if (!article) throw new Error('ARTICLE_NOT_FOUND');
  const content = article.content as ArticleContent;
  const tPolish = Date.now();
  try {
    const polished = await polishArticle(content);
    await articleRepository.updateById(articleId, {
      content: polished as unknown as Prisma.InputJsonValue,
    });
    console.info(`[step:polishing] ${Date.now() - tPolish}ms`);
  } catch {
    // Polish is best-effort cohesion — the finalized draft already stands.
    console.info(
      `[step:polishing] ${Date.now() - tPolish}ms · failed, kept unpolished`,
    );
  }
  await jobService.complete(jobId);
}

export async function failDraft(jobId: string, message: string) {
  'use step';
  await jobService.fail(jobId, message);
}
