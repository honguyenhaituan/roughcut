import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/articles/[id]/draft/route';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { jobService } from '@/server/services/job.service';
import { start } from 'workflow/api';

vi.mock('@/server/auth', () => ({ getSessionUser: vi.fn() }));
vi.mock('@/server/services/article.service', () => ({
  articleService: { beginDraft: vi.fn() },
}));
vi.mock('@/server/services/job.service', () => ({
  jobService: { setRunId: vi.fn() },
}));
vi.mock('@/workflows/draft.workflow', () => ({ draftWorkflow: vi.fn() }));
vi.mock('workflow/api', () => ({
  start: vi.fn().mockResolvedValue({ runId: 'run_2' }),
}));
beforeEach(() => vi.clearAllMocks());

const params = Promise.resolve({ id: 'a1' });
const session = { userId: 'u1', email: 'a@b.com' };
const req = (body: unknown = {}) =>
  new Request('http://test/api/articles/a1/draft', {
    method: 'POST',
    body: JSON.stringify(body),
  });

describe('POST /api/articles/[id]/draft', () => {
  it('returns 401 without a session', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req() as any, { params });
    expect(res.status).toBe(401);
  });

  it('starts the draft workflow and returns the id', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    const leaves = [
      {
        id: 'sub1',
        heading: 'Rice terraces',
        sectionId: 's1',
        sectionHeading: 'Things to do',
        isSubsection: true,
      },
    ];
    vi.mocked(articleService.beginDraft).mockResolvedValue({
      jobId: 'job1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      leaves: leaves as any,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ sectionIds: ['s1'] }) as any, { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 'a1' });
    expect(start).toHaveBeenCalledWith(expect.anything(), [
      'a1',
      'job1',
      leaves,
    ]);
    expect(jobService.setRunId).toHaveBeenCalledWith('job1', 'run_2');
  });

  it('returns 409 when a draft job is already active', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.beginDraft).mockRejectedValue(
      new Error('JOB_ALREADY_ACTIVE'),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req() as any, { params });
    expect(res.status).toBe(409);
  });
});
