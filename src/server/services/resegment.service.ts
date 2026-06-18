import 'server-only';
import { generateObject } from 'ai';
import { model, logLlm, callOpts } from '@/server/llm/client';
import {
  resegmentOutputSchema,
  type Segment,
} from '@/server/validations/article.schema';
import { RESEGMENT_SYSTEM, resegmentUser } from '@/server/llm/prompts';
import { type Atom } from './parse.service';

// Returns the atom indices where each new segment begins. Injectable so the
// reconstruction/validation/fallback logic can be tested without an LLM call.
export type Grouper = (atoms: Atom[]) => Promise<number[]>;

// `starts` must be in-range non-negative integers. The granularity floor rejects
// boundaries so coarse that fewer than ceil(n / floorK) segments would result.
// With floorK=8 this only catches a degenerate collapse into 1–2 blobs — it does
// NOT drive merging (the prompt does); legitimate same-idea grouping clears it.
export function validStarts(starts: number[], n: number, floorK = 8): boolean {
  if (!Array.isArray(starts)) return false;
  if (!starts.every((s) => Number.isInteger(s) && s >= 0 && s < n))
    return false;
  const segmentCount = new Set(starts).size;
  return segmentCount >= Math.ceil(n / floorK);
}

// Reconstructs segments by concatenating the VERBATIM text of grouped atoms —
// the AI only chose boundaries, never the words. `starts` must be sorted and
// include 0 (guaranteed by the caller, which unions in the file boundaries).
export function buildSegments(atoms: Atom[], starts: number[]): Segment[] {
  return starts.map((start, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] : atoms.length;
    const group = atoms.slice(start, end);
    return {
      id: `S${i + 1}`,
      text: group.map((a) => a.text).join(' '),
      fileName: group[0].fileName,
      kind: 'prose',
    };
  });
}

function fileBoundaryStarts(atoms: Atom[]): number[] {
  const starts: number[] = [];
  for (let i = 0; i < atoms.length; i++) {
    if (i === 0 || atoms[i].fileName !== atoms[i - 1].fileName) starts.push(i);
  }
  return starts;
}

const defaultGrouper: Grouper = async (atoms) => {
  const started = Date.now();
  const { object, usage, finishReason } = await generateObject({
    model: model(),
    schema: resegmentOutputSchema,
    system: RESEGMENT_SYSTEM,
    prompt: resegmentUser(atoms),
    maxRetries: 1,
    ...callOpts('low'),
  });
  logLlm(
    `group:${atoms.length}atoms`,
    Date.now() - started,
    usage,
    finishReason,
  );
  return object.segmentStarts;
};

// "Segmenting" stage. Deterministic candidate = one segment per PROSE atom
// (headings are structural hints only — never citable). The LLM then proposes
// coarser boundaries to repair atoms that were split mid-fact; if it throws,
// returns out-of-range indices, or violates the granularity floor, we keep the
// fine per-atom segments. The result is always verbatim and exhaustive.
export async function segmentAtoms(
  atoms: Atom[],
  grouper: Grouper = defaultGrouper,
): Promise<Segment[]> {
  const prose = atoms.filter((a) => a.kind !== 'heading');
  if (prose.length === 0) return [];

  const perAtom = prose.map((_, i) => i);
  try {
    const llmStarts = await grouper(prose);
    if (!validStarts(llmStarts, prose.length))
      return buildSegments(prose, perAtom);
    const starts = [
      ...new Set([...llmStarts, ...fileBoundaryStarts(prose)]),
    ].sort((a, b) => a - b);
    return buildSegments(prose, starts);
  } catch {
    return buildSegments(prose, perAtom);
  }
}
