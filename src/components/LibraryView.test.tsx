import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import { LibraryView, type LibraryArticle } from './LibraryView';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

const articles: LibraryArticle[] = [
  {
    id: 'a1',
    title: 'Komodo guide',
    status: 'ready',
    updatedAt: '2026-06-10T00:00:00.000Z',
    published: true,
    publicId: 'pub-1',
  },
  {
    id: 'a2',
    title: 'Sapa trek',
    status: 'planning',
    updatedAt: '2026-06-12T00:00:00.000Z',
    published: false,
    publicId: null,
  },
];

describe('LibraryView', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('renders a working "Planning…" badge for in-progress articles', () => {
    render(<LibraryView articles={articles} />);
    expect(screen.getByText('Planning…')).toBeInTheDocument();
  });

  it('filters by title via search', () => {
    render(<LibraryView articles={articles} />);
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'komodo' },
    });
    expect(screen.getByText('Komodo guide')).toBeInTheDocument();
    expect(screen.queryByText('Sapa trek')).toBeNull();
  });

  it('deletes an article after confirming and calls the DELETE endpoint', async () => {
    render(<LibraryView articles={articles} />);
    const card = screen
      .getByText('Sapa trek')
      .closest('div.group') as HTMLElement;
    fireEvent.click(
      within(card).getByRole('button', { name: /article actions/i }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: /delete/i }));
    // confirm overlay
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/api/articles/a2', {
        method: 'DELETE',
      }),
    );
    expect(screen.queryByText('Sapa trek')).toBeNull();
  });

  it('renames an article and PATCHes the new title', async () => {
    render(<LibraryView articles={articles} />);
    const card = screen
      .getByText('Komodo guide')
      .closest('div.group') as HTMLElement;
    fireEvent.click(
      within(card).getByRole('button', { name: /article actions/i }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: /rename/i }));
    const input = screen.getByRole('textbox', { name: /article title/i });
    fireEvent.change(input, { target: { value: 'Komodo pocket guide' } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/articles/a1',
        expect.objectContaining({ method: 'PATCH' }),
      ),
    );
    expect(screen.getByText('Komodo pocket guide')).toBeInTheDocument();
  });
});
