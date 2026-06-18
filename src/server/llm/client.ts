import 'server-only';
import { createOpenAI } from '@ai-sdk/openai';
import type { FinishReason, LanguageModelUsage } from 'ai';
import { env } from '@/helpers/env';

// Deferred so LiteLLM creds are only read when a call is made, not at import time.
// .chat() forces the /chat/completions endpoint, which the LiteLLM proxy supports universally
// (the provider's default Responses API may not be proxied).
export const model = () => {
  const openai = createOpenAI({
    apiKey: env.litellmApiKey(),
    baseURL: env.litellmBaseUrl(),
  });
  return openai.chat(env.litellmModel());
};

// Per-call reasoning budget. LiteLLM forwards `reasoning_effort` to the
// underlying model (Gemini's thinkingBudget). Applied at the generateObject
// site, NOT baked into model(), so each pipeline step can pick its own budget:
// mechanical = 'none'/'minimal', generative/semantic = 'low'.
export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high';

export const callOpts = (effort: ReasoningEffort) => ({
  providerOptions: { openai: { reasoningEffort: effort } },
});

// One line per LLM round-trip, to the server console. The point is to see WHERE
// generation time goes: output tokens (and reasoning tokens on reasoning models)
// — not the network — are usually what makes a call slow, so we surface the token
// counts and throughput (tok/s) next to the wall-clock. Fields default to 0 when
// the LiteLLM proxy omits usage so this never throws on the hot path.
export function logLlm(
  label: string,
  ms: number,
  usage: LanguageModelUsage,
  finishReason: FinishReason,
) {
  const input = usage?.inputTokens ?? 0;
  const output = usage?.outputTokens ?? 0;
  const reasoning = usage?.outputTokenDetails?.reasoningTokens ?? 0;
  const cached = usage?.inputTokenDetails?.cacheReadTokens ?? 0;
  const tps = output && ms ? Math.round((output * 1000) / ms) : 0;
  console.info(
    `[llm:${label}] ${ms}ms · ` +
      `in ${input}${cached ? ` (${cached} cached)` : ''} · ` +
      `out ${output}${reasoning ? ` (${reasoning} reasoning)` : ''} · ` +
      `${tps} tok/s · ${finishReason ?? '?'} · ${env.litellmModel()}`,
  );
}
