import { describe, it, expect } from 'vitest';
import { parseReasoning, maxReasoningByStep } from './reasoning-log';

describe('parseReasoning', () => {
  it('captures the step label and reasoning tokens from a log line', () => {
    const line =
      '[llm:plan] 29194ms · in 10262 · out 5822 (2455 reasoning) · 199 tok/s · stop · gemini/gemini-2.5-flash';
    expect(parseReasoning(line)).toEqual([{ label: 'plan', reasoning: 2455 }]);
  });

  it('treats a line WITHOUT a "(N reasoning)" clause as 0 reasoning', () => {
    const line =
      '[llm:attribute] 800ms · in 500 · out 120 · 150 tok/s · stop · gemini/gemini-2.5-flash';
    // missing => 0
    expect(parseReasoning(line)).toEqual([
      { label: 'attribute', reasoning: 0 },
    ]);
  });

  it('parses many lines across a multi-line buffer', () => {
    const buf = [
      '[llm:group:519atoms] 4200ms · in 11563 · out 900 (640 reasoning) · 214 tok/s · stop · m',
      'noise that should be ignored',
      '[llm:metadata] 5000ms · in 9000 · out 1200 (1100 reasoning) · 240 tok/s · stop · m',
      '[llm:attribute] 800ms · in 500 · out 120 · 150 tok/s · stop · m',
    ].join('\n');
    expect(parseReasoning(buf)).toEqual([
      { label: 'group:519atoms', reasoning: 640 },
      { label: 'metadata', reasoning: 1100 },
      { label: 'attribute', reasoning: 0 },
    ]);
  });

  it('captures the label up to the first closing bracket and the reasoning count', () => {
    // Labels with brackets: [^\]]+ stops at the FIRST ], giving "draft:Why [Yunnan".
    // Real pipeline labels never embed ], so this is not a practical concern.
    const line =
      '[llm:draft:Why [Yunnan]] 3000ms · out 700 (300 reasoning) · m';
    expect(parseReasoning(line)).toEqual([
      { label: 'draft:Why [Yunnan', reasoning: 300 },
    ]);
  });
});

describe('maxReasoningByStep', () => {
  it('keeps the worst (max) reasoning seen per step prefix', () => {
    const buf = [
      '[llm:draft:Intro] 1ms · out 1 (120 reasoning) · m',
      '[llm:draft:Food] 1ms · out 1 (480 reasoning) · m',
      '[llm:draft:Hikes] 1ms · out 1 (200 reasoning) · m',
      '[llm:plan] 1ms · out 1 (2455 reasoning) · m',
      '[llm:attribute] 1ms · out 1 · m',
    ].join('\n');
    expect(maxReasoningByStep(buf)).toEqual({
      draft: 480,
      plan: 2455,
      attribute: 0,
    });
  });
});
