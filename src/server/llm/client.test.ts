import { describe, it, expect } from 'vitest';
import { callOpts, type ReasoningEffort } from './client';

describe('callOpts', () => {
  it('wraps the effort in openai providerOptions for the proxy to forward', () => {
    expect(callOpts('low')).toEqual({
      providerOptions: { openai: { reasoningEffort: 'low' } },
    });
  });

  it('supports the none effort for mechanical calls', () => {
    expect(callOpts('none')).toEqual({
      providerOptions: { openai: { reasoningEffort: 'none' } },
    });
  });

  it('accepts every documented effort level', () => {
    const levels: ReasoningEffort[] = [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
    ];
    for (const level of levels) {
      expect(callOpts(level).providerOptions.openai.reasoningEffort).toBe(
        level,
      );
    }
  });
});
