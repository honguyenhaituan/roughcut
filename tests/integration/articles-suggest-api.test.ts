import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/articles/[id]/suggest-segments/route';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { suggestRelatedSegments } from '@/server/services/suggest.service';

vi.mock('@/server/auth', () => ({ getSessionUser: vi.fn() }));
vi.mock('@/server/services/article.service', () => ({
  articleService: { get: vi.fn() },
}));
vi.mock('@/server/services/suggest.service', () => ({
  suggestRelatedSegments: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());

const params = Promise.resolve({ id: 'a1' });
const session = { userId: 'u1', email: 'a@b.com' };
const req = (body: unknown) =>
  new Request('http://test/api/articles/a1/suggest-segments', {
    method: 'POST',
    body: JSON.stringify(body),
  });

describe('POST /api/articles/[id]/suggest-segments', () => {
  it('returns 401 without a session', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ heading: 'Stay' }) as any, { params });
    expect(res.status).toBe(401);
  });

  it('returns 400 for a body missing heading', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ intent: 'x' }) as any, { params });
    expect(res.status).toBe(400);
  });

  it('returns 404 when the article is not found', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.get).mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ heading: 'Stay' }) as any, { params });
    expect(res.status).toBe(404);
  });

  it('returns 500 when the article lookup throws unexpectedly', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.get).mockRejectedValue(new Error('db down'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ heading: 'Stay' }) as any, { params });
    expect(res.status).toBe(500);
  });

  it('returns ranked suggestions for a valid request', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.get).mockResolvedValue({
      sourceSegments: [{ id: 'S1', text: 'stay', fileName: 'n.txt' }],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(suggestRelatedSegments).mockResolvedValue([
      { id: 'S1', relevance: 'strong' },
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ heading: 'Stay' }) as any, { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      suggestions: [{ id: 'S1', relevance: 'strong' }],
    });
  });
});
