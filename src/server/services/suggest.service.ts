import 'server-only';
import { generateObject } from 'ai';
import { model, logLlm, callOpts } from '@/server/llm/client';
import { SUGGEST_SYSTEM, suggestUser } from '@/server/llm/prompts';
import {
  suggestOutputSchema,
  type Segment,
} from '@/server/validations/article.schema';

export interface Suggestion {
  id: string;
  relevance: 'strong' | 'maybe';
}

// Injectable so the validation/dedupe/fallback logic is testable without an LLM.
export type SuggestRanker = (args: {
  heading: string;
  intent: string;
  segments: { id: string; text: string }[];
}) => Promise<Suggestion[]>;

const defaultRanker: SuggestRanker = async (args) => {
  const started = Date.now();
  const { object, usage, finishReason } = await generateObject({
    model: model(),
    schema: suggestOutputSchema,
    system: SUGGEST_SYSTEM,
    prompt: suggestUser(args),
    maxRetries: 1,
    ...callOpts('low'),
  });
  logLlm(
    `suggest:${args.segments.length}segs`,
    Date.now() - started,
    usage,
    finishReason,
  );
  return object.suggestions;
};

// Ranks the article's segments by relevance to a (possibly newly edited) section
// heading/intent. Returns only ids that exist in the pool, ranking order kept and
// deduped; on any LLM error returns [] (the client keyword filter still works).
export async function suggestRelatedSegments(
  args: { heading: string; intent: string; segments: Segment[] },
  ranker: SuggestRanker = defaultRanker,
): Promise<Suggestion[]> {
  const heading = args.heading.trim();
  if (!heading || args.segments.length === 0) return [];
  const pool = new Set(args.segments.map((s) => s.id));
  try {
    const raw = await ranker({
      heading,
      intent: args.intent ?? '',
      segments: args.segments.map((s) => ({ id: s.id, text: s.text })),
    });
    const seen = new Set<string>();
    const out: Suggestion[] = [];
    for (const sug of raw) {
      if (pool.has(sug.id) && !seen.has(sug.id)) {
        seen.add(sug.id);
        out.push(sug);
      }
    }
    return out;
  } catch {
    return [];
  }
}
