import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { jobRepository } from '@/server/repositories/job.repository';

export type JobKind = 'plan' | 'draft';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type SectionStatus = 'pending' | 'writing' | 'done' | 'error';

export interface SectionProgress {
  id: string;
  heading: string;
  status: SectionStatus;
}

export interface JobView {
  kind: JobKind;
  status: JobStatus;
  phase: string | null;
  current: number;
  total: number;
  error: string | null;
  // Per-section progress for draft jobs; undefined for plan jobs.
  sections?: SectionProgress[];
}

const asJson = (sections: SectionProgress[]) =>
  sections as unknown as Prisma.InputJsonValue;

function readSections(
  job: { sections: Prisma.JsonValue | null } | null,
): SectionProgress[] {
  return (job?.sections as SectionProgress[] | null) ?? [];
}

export const jobService = {
  startGuarded: (articleId: string, kind: JobKind) =>
    jobRepository.createGuarded(articleId, kind),

  setRunId: (id: string, runId: string) => jobRepository.update(id, { runId }),

  setPhase: (id: string, phase: string) =>
    jobRepository.update(id, { phase, status: 'running' }),

  setTotal: (id: string, total: number) => jobRepository.update(id, { total }),

  bumpProgress: (id: string) => jobRepository.incrementProgress(id),

  seedSections: (id: string, sections: SectionProgress[]) =>
    jobRepository.update(id, { sections: asJson(sections) }),

  // Marks a whole batch as in-flight. Called only from the workflow orchestrator
  // (sequentially, between awaits) — never the concurrent section steps — so the
  // read-modify-write below can't lose updates.
  async markSectionsWriting(id: string, sectionIds: string[]) {
    const set = new Set(sectionIds);
    const next = readSections(await jobRepository.find(id)).map((s) =>
      set.has(s.id) ? { ...s, status: 'writing' as const } : s,
    );
    await jobRepository.update(id, { sections: asJson(next) });
  },

  async markSectionsDone(
    id: string,
    results: { sectionId: string; draftError: boolean }[],
  ) {
    const byId = new Map(results.map((r) => [r.sectionId, r]));
    const next = readSections(await jobRepository.find(id)).map((s) => {
      const r = byId.get(s.id);
      if (!r) return s;
      return {
        ...s,
        status: (r.draftError ? 'error' : 'done') as SectionStatus,
      };
    });
    await jobRepository.update(id, { sections: asJson(next) });
  },

  complete: (id: string) => jobRepository.update(id, { status: 'completed' }),

  fail: (id: string, message: string) =>
    jobRepository.update(id, {
      status: 'failed',
      error: message.slice(0, 500),
    }),

  async latest(articleId: string, userId: string): Promise<JobView | null> {
    const j = await jobRepository.latestForUser(articleId, userId);
    if (!j) return null;
    return {
      kind: j.kind as JobKind,
      status: j.status as JobStatus,
      phase: j.phase,
      current: j.current,
      total: j.total,
      error: j.error,
      sections: (j.sections as SectionProgress[] | null) ?? undefined,
    };
  },
};
