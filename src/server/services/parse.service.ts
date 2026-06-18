import 'server-only';
import mammoth from 'mammoth';
import type { Segment } from '@/server/validations/article.schema';

// Abuse ceiling only — NOT a quality cap. Applied once across the full corpus.
// When tripped we surface a real `truncated` flag (no silent drop). Full
// `rawSources` flow downstream; this never trims a normal multi-file upload.
export const MAX_TOTAL_CHARS = 500_000;
const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function splitSegments(
  text: string,
  fileName: string,
  offset: number,
): Segment[] {
  return text
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((t, i) => ({ id: `S${offset + i + 1}`, text: t, fileName }));
}

export type Atom = {
  text: string;
  fileName: string;
  kind: 'prose' | 'heading';
  para: number;
};

// Abbreviations and unit-like tokens whose trailing '.' must NOT end a sentence.
const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'st',
  'mt',
  'no',
  'vs',
  'etc',
  'inc',
  'ltd',
  'co',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'approx',
  'eg',
  'ie',
]);

// A line is a heading when it is short, has no sentence-ending punctuation
// (other than a trailing '?'), and is not a list item. Headings stay out of the
// citable pool but are kept as structural hints for the outline.
function isHeading(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 60) return false;
  if (/^[-*•\d]/.test(t)) return false; // list item / numbered line
  if (/[.!]$/.test(t)) return false; // ends like a sentence
  if (/[.!]\s/.test(t)) return false; // contains a mid-sentence terminator
  const words = t.split(/\s+/);
  if (words.length > 8) return false;
  return true;
}

// A URL or email span whose interior terminators ('.', '?', '!') must NOT end a
// sentence. We match greedily then trim trailing sentence punctuation, so a URL
// that ends a sentence ("…x.com.") still yields the final period as a boundary.
const URL_OR_EMAIL = /(?:https?:\/\/|www\.)\S+|[^\s@]+@[^\s@]+\.\S+/gi;

function protectedRanges(line: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const m of line.matchAll(URL_OR_EMAIL)) {
    const s = m.index ?? 0;
    let e = s + m[0].length;
    while (e > s && /[.!?…,;:)\]'"]/.test(line[e - 1])) e--;
    if (e > s) ranges.push([s, e]);
  }
  return ranges;
}

// Splits a single prose line into sentence atoms. A terminator ends a sentence
// only when it is followed by whitespace / end-of-line (after any closing quote
// or bracket) AND is not: inside a URL/email, a decimal/clock dot, a known
// abbreviation, or a leading list marker ("5.", "a)"). Verbatim — only
// boundaries are chosen, never the words.
function splitSentences(line: string): string[] {
  const out: string[] = [];
  const ranges = protectedRanges(line);
  const inProtected = (i: number) => ranges.some(([s, e]) => i >= s && i < e);
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') continue;
    if (inProtected(i)) continue;
    if (ch === '…') {
      const after = line.slice(i + 1).trimStart();
      if (after && /^[a-z\d]/.test(after)) continue;
    }
    if (ch === '.') {
      const prev = line[i - 1];
      const next = line[i + 1];
      if (/\d/.test(prev ?? '') && /[\dA-Za-z]/.test(next ?? '')) continue;
      if (
        /[a-zA-Z]/.test(prev ?? '') &&
        /[a-zA-Z]/.test(next ?? '') &&
        line[i + 2] === '.'
      )
        continue;
      const tokenBefore = (line.slice(start, i).match(/([\w.]+)$/)?.[1] ?? '')
        .toLowerCase()
        .replace(/\./g, '');
      if (ABBREVIATIONS.has(tokenBefore)) continue;
      // Leading list marker: the atom-so-far is exactly "5." / "a." / "a)".
      if (/^\s*(?:\d+|[A-Za-z])[.)]$/.test(line.slice(start, i + 1))) continue;
    }
    // Whitespace gate: a real sentence end is followed by whitespace or EOL,
    // allowing a run of closing quotes/brackets in between.
    let j = i + 1;
    while (j < line.length && /["'"')\]»]/.test(line[j])) j++;
    if (j < line.length && !/\s/.test(line[j])) continue;
    // Absorb a run of trailing terminators (e.g. "?!", "...").
    let end = i + 1;
    while (end < line.length && /[.!?…]/.test(line[end])) end++;
    const piece = line.slice(start, end).trim();
    if (piece) out.push(piece);
    start = end;
    i = end - 1;
  }
  const tail = line.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

// Finest verbatim unit for AI re-segmentation. Each line is a hard boundary;
// heading lines become `kind:'heading'` atoms (structural hints, not citable),
// every other line is split into sentence atoms via `splitSentences`. Verbatim:
// only boundaries are chosen, never the words.
export function atomize(text: string, fileName: string): Atom[] {
  return text.split(/\n+/).flatMap((line, para): Atom[] => {
    const trimmed = line.trim();
    if (!trimmed) return [];
    if (isHeading(trimmed)) {
      return [{ text: trimmed, fileName, kind: 'heading', para }];
    }
    return splitSentences(trimmed).map((t) => ({
      text: t,
      fileName,
      kind: 'prose',
      para,
    }));
  });
}

// Flatten multiple raw sources into a single Atom[] for the segmentation stage.
// Returns { atoms, truncated } where truncated is always false (truncation
// originates only in parseFiles — atomizeSources never drops atoms).
export function atomizeSources(sources: { fileName: string; text: string }[]): {
  atoms: Atom[];
  truncated: boolean;
} {
  return {
    atoms: sources.flatMap((s) => atomize(s.text, s.fileName)),
    truncated: false,
  };
}

type InputFile = { name: string; buffer: Buffer; mimeType: string };
type ExtractedImage = {
  buffer: Buffer;
  mimeType: string;
  sourceFileName: string;
};

async function readFile(
  file: InputFile,
): Promise<{ text: string; images: ExtractedImage[] }> {
  const ext = file.name.toLowerCase();
  if (ext.endsWith('.docx') || file.mimeType === DOCX) {
    const images: ExtractedImage[] = [];
    const { value } = await mammoth.extractRawText({ buffer: file.buffer });
    await mammoth.convertToHtml(
      { buffer: file.buffer },
      {
        convertImage: mammoth.images.imgElement(async (img) => {
          const buf = await img.readAsBuffer();
          images.push({
            buffer: buf,
            mimeType: img.contentType,
            sourceFileName: file.name,
          });
          // src is required by mammoth's ImageAttributes; unused since we store the buffer directly.
          return { src: '' };
        }),
      },
    );
    return { text: value, images };
  }
  if (ext.endsWith('.txt') || ext.endsWith('.md')) {
    return { text: file.buffer.toString('utf8'), images: [] };
  }
  throw new Error('UNSUPPORTED');
}

export async function parseFiles(files: InputFile[]) {
  const segments: Segment[] = [];
  const sources: { fileName: string; text: string }[] = [];
  const images: ExtractedImage[] = [];
  const skipped: { name: string; reason: string }[] = [];
  for (const file of files) {
    let parsed: { text: string; images: ExtractedImage[] };
    try {
      parsed = await readFile(file);
    } catch (e) {
      skipped.push({
        name: file.name,
        reason:
          (e as Error).message === 'UNSUPPORTED'
            ? 'Unsupported file type (use .docx, .txt, .md)'
            : 'Could not read file (corrupt or password-protected)',
      });
      continue;
    }
    if (!parsed.text.trim()) {
      skipped.push({ name: file.name, reason: 'No text found in file' });
      continue;
    }
    segments.push(...splitSegments(parsed.text, file.name, segments.length));
    sources.push({ fileName: file.name, text: parsed.text });
    images.push(...parsed.images);
  }
  // Per-file fairness: cap the WHOLE corpus once against the abuse ceiling, but
  // never let one early oversized file starve later files out by concat order.
  // Under the ceiling (the normal case) nothing is dropped and `truncated`
  // stays false.
  const totalChars = sources.reduce((n, s) => n + s.text.length, 0);
  const truncated = totalChars > MAX_TOTAL_CHARS;
  return { segments, sources, images, truncated, skipped };
}
