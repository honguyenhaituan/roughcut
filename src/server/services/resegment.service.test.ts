import { describe, it, expect, vi } from 'vitest';
import { validStarts, buildSegments, segmentAtoms } from './resegment.service';
import type { Atom } from './parse.service';

const atoms = (
  texts: string[],
  fileName = 'n.txt',
  kind: 'prose' | 'heading' = 'prose',
  para = 0,
): Atom[] => texts.map((text) => ({ text, fileName, kind, para }));

describe('validStarts', () => {
  it('accepts fine boundaries that clear the floor', () => {
    // n=5, floorK=8 → need ceil(5/8)=1 segment. starts [0,2,3] → 3 segments. OK.
    expect(validStarts([0, 2, 3], 5)).toBe(true);
  });
  it('allows generous same-idea merging under the looser default floor', () => {
    // n=16, floorK=8 → need ceil(16/8)=2. starts [0,8] → 2 segments. OK.
    expect(validStarts([0, 8], 16)).toBe(true);
  });
  it('rejects a degenerate collapse below the floor', () => {
    // n=20, floorK=8 → need ceil(20/8)=3. starts [0,5] → 2 segments. Reject.
    expect(validStarts([0, 5], 20)).toBe(false);
  });
  it('rejects a single all-in-one segment (empty starts)', () => {
    // n=5 → 0 segments from [] < ceil(5/8)=1. Reject.
    expect(validStarts([], 5)).toBe(false);
  });
  it('rejects an out-of-range index', () => {
    expect(validStarts([0, 5], 5)).toBe(false);
  });
  it('rejects non-integer indices', () => {
    expect(validStarts([0, 1.5], 5)).toBe(false);
  });
  it('honors a custom floorK', () => {
    // n=10, floorK=10 → need ceil(10/10)=1 segment. starts [0] → 1 segment. OK.
    expect(validStarts([0], 10, 10)).toBe(true);
  });
});

describe('buildSegments', () => {
  it('groups atoms by start boundaries, joining verbatim with sequential ids', () => {
    expect(buildSegments(atoms(['A.', 'B.', 'C.', 'D.']), [0, 2])).toEqual([
      { id: 'S1', text: 'A. B.', fileName: 'n.txt', kind: 'prose' },
      { id: 'S2', text: 'C. D.', fileName: 'n.txt', kind: 'prose' },
    ]);
  });
});

describe('segmentAtoms', () => {
  it('uses AI boundaries to group adjacent atoms, keeping every atom verbatim and in order', async () => {
    // n=3, floorK=3 → need ceil(3/3)=1 segment. starts [0,2] → 2 segments. Clears floor.
    const grouper = vi.fn(async () => [0, 2]);
    const segs = await segmentAtoms(atoms(['A.', 'B.', 'C.']), grouper);
    expect(segs).toEqual([
      { id: 'S1', text: 'A. B.', fileName: 'n.txt', kind: 'prose' },
      { id: 'S2', text: 'C.', fileName: 'n.txt', kind: 'prose' },
    ]);
    expect(grouper).toHaveBeenCalledOnce();
  });

  it('excludes heading atoms from the citable segment pool', async () => {
    const mixed: Atom[] = [
      { text: 'Why Yunnan?', fileName: 'n.txt', kind: 'heading', para: 0 },
      { text: 'It is high.', fileName: 'n.txt', kind: 'prose', para: 0 },
      { text: 'It is cold.', fileName: 'n.txt', kind: 'prose', para: 0 },
    ];
    // grouper sees only the 2 prose atoms; per-atom candidate is [0,1].
    const grouper = vi.fn(async (a: Atom[]) => a.map((_, i) => i));
    const segs = await segmentAtoms(mixed, grouper);
    expect(grouper).toHaveBeenCalledWith([
      { text: 'It is high.', fileName: 'n.txt', kind: 'prose', para: 0 },
      { text: 'It is cold.', fileName: 'n.txt', kind: 'prose', para: 0 },
    ]);
    expect(segs).toEqual([
      { id: 'S1', text: 'It is high.', fileName: 'n.txt', kind: 'prose' },
      { id: 'S2', text: 'It is cold.', fileName: 'n.txt', kind: 'prose' },
    ]);
  });

  it('never groups atoms from different files even if the AI asks', async () => {
    const multi: Atom[] = [
      { text: 'A.', fileName: 'a.txt', kind: 'prose', para: 0 },
      { text: 'B.', fileName: 'b.txt', kind: 'prose', para: 0 },
    ];
    const grouper = vi.fn(async () => [0]); // AI wants one segment spanning both files
    const segs = await segmentAtoms(multi, grouper);
    expect(segs).toEqual([
      { id: 'S1', text: 'A.', fileName: 'a.txt', kind: 'prose' },
      { id: 'S2', text: 'B.', fileName: 'b.txt', kind: 'prose' },
    ]);
  });

  it('falls back to per-atom segments when the AI throws', async () => {
    const grouper = vi.fn(async () => {
      throw new Error('llm down');
    });
    const segs = await segmentAtoms(atoms(['A.', 'B.', 'C.']), grouper);
    expect(segs).toEqual([
      { id: 'S1', text: 'A.', fileName: 'n.txt', kind: 'prose' },
      { id: 'S2', text: 'B.', fileName: 'n.txt', kind: 'prose' },
      { id: 'S3', text: 'C.', fileName: 'n.txt', kind: 'prose' },
    ]);
  });

  it('falls back to per-atom segments when the AI returns out-of-range indices', async () => {
    const grouper = vi.fn(async () => [0, 99]);
    const segs = await segmentAtoms(atoms(['A.', 'B.']), grouper);
    expect(segs).toEqual([
      { id: 'S1', text: 'A.', fileName: 'n.txt', kind: 'prose' },
      { id: 'S2', text: 'B.', fileName: 'n.txt', kind: 'prose' },
    ]);
  });

  it('falls back to per-atom segments when AI boundaries violate the granularity floor', async () => {
    // n=9, floorK=8 → need ceil(9/8)=2. starts [0] → 1 segment → violation → per-atom (9 segments).
    const grouper = vi.fn(async () => [0]);
    const segs = await segmentAtoms(
      atoms(['a.', 'b.', 'c.', 'd.', 'e.', 'f.', 'g.', 'h.', 'i.']),
      grouper,
    );
    expect(segs).toHaveLength(9);
    expect(segs[0]).toEqual({
      id: 'S1',
      text: 'a.',
      fileName: 'n.txt',
      kind: 'prose',
    });
    expect(segs[8]).toEqual({
      id: 'S9',
      text: 'i.',
      fileName: 'n.txt',
      kind: 'prose',
    });
  });

  it('returns no segments when there are no prose atoms', async () => {
    const grouper = vi.fn();
    const headingsOnly: Atom[] = [
      { text: 'Intro', fileName: 'n.txt', kind: 'heading', para: 0 },
    ];
    const segs = await segmentAtoms(headingsOnly, grouper);
    expect(segs).toEqual([]);
    expect(grouper).not.toHaveBeenCalled();
  });
});
