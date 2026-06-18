// Greedy capture of the per-call reasoning tokens from logLlm() output.
// Format produced by src/server/llm/client.ts:
//   [llm:<label>] <ms>ms · in <n> · out <n> (<r> reasoning) · <tps> tok/s · <reason> · <model>
// A line WITHOUT a "(<r> reasoning)" clause means 0 reasoning tokens.
const REASONING = /\[llm:([^\]]+)\][\s\S]*?\((\d+) reasoning\)/g;
const LABEL = /\[llm:([^\]]+)\]/g;

export type ReasoningEntry = { label: string; reasoning: number };

export function parseReasoning(buf: string): ReasoningEntry[] {
  // First pass: every [llm:label] line, defaulting reasoning to 0 (missing => 0).
  const byLine = new Map<string, number>();
  for (const line of buf.split('\n')) {
    LABEL.lastIndex = 0;
    const m = LABEL.exec(line);
    if (!m) continue;
    REASONING.lastIndex = 0;
    const r = REASONING.exec(line);
    byLine.set(`${line}`, r ? Number(r[2]) : 0);
    // Store keyed on the line so order is preserved below.
  }
  // Re-walk in original order so the result array matches log order.
  const out: ReasoningEntry[] = [];
  for (const line of buf.split('\n')) {
    LABEL.lastIndex = 0;
    const m = LABEL.exec(line);
    if (!m) continue;
    out.push({ label: m[1], reasoning: byLine.get(line) ?? 0 });
  }
  return out;
}

// The step "prefix" is the part of the label before the first colon
// (e.g. "draft:Food" -> "draft"), so per-subsection draft calls collapse
// to one budget. Returns the WORST (max) reasoning seen per step.
export function maxReasoningByStep(buf: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { label, reasoning } of parseReasoning(buf)) {
    const step = label.split(':')[0];
    out[step] = Math.max(out[step] ?? 0, reasoning);
  }
  return out;
}
