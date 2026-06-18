import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { articleRepository } from '@/server/repositories/article.repository';
import { parseFiles } from './parse.service';
import { mediaService } from './media.service';
import { resolveProvenance, draftSubsection } from './generation.service';
import { jobService } from './job.service';
import { flattenLeaves } from './draft-leaves';
import {
  contentSchema,
  articleStatusEnum,
  emptyArticleContent,
  type ArticleContent,
  type Segment,
  type Media,
} from '@/server/validations/article.schema';

function sanitizeContent(
  content: ArticleContent,
  pool: Set<string>,
): ArticleContent {
  const fix = <T extends { sourceSegmentIds: string[] }>(c: T): T => {
    const sourceSegmentIds = c.sourceSegmentIds.filter((x) => pool.has(x));
    const withProvenance = c as T & { provenance?: string };
    return {
      ...c,
      sourceSegmentIds,
      ...(withProvenance.provenance !== undefined
        ? {
            provenance: resolveProvenance(
              withProvenance.provenance,
              sourceSegmentIds,
            ),
          }
        : {}),
    } as T;
  };
  return {
    ...content,
    hookSubtitle: fix(content.hookSubtitle),
    intro: fix(content.intro),
    sections: content.sections.map((s) => ({
      ...fix(s),
      body: s.body.map(fix),
      ...(s.subsections
        ? {
            subsections: s.subsections.map((ss) => ({
              ...fix(ss),
              body: ss.body.map(fix),
              ...(ss.tips ? { tips: ss.tips.map(fix) } : {}),
            })),
          }
        : {}),
    })),
    keyFacts: content.keyFacts.map(fix),
    bestFor: content.bestFor.map(fix),
    notFor: content.notFor.map(fix),
    ethicsSafety: content.ethicsSafety.map(fix),
    topTips: content.topTips.map(fix),
    faq: content.faq.map((f) => ({ ...f, a: fix(f.a) })),
  };
}

export const articleService = {
  async createShellFromFiles(
    userId: string,
    files: { name: string; buffer: Buffer; mimeType: string }[],
  ) {
    const { segments, sources, images, truncated, skipped } =
      await parseFiles(files);
    if (segments.length === 0) {
      throw new Error(
        skipped[0]?.reason ?? 'No usable text found in the uploaded files',
      );
    }
    // Parse + image upload are local (no LLM); the slow segment/plan calls run
    // in the workflow. The shell row exists immediately so the page is F5-safe.
    const media = images.length
      ? await mediaService.uploadExtracted(images)
      : [];
    const article = await articleRepository.create({
      userId,
      title: 'Untitled',
      status: 'planning',
      content: emptyArticleContent() as unknown as Prisma.InputJsonValue,
      sourceSegments: segments as unknown as Prisma.InputJsonValue,
      rawSources: sources as unknown as Prisma.InputJsonValue,
      media: media as unknown as Prisma.InputJsonValue,
    });
    const job = await jobService.startGuarded(article.id, 'plan');
    return { articleId: article.id, jobId: job.id, truncated, skipped };
  },

  get: (id: string, userId: string) =>
    articleRepository.findByIdForUser(id, userId),

  list: (userId: string) => articleRepository.listForUser(userId),

  remove: (id: string, userId: string) => articleRepository.remove(id, userId),

  async publish(id: string, userId: string) {
    const existing = await articleRepository.findByIdForUser(id, userId);
    if (!existing) throw new Error('NOT_FOUND');
    const publicId = existing.publicId ?? crypto.randomUUID();
    await articleRepository.update(id, userId, {
      published: true,
      publishedAt: new Date(),
      publicId,
    });
    return { publicId };
  },

  async unpublish(id: string, userId: string) {
    const existing = await articleRepository.findByIdForUser(id, userId);
    if (!existing) throw new Error('NOT_FOUND');
    await articleRepository.update(id, userId, { published: false });
  },

  // Returns a projected, safe shape — never userId or sourceSegments (raw notes),
  // which would otherwise ship to the public page's RSC payload.
  async getPublic(publicId: string) {
    const a = await articleRepository.findByPublicId(publicId);
    if (!a) return null;
    return {
      title: a.title,
      content: a.content as ArticleContent,
      media: a.media as Media[],
      articleType: a.articleType,
      publishedAt: a.publishedAt ? a.publishedAt.toISOString() : null,
    };
  },

  async update(
    id: string,
    userId: string,
    patch: { title?: string; content?: ArticleContent; status?: string },
  ) {
    const existing = await articleRepository.findByIdForUser(id, userId);
    if (!existing) throw new Error('NOT_FOUND');
    const status =
      patch.status !== undefined
        ? articleStatusEnum.parse(patch.status)
        : undefined;
    let content = patch.content;
    if (content) {
      const pool = new Set(
        (existing.sourceSegments as Segment[]).map((s) => s.id),
      );
      content = sanitizeContent(contentSchema.parse(content), pool);
    }
    await articleRepository.update(id, userId, {
      ...(patch.title !== undefined && { title: patch.title }),
      ...(content && {
        content: content as unknown as Prisma.InputJsonValue,
      }),
      ...(status && { status }),
    });
    return articleRepository.findByIdForUser(id, userId);
  },

  async addMedia(
    id: string,
    userId: string,
    file: { buffer: Buffer; mimeType: string; name: string },
  ) {
    const article = await articleRepository.findByIdForUser(id, userId);
    if (!article) throw new Error('NOT_FOUND');
    const item = await mediaService.uploadOne(file);
    const media = [...(article.media as Media[]), item];
    await articleRepository.update(id, userId, {
      media: media as unknown as Prisma.InputJsonValue,
    });
    return item;
  },

  async beginDraft(id: string, userId: string, sectionIds?: string[]) {
    const article = await articleRepository.findByIdForUser(id, userId);
    if (!article) throw new Error('NOT_FOUND');
    const content = article.content as ArticleContent;
    const targetSections = content.sections.filter(
      (s) => !sectionIds || sectionIds.includes(s.id),
    );
    // The draft unit is the leaf (subsection, or a section with none), so the
    // job is sized and seeded by leaves — not by top-level sections.
    const leaves = flattenLeaves({
      ...content,
      sections: targetSections,
    });
    const job = await jobService.startGuarded(id, 'draft');
    await jobService.setTotal(job.id, leaves.length);
    await jobService.seedSections(
      job.id,
      leaves.map((l) => ({
        id: l.id,
        heading: l.heading,
        status: 'pending' as const,
      })),
    );
    await articleRepository.update(id, userId, { status: 'drafting' });
    return { jobId: job.id, leaves };
  },

  async regenerateSection(
    id: string,
    userId: string,
    sectionId: string,
    subsectionId?: string,
  ) {
    const article = await articleRepository.findByIdForUser(id, userId);
    if (!article) throw new Error('NOT_FOUND');
    const content = article.content as ArticleContent;
    const segments = article.sourceSegments as Segment[];
    const section = content.sections.find((s) => s.id === sectionId);
    if (!section) throw new Error('SECTION_NOT_FOUND');

    const articleIntro = content.intro.text;
    const subs = section.subsections ?? [];
    if (subsectionId && !subs.some((ss) => ss.id === subsectionId)) {
      throw new Error('SUBSECTION_NOT_FOUND');
    }

    const segmentsById = new Map(segments.map((s) => [s.id, s]));

    // Flat section (no subsections): draft the section's own body as a leaf.
    if (subs.length === 0) {
      const assigned = section.sourceSegmentIds
        .map((sid) => segmentsById.get(sid))
        .filter((s): s is Segment => Boolean(s));
      let body: ArticleContent['sections'][number]['body'];
      let draftError: boolean;
      try {
        body = await draftSubsection({
          heading: section.heading,
          intent: section.intent ?? '',
          articleIntro,
          sectionHeading: section.heading,
          siblingHeadings: [],
          prevHeading: undefined,
          nextHeading: undefined,
          segments: assigned,
        });
        draftError = false;
      } catch {
        body = section.body;
        draftError = true;
      }
      content.sections = content.sections.map((s) =>
        s.id === sectionId ? { ...s, body, draftError } : s,
      );
      await articleRepository.update(id, userId, {
        content: content as unknown as Prisma.InputJsonValue,
      });
      return articleRepository.findByIdForUser(id, userId);
    }

    const targets = subsectionId
      ? subs.filter((ss) => ss.id === subsectionId)
      : subs;
    const siblingHeadings = subs.map((ss) => ss.heading);

    const redraft = async (
      ss: NonNullable<
        ArticleContent['sections'][number]['subsections']
      >[number],
    ) => {
      const idx = subs.findIndex((x) => x.id === ss.id);
      const assigned = ss.sourceSegmentIds
        .map((sid) => segmentsById.get(sid))
        .filter((s): s is Segment => Boolean(s));
      try {
        const body = await draftSubsection({
          heading: ss.heading,
          intent: ss.intent ?? '',
          articleIntro,
          sectionHeading: section.heading,
          siblingHeadings,
          prevHeading: idx > 0 ? subs[idx - 1].heading : undefined,
          nextHeading:
            idx < subs.length - 1 ? subs[idx + 1].heading : undefined,
          segments: assigned,
        });
        return { ...ss, body, draftError: false };
      } catch {
        return { ...ss, body: ss.body, draftError: true };
      }
    };

    const targetIds = new Set(targets.map((ss) => ss.id));
    const redrafted = new Map(
      await Promise.all(
        targets.map(async (ss) => [ss.id, await redraft(ss)] as const),
      ),
    );

    content.sections = content.sections.map((s) =>
      s.id === sectionId
        ? {
            ...s,
            subsections: subs.map((ss) =>
              targetIds.has(ss.id) ? redrafted.get(ss.id)! : ss,
            ),
          }
        : s,
    );
    await articleRepository.update(id, userId, {
      content: content as unknown as Prisma.InputJsonValue,
    });
    return articleRepository.findByIdForUser(id, userId);
  },

  async beginReplan(id: string, userId: string) {
    const article = await articleRepository.findByIdForUser(id, userId);
    if (!article) throw new Error('NOT_FOUND');
    if (!article.rawSources) throw new Error('NO_RAW_SOURCES');
    const job = await jobService.startGuarded(id, 'plan');
    await articleRepository.update(id, userId, { status: 'planning' });
    return { jobId: job.id };
  },
};
