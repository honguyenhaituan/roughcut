import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC = resolve(process.cwd(), 'src');

// Exact substrings that must be fully removed by the redesign.
const FORBIDDEN_SUBSTRING = [
  'MAX_POOL_CHARS',
  'groupAtoms',
  'segmentSources',
  'llmGrouper',
  'draftOutputSchema',
  'DraftOutput',
  'draftSection',
  'classify',
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe('dead-code guard: removed symbols stay removed', () => {
  const files = walk(SRC);

  it.each(FORBIDDEN_SUBSTRING)(
    'has zero occurrences of "%s" in src',
    (term) => {
      const hits = files.filter((f) => readFileSync(f, 'utf8').includes(term));
      expect(hits, `"${term}" still present in:\n${hits.join('\n')}`).toEqual(
        [],
      );
    },
  );
});
