import Image from 'next/image';
import type { ArticleContent, Media } from '@/types';
import { contentStats, readingMinutes } from '@/lib/article-content';

interface Props {
  title: string;
  content: ArticleContent;
  media: Media[];
  /** Public-page byline data; omitted in the in-app preview. */
  meta?: { publishedAt?: string | null; articleType?: string };
}

function imageSrc(media: Media[], id: string | null): string | null {
  if (!id) return null;
  return media.find((m) => m.id === id)?.src ?? null;
}

function formatType(t?: string): string | null {
  if (!t) return null;
  const s = t.replace(/_/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : null;
}

function formatDate(iso?: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

const HEADING =
  'mb-3 text-sm font-semibold tracking-wide text-zinc-500 uppercase';

export function ArticleReader({ title, content, media, meta }: Props) {
  const hero = imageSrc(media, content.heroImageId);
  const minutes = readingMinutes(contentStats(content).words);
  const typeLabel = formatType(meta?.articleType);
  const dateLabel = formatDate(meta?.publishedAt);
  // Sections with a heading become a table of contents when there are 2+.
  const tocSections = content.sections.filter((s) => s.heading.trim());

  const byline = [
    typeLabel,
    dateLabel,
    minutes > 0 ? `${minutes} min read` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <article className="mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
        {title}
      </h1>

      {byline && <p className="mt-2 text-sm text-zinc-500">{byline}</p>}

      {hero && (
        <Image
          src={hero}
          alt=""
          width={0}
          height={0}
          sizes="(max-width: 672px) 100vw, 672px"
          className="mt-6 h-auto w-full rounded-xl"
        />
      )}

      {content.hookSubtitle.text && (
        <p className="mt-3 text-lg text-zinc-600">
          {content.hookSubtitle.text}
        </p>
      )}

      {content.intro.text && (
        <p className="mt-6 text-base leading-relaxed text-zinc-800">
          {content.intro.text}
        </p>
      )}

      {tocSections.length >= 2 && (
        <nav
          aria-label="Contents"
          className="mt-8 rounded-xl border border-zinc-200 bg-zinc-50 px-5 py-4"
        >
          <p className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
            Contents
          </p>
          <ol className="space-y-1.5">
            {tocSections.map((s, i) => (
              <li key={s.id} className="text-sm">
                <a
                  href={`#s-${s.id}`}
                  className="text-zinc-600 transition hover:text-zinc-900 hover:underline"
                >
                  {i + 1}. {s.heading}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {content.sections.map((s) => {
        const img = imageSrc(media, s.imageId);
        const lead = s.body.filter((c) => c.text.trim());
        return (
          <section key={s.id} className="mt-10">
            <h2
              id={`s-${s.id}`}
              className="mb-3 scroll-mt-20 text-xl font-semibold text-zinc-900"
            >
              {s.heading}
            </h2>
            {img && (
              <Image
                src={img}
                alt=""
                width={0}
                height={0}
                sizes="(max-width: 672px) 100vw, 672px"
                className="mb-4 h-auto w-full rounded-xl"
              />
            )}
            {lead.map((c) => (
              <p
                key={c.id}
                className="mt-3 text-base leading-relaxed text-zinc-800 first:mt-0"
              >
                {c.text}
              </p>
            ))}
            {(s.subsections ?? []).map((sub) => {
              const subImg = imageSrc(media, sub.imageId ?? null);
              const subBody = sub.body.filter((c) => c.text.trim());
              return (
                <div key={sub.id} className="mt-6">
                  <h3 className="mb-2 text-lg font-semibold text-zinc-900">
                    {sub.heading}
                  </h3>
                  {subImg && (
                    <Image
                      src={subImg}
                      alt=""
                      width={0}
                      height={0}
                      sizes="(max-width: 672px) 100vw, 672px"
                      className="mb-4 h-auto w-full rounded-xl"
                    />
                  )}
                  {subBody.map((c) => (
                    <p
                      key={c.id}
                      className="mt-3 text-base leading-relaxed text-zinc-800 first:mt-0"
                    >
                      {c.text}
                    </p>
                  ))}
                  {sub.tips && sub.tips.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {sub.tips.map((t) => (
                        <li key={t.id} className="text-sm text-zinc-700">
                          {t.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}

      {content.keyFacts.length > 0 && (
        <section className="mt-10">
          <h2 className={HEADING}>Key facts</h2>
          <dl className="space-y-2">
            {content.keyFacts.map((kf) => (
              <div key={kf.id} className="flex gap-2 text-sm">
                <dt className="shrink-0 font-medium text-zinc-600">
                  {kf.label}:
                </dt>
                <dd className="text-zinc-800">{kf.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {(content.bestFor.length > 0 || content.notFor.length > 0) && (
        <section className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2">
          {content.bestFor.length > 0 && (
            <div>
              <h2 className={HEADING}>Best for</h2>
              <ul className="space-y-1.5">
                {content.bestFor.map((c) => (
                  <li key={c.id} className="text-sm text-zinc-800">
                    {c.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {content.notFor.length > 0 && (
            <div>
              <h2 className={HEADING}>Not for</h2>
              <ul className="space-y-1.5">
                {content.notFor.map((c) => (
                  <li key={c.id} className="text-sm text-zinc-800">
                    {c.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {content.ethicsSafety.length > 0 && (
        <section className="mt-10">
          <h2 className={HEADING}>Ethics &amp; safety</h2>
          <ul className="space-y-2">
            {content.ethicsSafety.map((c) => (
              <li key={c.id} className="text-sm text-zinc-800">
                {c.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      {content.topTips.length > 0 && (
        <section className="mt-10">
          <h2 className={HEADING}>Top tips</h2>
          <ul className="space-y-2">
            {content.topTips.map((c) => (
              <li key={c.id} className="text-sm text-zinc-800">
                {c.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      {content.faq.length > 0 && (
        <section className="mt-10">
          <h2 className={HEADING}>FAQ</h2>
          <dl className="space-y-4">
            {content.faq.map((f) => (
              <div key={f.id}>
                <dt className="mb-1 font-medium text-zinc-700">{f.q}</dt>
                <dd className="text-sm text-zinc-800">{f.a.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}
