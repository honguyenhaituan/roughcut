import { describe, it, expect } from 'vitest';
import {
  parseFiles,
  splitSegments,
  atomize,
  MAX_TOTAL_CHARS,
} from './parse.service';

const txt = (name: string, body: string) => ({
  name,
  buffer: Buffer.from(body),
  mimeType: 'text/plain',
});

describe('splitSegments', () => {
  it('splits on blank lines and tags fileName + sequential ids', () => {
    expect(splitSegments('Para one.\n\nPara two.', 'notes.txt', 0)).toEqual([
      { id: 'S1', text: 'Para one.', fileName: 'notes.txt' },
      { id: 'S2', text: 'Para two.', fileName: 'notes.txt' },
    ]);
  });
  it('continues ids across files via offset', () => {
    expect(splitSegments('Solo.', 'b.txt', 3)[0].id).toBe('S4');
  });
});

describe('atomize', () => {
  const a = (text: string, kind: 'prose' | 'heading' = 'prose', para = 0) => ({
    text,
    fileName: 'n.txt',
    kind,
    para,
  });

  it('splits a paragraph into per-sentence atoms, keeping terminal punctuation', () => {
    expect(atomize('Para one. Has two sentences.', 'n.txt')).toEqual([
      a('Para one.'),
      a('Has two sentences.'),
    ]);
  });

  it('does NOT split on the decimal point of a number', () => {
    expect(atomize('It cost 1.50 each. Cheap.', 'n.txt')).toEqual([
      a('It cost 1.50 each.'),
      a('Cheap.'),
    ]);
  });

  it('does NOT split a clock time like 10.30am', () => {
    expect(atomize('Meet at 10.30am sharp. Be early.', 'n.txt')).toEqual([
      a('Meet at 10.30am sharp.'),
      a('Be early.'),
    ]);
  });

  it('does NOT split on a title abbreviation like Dr.', () => {
    expect(atomize('Ask Dr. Liu about it. He knows.', 'n.txt')).toEqual([
      a('Ask Dr. Liu about it.'),
      a('He knows.'),
    ]);
  });

  it('does NOT split on common abbreviations (e.g., etc., No.)', () => {
    expect(
      atomize('Bring snacks, e.g. nuts and fruit. Avoid soda.', 'n.txt'),
    ).toEqual([a('Bring snacks, e.g. nuts and fruit.'), a('Avoid soda.')]);
  });

  it('treats each line as a boundary even without punctuation', () => {
    expect(atomize('- Eat at Joe\n- Visit the bay', 'b.txt')).toEqual([
      { text: '- Eat at Joe', fileName: 'b.txt', kind: 'prose', para: 0 },
      { text: '- Visit the bay', fileName: 'b.txt', kind: 'prose', para: 1 },
    ]);
  });

  it('tags a short Title-Case line with no terminator as a heading', () => {
    expect(atomize('Why Yunnan?\nIt is gorgeous.', 'n.txt')).toEqual([
      a('Why Yunnan?', 'heading', 0),
      a('It is gorgeous.', 'prose', 1),
    ]);
  });

  it('tags a short heading line as heading', () => {
    expect(atomize('Getting There\nFly into Lijiang.', 'n.txt')).toEqual([
      a('Getting There', 'heading', 0),
      a('Fly into Lijiang.', 'prose', 1),
    ]);
  });

  it('does NOT treat a normal sentence-ending line as a heading', () => {
    expect(atomize('We drove all day.', 'n.txt')).toEqual([
      a('We drove all day.'),
    ]);
  });

  it('ignores blank lines and surrounding whitespace', () => {
    expect(atomize('  First.  \n\n\n  Second.  ', 'n.txt')).toEqual([
      a('First.', 'prose', 0),
      a('Second.', 'prose', 1),
    ]);
  });

  it('returns nothing for empty or whitespace-only text', () => {
    expect(atomize('   \n\n  ', 'b.txt')).toEqual([]);
  });

  it('keeps an ellipsis-terminated fragment as one atom', () => {
    expect(atomize('Well… maybe not. Fine.', 'n.txt')).toEqual([
      a('Well… maybe not.'),
      a('Fine.'),
    ]);
  });

  it('keeps a URL with multiple dots and a query string as ONE atom', () => {
    expect(
      atomize(
        'Book via https://www.linden-centre.com/index.php?id=5 today. Done.',
        'n.txt',
      ),
    ).toEqual([
      a('Book via https://www.linden-centre.com/index.php?id=5 today.'),
      a('Done.'),
    ]);
  });

  it('splits the sentence period after a URL that ends a sentence', () => {
    expect(atomize('Visit https://x.com. Then book.', 'n.txt')).toEqual([
      a('Visit https://x.com.'),
      a('Then book.'),
    ]);
  });

  it('does NOT split inside an email address', () => {
    expect(atomize('Email a.b@c.com for info. Thanks.', 'n.txt')).toEqual([
      a('Email a.b@c.com for info.'),
      a('Thanks.'),
    ]);
  });

  it('does NOT split a numbered list marker like "5."', () => {
    expect(
      atomize('5. Rice terraces are best at dawn. Go early.', 'n.txt'),
    ).toEqual([a('5. Rice terraces are best at dawn.'), a('Go early.')]);
  });
});

describe('parseFiles', () => {
  it('rejects an empty file with a reason but keeps others', async () => {
    const r = await parseFiles([
      txt('empty.txt', '   '),
      txt('ok.txt', 'Hello there.'),
    ]);
    expect(r.skipped).toEqual([
      { name: 'empty.txt', reason: 'No text found in file' },
    ]);
    expect(r.segments).toHaveLength(1);
  });
  it('returns raw per-file sources for AI re-segmentation', async () => {
    const r = await parseFiles([txt('ok.txt', 'Hello there. Bye.')]);
    expect(r.sources).toEqual([
      { fileName: 'ok.txt', text: 'Hello there. Bye.' },
    ]);
  });
  it('does NOT truncate a normal large file under the abuse ceiling', async () => {
    const r = await parseFiles([txt('big.txt', 'x'.repeat(60_000))]);
    expect(r.truncated).toBe(false);
    expect(r.sources[0].text).toHaveLength(60_000);
  });

  it('truncates only when total exceeds the abuse ceiling, surfacing the flag', async () => {
    const r = await parseFiles([
      txt('huge.txt', 'x'.repeat(MAX_TOTAL_CHARS + 100)),
    ]);
    expect(r.truncated).toBe(true);
  });

  it('keeps every file when under the ceiling (no concat-by-order drop)', async () => {
    const r = await parseFiles([
      txt('a.txt', 'Alpha. Beta.'),
      txt('b.txt', 'Gamma. Delta.'),
    ]);
    expect(r.sources.map((s) => s.fileName)).toEqual(['a.txt', 'b.txt']);
    expect(r.sources[1].text).toBe('Gamma. Delta.');
  });
});
