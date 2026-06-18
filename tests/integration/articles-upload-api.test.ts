import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/articles/route';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { jobService } from '@/server/services/job.service';
import { start } from 'workflow/api';

vi.mock('@/server/auth', () => ({ getSessionUser: vi.fn() }));
vi.mock('@/server/services/article.service', () => ({
  articleService: { createShellFromFiles: vi.fn() },
}));
vi.mock('@/server/services/job.service', () => ({
  jobService: { setRunId: vi.fn() },
}));
vi.mock('@/workflows/plan.workflow', () => ({ planWorkflow: vi.fn() }));
vi.mock('workflow/api', () => ({
  start: vi.fn().mockResolvedValue({ runId: 'run_1' }),
}));
beforeEach(() => vi.clearAllMocks());

const session = { userId: 'u1', email: 'a@b.com' };
function formReq() {
  const fd = new FormData();
  fd.append('files', new File(['hi'], 'a.txt', { type: 'text/plain' }));
  return new Request('http://test/api/articles', { method: 'POST', body: fd });
}

describe('POST /api/articles', () => {
  it('returns 401 without a session', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(formReq() as any);
    expect(res.status).toBe(401);
  });

  it('starts the plan workflow and returns the id immediately', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.createShellFromFiles).mockResolvedValue({
      articleId: 'a9',
      jobId: 'job9',
      truncated: false,
      skipped: [],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(formReq() as any);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 'a9',
      truncated: false,
      skipped: [],
    });
    expect(start).toHaveBeenCalledWith(expect.anything(), ['a9', 'job9']);
    expect(jobService.setRunId).toHaveBeenCalledWith('job9', 'run_1');
  });
});
