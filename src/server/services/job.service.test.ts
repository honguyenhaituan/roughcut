import { describe, it, expect, vi, beforeEach } from 'vitest';
import { jobService } from './job.service';
import { jobRepository } from '@/server/repositories/job.repository';

vi.mock('@/server/repositories/job.repository', () => ({
  jobRepository: {
    createGuarded: vi.fn(),
    find: vi.fn(),
    update: vi.fn(),
    incrementProgress: vi.fn(),
    latestForUser: vi.fn(),
  },
}));
beforeEach(() => vi.clearAllMocks());
const repo = vi.mocked(jobRepository);

describe('jobService.setPhase', () => {
  it('sets phase and flips status to running', async () => {
    await jobService.setPhase('j1', 'planning');
    expect(repo.update).toHaveBeenCalledWith('j1', {
      phase: 'planning',
      status: 'running',
    });
  });
});

describe('jobService.fail', () => {
  it('records a failed status with a truncated message', async () => {
    await jobService.fail('j1', 'x'.repeat(600));
    const [, data] = repo.update.mock.calls[0];
    expect(data.status).toBe('failed');
    expect((data.error as string).length).toBe(500);
  });
});

describe('jobService.seedSections', () => {
  it('writes the initial pending section list', async () => {
    const sections = [{ id: 's1', heading: 'A', status: 'pending' as const }];
    await jobService.seedSections('j1', sections);
    expect(repo.update).toHaveBeenCalledWith('j1', { sections });
  });
});

describe('jobService.markSectionsWriting', () => {
  it('flips only the given sections to writing', async () => {
    repo.find.mockResolvedValue({
      sections: [
        { id: 's1', heading: 'A', status: 'pending' },
        { id: 's2', heading: 'B', status: 'pending' },
      ],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    await jobService.markSectionsWriting('j1', ['s1']);
    expect(repo.update).toHaveBeenCalledWith('j1', {
      sections: [
        { id: 's1', heading: 'A', status: 'writing' },
        { id: 's2', heading: 'B', status: 'pending' },
      ],
    });
  });
});

describe('jobService.markSectionsDone', () => {
  it('marks done or error per section from the batch result', async () => {
    repo.find.mockResolvedValue({
      sections: [
        { id: 's1', heading: 'A', status: 'writing' },
        { id: 's2', heading: 'B', status: 'writing' },
      ],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    await jobService.markSectionsDone('j1', [
      { sectionId: 's1', draftError: false },
      { sectionId: 's2', draftError: true },
    ]);
    expect(repo.update).toHaveBeenCalledWith('j1', {
      sections: [
        { id: 's1', heading: 'A', status: 'done' },
        { id: 's2', heading: 'B', status: 'error' },
      ],
    });
  });
});

describe('jobService.latest', () => {
  it('projects the row to a JobView', async () => {
    repo.latestForUser.mockResolvedValue({
      id: 'j1',
      articleId: 'a1',
      kind: 'draft',
      status: 'running',
      phase: 'drafting',
      current: 2,
      total: 5,
      error: null,
      runId: 'r1',
      sections: null,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    const view = await jobService.latest('a1', 'u1');
    expect(view).toEqual({
      kind: 'draft',
      status: 'running',
      phase: 'drafting',
      current: 2,
      total: 5,
      error: null,
    });
  });

  it('includes per-section progress when present', async () => {
    repo.latestForUser.mockResolvedValue({
      kind: 'draft',
      status: 'running',
      phase: 'drafting',
      current: 1,
      total: 2,
      error: null,
      sections: [{ id: 's1', heading: 'A', status: 'done' }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    const view = await jobService.latest('a1', 'u1');
    expect(view?.sections).toEqual([
      { id: 's1', heading: 'A', status: 'done' },
    ]);
  });

  it('returns null when there is no job', async () => {
    repo.latestForUser.mockResolvedValue(null);
    expect(await jobService.latest('a1', 'u1')).toBeNull();
  });
});
