import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from '@/app/api/articles/[id]/job/route';
import { getSessionUser } from '@/server/auth';
import { jobService } from '@/server/services/job.service';

vi.mock('@/server/auth', () => ({ getSessionUser: vi.fn() }));
vi.mock('@/server/services/job.service', () => ({
  jobService: { latest: vi.fn() },
}));
beforeEach(() => vi.clearAllMocks());

const params = Promise.resolve({ id: 'a1' });
const session = { userId: 'u1', email: 'a@b.com' };
const req = () => new Request('http://test/api/articles/a1/job');

describe('GET /api/articles/[id]/job', () => {
  it('returns 401 without a session', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await GET(req() as any, { params });
    expect(res.status).toBe(401);
  });

  it('returns the latest job for the owner', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    const job = {
      kind: 'draft',
      status: 'running',
      phase: 'drafting',
      current: 1,
      total: 3,
      error: null,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(jobService.latest).mockResolvedValue(job as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await GET(req() as any, { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(job);
    expect(jobService.latest).toHaveBeenCalledWith('a1', 'u1');
  });
});
