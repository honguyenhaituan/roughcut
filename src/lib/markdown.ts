import type {
  ArticleContent,
  Media,
} from '@/server/validations/article.schema';

function imageSrc(media: Media[], id: string | null): string | null {
  if (!id) return null;
  return media.find((m) => m.id === id)?.src ?? null;
}

export function articleToMarkdown(article: {
  title: string;
  content: ArticleContent;
  media?: Media[];
}): string {
  const c = article.content;
  const media = article.media ?? [];
  const out: string[] = [`# ${article.title}`, ''];

  const hero = imageSrc(media, c.heroImageId);
  if (hero) out.push(`![${article.title}](${hero})`, '');

  if (c.hookSubtitle?.text) out.push(`*${c.hookSubtitle.text}*`, '');
  if (c.intro?.text) out.push(c.intro.text, '');

  for (const s of c.sections) {
    out.push(`## ${s.heading}`, '');
    const img = imageSrc(media, s.imageId);
    if (img) out.push(`![${s.heading}](${img})`, '');
    const lead = s.body
      .map((cl) => cl.text.trim())
      .filter(Boolean)
      .join('\n\n');
    if (lead) out.push(lead, '');
    for (const sub of s.subsections ?? []) {
      out.push(`### ${sub.heading}`, '');
      const subImg = imageSrc(media, sub.imageId ?? null);
      if (subImg) out.push(`![${sub.heading}](${subImg})`, '');
      const subBody = sub.body
        .map((cl) => cl.text.trim())
        .filter(Boolean)
        .join('\n\n');
      if (subBody) out.push(subBody, '');
      if (sub.tips?.length) {
        for (const t of sub.tips) out.push(`- ${t.text}`);
        out.push('');
      }
    }
  }

  const list = (title: string, items: { text: string }[]) => {
    if (!items.length) return;
    out.push(`## ${title}`, '');
    for (const i of items) out.push(`- ${i.text}`);
    out.push('');
  };

  if (c.keyFacts.length) {
    out.push('## Key facts', '');
    for (const k of c.keyFacts) out.push(`- **${k.label}:** ${k.value}`);
    out.push('');
  }

  list('Best for', c.bestFor);
  list('Not for', c.notFor);

  if (c.ethicsSafety.length) {
    out.push('## Ethics & safety', '');
    for (const e of c.ethicsSafety)
      out.push(
        `- ${e.text}${e.needsExternalSource ? ' _(needs external source)_' : ''}`,
      );
    out.push('');
  }

  list('Top tips', c.topTips);

  if (c.faq.length) {
    out.push('## FAQ', '');
    for (const f of c.faq) out.push(`**${f.q}**`, '', f.a.text, '');
  }

  return out.join('\n').trim() + '\n';
}
