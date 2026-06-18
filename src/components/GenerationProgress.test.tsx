import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GenerationProgress } from './GenerationProgress';
import type { JobView } from '@/hooks/useArticleJob';

const job = (over: Partial<JobView>): JobView => ({
  kind: 'plan',
  status: 'running',
  phase: 'planning',
  current: 0,
  total: 0,
  error: null,
  ...over,
});

describe('GenerationProgress', () => {
  it('renders the draft counter clamped to total', () => {
    render(
      <GenerationProgress
        job={job({ kind: 'draft', current: 5, total: 3, phase: 'drafting' })}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText(/3 of 3/i)).toBeInTheDocument();
  });

  it('shows the error and a working retry button when failed', () => {
    const onRetry = vi.fn();
    render(
      <GenerationProgress
        job={job({ status: 'failed', error: 'It broke' })}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('It broke')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('renders the new plan phase labels', () => {
    render(
      <GenerationProgress
        job={job({ phase: 'outlining' })}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText(/building the outline/i)).toBeInTheDocument();
    expect(screen.getByText(/reading your notes/i)).toBeInTheDocument();
    expect(screen.getByText(/breaking notes into pieces/i)).toBeInTheDocument();
    // The old 'grouping'/'planning'/'curating' labels are gone.
    expect(screen.queryByText(/grouping related ideas/i)).toBeNull();
  });

  it('shows a polishing row for a draft job in the polishing phase', () => {
    render(
      <GenerationProgress
        job={job({
          kind: 'draft',
          phase: 'polishing',
          total: 1,
          sections: [{ id: 'sub1', heading: 'Rice terraces', status: 'done' }],
        })}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText(/polishing the article/i)).toBeInTheDocument();
  });

  it('lists each section with its heading for a draft job', () => {
    render(
      <GenerationProgress
        job={job({
          kind: 'draft',
          phase: 'drafting',
          total: 3,
          sections: [
            { id: 's1', heading: 'Intro', status: 'done' },
            { id: 's2', heading: 'The trek', status: 'writing' },
            { id: 's3', heading: 'Lessons', status: 'pending' },
          ],
        })}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('Intro')).toBeInTheDocument();
    expect(screen.getByText('The trek')).toBeInTheDocument();
    expect(screen.getByText('Lessons')).toBeInTheDocument();
    expect(screen.getByText(/1 of 3 written/i)).toBeInTheDocument();
  });

  it('puts a spinner on the active step while running', () => {
    render(
      <GenerationProgress
        job={job({ phase: 'outlining' })}
        onRetry={() => {}}
      />,
    );
    // The per-step spinner is the "working" signal — exactly one active step.
    expect(screen.getAllByTestId('step-spinner')).toHaveLength(1);
  });

  it('shows no spinner when failed', () => {
    render(
      <GenerationProgress
        job={job({ status: 'failed', error: 'x' })}
        onRetry={() => {}}
      />,
    );
    expect(screen.queryAllByTestId('step-spinner')).toHaveLength(0);
  });

  it('announces progress in a live region', () => {
    render(
      <GenerationProgress
        job={job({ phase: 'outlining' })}
        onRetry={() => {}}
      />,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
  });

  it('exposes a labelled progressbar for a draft job', () => {
    render(
      <GenerationProgress
        job={job({
          kind: 'draft',
          phase: 'drafting',
          total: 2,
          sections: [
            { id: 's1', heading: 'A', status: 'done' },
            { id: 's2', heading: 'B', status: 'pending' },
          ],
        })}
        onRetry={() => {}}
      />,
    );
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
  });
});
