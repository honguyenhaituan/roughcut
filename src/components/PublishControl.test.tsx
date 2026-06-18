import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PublishControl } from './PublishControl';

function mockFetchOk() {
  const fn = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ publicId: 'pub-123' }),
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('PublishControl publish gate', () => {
  beforeEach(() => mockFetchOk());
  afterEach(() => vi.unstubAllGlobals());

  it('publishes immediately when nothing is unverified', async () => {
    render(<PublishControl articleId="a1" published={false} publicId={null} />);
    fireEvent.click(screen.getByRole('button', { name: /^publish$/i }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/articles/a1/publish',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });

  it('warns before publishing when AI claims are unverified', async () => {
    render(
      <PublishControl
        articleId="a1"
        published={false}
        publicId={null}
        unverifiedCount={3}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^publish$/i }));
    // The confirm appears and nothing has been published yet.
    expect(screen.getByText(/3 unverified ai claims/i)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /publish anyway/i }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  });
});
