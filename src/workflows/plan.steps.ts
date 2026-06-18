import { Prisma } from '@/generated/prisma/client';
import { articleRepository } from '@/server/repositories/article.repository';
import { jobService } from '@/server/services/job.service';
import { atomizeSources } from '@/server/services/parse.service';
import { segmentAtoms } from '@/server/services/resegment.service';
import {
  planOutline,
  generateMetadata,
} from '@/server/services/generation.service';
import type {
  ArticleContent,
  Segment,
} from '@/server/validations/article.schema';

export async function segmentStep(articleId: string, jobId: string) {
  'use step';
  // Two real phases at the natural code boundary: local atomizing ("reading")
  // then the deterministic-split + LLM-group call ("segmenting").
  await jobService.setPhase(jobId, 'reading');
  const article = await articleRepository.findById(articleId);
  if (!article) throw new Error('ARTICLE_NOT_FOUND');
  const rawSources = (article.rawSources ?? []) as {
    fileName: string;
    text: string;
  }[];
  const tRead = Date.now();
  const { atoms, truncated } = atomizeSources(rawSources);
  console.info(
    `[step:reading] ${Date.now() - tRead}ms · ${atoms.length} atoms${truncated ? ' (truncated)' : ''}`,
  );

  await jobService.setPhase(jobId, 'segmenting');
  const tSeg = Date.now();
  const segments = await segmentAtoms(atoms);
  // Heading atoms stay out of the citable pool but inform the outline.
  const headingHints = atoms
    .filter((a) => a.kind === 'heading')
    .map((a) => a.text);
  console.info(
    `[step:segmenting] ${Date.now() - tSeg}ms · ${segments.length} segments · ${headingHints.length} heading hints`,
  );
  await articleRepository.updateById(articleId, {
    sourceSegments: segments as unknown as Prisma.InputJsonValue,
    headingHints: headingHints as unknown as Prisma.InputJsonValue,
  });
}

export async function planStep(articleId: string, jobId: string) {
  'use step';
  await jobService.setPhase(jobId, 'outlining');
  const article = await articleRepository.findById(articleId);
  if (!article) throw new Error('ARTICLE_NOT_FOUND');
  const segments = article.sourceSegments as Segment[];
  const headingHints = (article.headingHints as string[] | null) ?? [];
  const tPlan = Date.now();
  const { title, articleType, content } = await planOutline(
    segments,
    headingHints,
  );
  console.info(
    `[step:outlining] ${Date.now() - tPlan}ms · ${segments.length} segments in → ${content.sections.length} sections out`,
  );
  await articleRepository.updateById(articleId, {
    title: title || 'Untitled',
    articleType,
    content: content as unknown as Prisma.InputJsonValue,
  });
}

export async function metadataStep(articleId: string, jobId: string) {
  'use step';
  // Keeps the "outlining" phase label — metadata is part of building the
  // outline as far as the user-visible progress is concerned.
  await jobService.setPhase(jobId, 'outlining');
  const article = await articleRepository.findById(articleId);
  if (!article) throw new Error('ARTICLE_NOT_FOUND');
  const segments = article.sourceSegments as Segment[];
  const content = article.content as ArticleContent;
  const tMeta = Date.now();
  const meta = await generateMetadata(segments);
  console.info(`[step:metadata] ${Date.now() - tMeta}ms`);
  const merged: ArticleContent = { ...content, ...meta };
  await articleRepository.updateById(articleId, {
    content: merged as unknown as Prisma.InputJsonValue,
  });
}

export async function completePlan(articleId: string, jobId: string) {
  'use step';
  const tFinal = Date.now();
  await jobService.setPhase(jobId, 'finalizing');
  await articleRepository.updateById(articleId, {
    status: 'planned',
    rawSources: Prisma.DbNull,
  });
  await jobService.complete(jobId);
  console.info(`[step:finalizing] ${Date.now() - tFinal}ms`);
}

export async function failPlan(jobId: string, message: string) {
  'use step';
  await jobService.fail(jobId, message);
}
