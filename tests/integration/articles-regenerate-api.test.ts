import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/articles/[id]/regenerate/route';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';

vi.mock('@/server/auth', () => ({ getSessionUser: vi.fn() }));
vi.mock('@/server/services/article.service', () => ({
  articleService: { regenerateSection: vi.fn() },
}));
beforeEach(() => vi.clearAllMocks());

const params = Promise.resolve({ id: 'a1' });
const session = { userId: 'u1', email: 'a@b.com' };
const req = (body: unknown = {}) =>
  new Request('http://test/api/articles/a1/regenerate', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const articleRow = (over: Record<string, unknown> = {}): any => ({
  id: 'a1',
  userId: 'u1',
  title: 'T',
  status: 'ready',
  content: { sections: [] },
  ...over,
});

describe('POST /api/articles/[id]/regenerate', () => {
  it('returns 401 without a session', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req() as any, { params });
    expect(res.status).toBe(401);
  });

  it('returns 400 when sectionId is missing', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({}) as any, { params });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'Missing sectionId' });
  });

  it('calls regenerateSection with the correct args and returns the updated row', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    const updated = articleRow({
      content: { sections: [{ id: 's1', body: [{ text: 'hi' }] }] },
    });
    vi.mocked(articleService.regenerateSection).mockResolvedValue(updated);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ sectionId: 's1' }) as any, { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(updated);
    expect(articleService.regenerateSection).toHaveBeenCalledWith(
      'a1',
      'u1',
      's1',
      undefined,
    );
  });

  it('forwards subsectionId when provided', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.regenerateSection).mockResolvedValue(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      articleRow() as any,
    );

    const res = await POST(
      req({ sectionId: 's1', subsectionId: 'ss1' }) as any, // eslint-disable-line @typescript-eslint/no-explicit-any
      { params },
    );
    expect(res.status).toBe(200);
    expect(articleService.regenerateSection).toHaveBeenCalledWith(
      'a1',
      'u1',
      's1',
      'ss1',
    );
  });

  it('returns 404 when regenerateSection throws SUBSECTION_NOT_FOUND', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.regenerateSection).mockRejectedValue(
      new Error('SUBSECTION_NOT_FOUND'),
    );

    const res = await POST(
      req({ sectionId: 's1', subsectionId: 'nope' }) as any, // eslint-disable-line @typescript-eslint/no-explicit-any
      { params },
    );
    expect(res.status).toBe(404);
  });

  it('returns 404 when regenerateSection throws NOT_FOUND', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.regenerateSection).mockRejectedValue(
      new Error('NOT_FOUND'),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ sectionId: 's1' }) as any, { params });
    expect(res.status).toBe(404);
  });

  it('returns 404 when regenerateSection throws SECTION_NOT_FOUND', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(session);
    vi.mocked(articleService.regenerateSection).mockRejectedValue(
      new Error('SECTION_NOT_FOUND'),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req({ sectionId: 'nope' }) as any, { params });
    expect(res.status).toBe(404);
  });
});
