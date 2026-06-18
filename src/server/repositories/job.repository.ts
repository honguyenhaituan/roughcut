import 'server-only';
import { prisma } from '@/server/db';
import type { Prisma } from '@/generated/prisma/client';

const ACTIVE = ['queued', 'running'];

export const jobRepository = {
  // Create only if no active job of this kind exists for the article. The
  // check + create run in one transaction so a double-submit can't create two.
  createGuarded: (articleId: string, kind: string) =>
    prisma.$transaction(async (tx) => {
      const active = await tx.job.findFirst({
        where: { articleId, kind, status: { in: ACTIVE } },
        select: { id: true },
      });
      if (active) throw new Error('JOB_ALREADY_ACTIVE');
      return tx.job.create({ data: { articleId, kind } });
    }),

  find: (id: string) => prisma.job.findUnique({ where: { id } }),

  update: (id: string, data: Prisma.JobUpdateInput) =>
    prisma.job.update({ where: { id }, data }),

  incrementProgress: (id: string) =>
    prisma.job.update({ where: { id }, data: { current: { increment: 1 } } }),

  // Ownership enforced via the article relation filter — returns null if the
  // article isn't owned by userId (treated as "no job" by the caller).
  latestForUser: (articleId: string, userId: string) =>
    prisma.job.findFirst({
      where: { articleId, article: { userId } },
      orderBy: { createdAt: 'desc' },
    }),
};
