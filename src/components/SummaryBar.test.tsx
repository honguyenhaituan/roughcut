import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SummaryBar } from './SummaryBar';
import type { ArticleContent, Claim } from '@/types';

const claim = (over: Partial<Claim>): Claim => ({
  id: over.id ?? 'x',
  text: over.text ?? 'text',
  sourceSegmentIds: [],
  provenance: over.provenance ?? 'sourced',
  verified: over.verified ?? false,
});

function content(): ArticleContent {
  return {
    hookSubtitle: claim({ id: 'hook', provenance: 'sourced' }),
    intro: claim({ id: 'intro', provenance: 'sourced' }),
    sections: [
      {
        id: 's1',
        heading: 'S1',
        intent: '',
        sourceSegmentIds: [],
        body: [
          claim({ id: 'b1', provenance: 'sourced' }),
          claim({ id: 'b2', provenance: 'ai_added', verified: false }),
        ],
        imageId: null,
      },
    ],
    keyFacts: [],
    bestFor: [],
    notFor: [],
    ethicsSafety: [],
    topTips: [],
    faq: [],
    openQuestions: ['q1'],
    unassignedSegments: [],
    isTravelExperience: true,
    heroImageId: null,
  };
}

describe('SummaryBar', () => {
  it('shows the grounded percentage (3 of 4 written claims sourced = 75%)', () => {
    render(<SummaryBar content={content()} />);
    expect(screen.getByText('75%')).toBeInTheDocument();
  });

  it('exposes a jump button only when there are unverified claims and a handler', () => {
    const onJump = vi.fn();
    render(<SummaryBar content={content()} onJumpUnverified={onJump} />);
    const btn = screen.getByRole('button', { name: /jump to the next/i });
    fireEvent.click(btn);
    expect(onJump).toHaveBeenCalledTimes(1);
  });

  it('renders no jump button when nothing is unverified', () => {
    const c = content();
    c.sections[0].body[1].verified = true;
    c.sections[0].body[1].provenance = 'sourced';
    render(<SummaryBar content={c} onJumpUnverified={() => {}} />);
    expect(
      screen.queryByRole('button', { name: /jump to the next/i }),
    ).toBeNull();
  });
});
