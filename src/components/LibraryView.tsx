'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from './Icon';

export interface LibraryArticle {
  id: string;
  title: string;
  status: string;
  updatedAt: string;
  published: boolean;
  publicId: string | null;
}

type SortKey = 'recent' | 'title';

const STATUS_STYLES: Record<string, string> = {
  planning: 'bg-amber-100 text-amber-700',
  planned: 'bg-zinc-100 text-zinc-600',
  drafting: 'bg-amber-100 text-amber-700',
  ready: 'bg-green-100 text-green-700',
};
const STATUS_LABELS: Record<string, string> = {
  planning: 'Planning…',
  planned: 'Planned',
  drafting: 'Drafting…',
  ready: 'Ready',
};

function StatusBadge({ status }: { status: string }) {
  const working = status === 'planning' || status === 'drafting';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
        STATUS_STYLES[status] ?? 'bg-zinc-100 text-zinc-600'
      }`}
    >
      {working && (
        <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
      )}
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function LibraryView({ articles }: { articles: LibraryArticle[] }) {
  const router = useRouter();
  const [items, setItems] = useState(articles);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('recent');
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuId) return;
    const onDown = (e: PointerEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) setMenuId(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [menuId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? items.filter((a) => (a.title || 'Untitled').toLowerCase().includes(q))
      : items;
    const sorted = [...filtered];
    if (sort === 'title') {
      sorted.sort((a, b) =>
        (a.title || 'Untitled').localeCompare(b.title || 'Untitled'),
      );
    } else {
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return sorted;
  }, [items, query, sort]);

  const rename = async (id: string, title: string) => {
    setItems((prev) => prev.map((a) => (a.id === id ? { ...a, title } : a)));
    setRenamingId(null);
    await fetch(`/api/articles/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }).catch(() => {});
  };

  const remove = async (id: string) => {
    setItems((prev) => prev.filter((a) => a.id !== id));
    setConfirmId(null);
    setMenuId(null);
    await fetch(`/api/articles/${id}`, { method: 'DELETE' }).catch(() => {});
    // Re-sync the server-rendered article count in the page header.
    router.refresh();
  };

  const copyPublic = async (publicId: string, id: string) => {
    await navigator.clipboard.writeText(
      `${window.location.origin}/p/${publicId}`,
    );
    setCopiedId(id);
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
  };

  if (articles.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white px-8 py-16 text-center">
        <p className="text-lg font-medium text-zinc-800">No articles yet</p>
        <p className="mt-2 text-sm text-zinc-500">
          Upload your rough notes to draft your first article.
        </p>
        <Link
          href="/new"
          className="mt-6 inline-block rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700"
        >
          New article
        </Link>
      </div>
    );
  }

  return (
    <div ref={menuWrapRef}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search articles…"
          aria-label="Search articles"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-900 outline-none focus:border-zinc-400"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          aria-label="Sort articles"
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-600 outline-none focus:border-zinc-400"
        >
          <option value="recent">Recently updated</option>
          <option value="title">Title (A–Z)</option>
        </select>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-zinc-200 bg-white px-6 py-10 text-center text-sm text-zinc-500">
          No articles match “{query}”.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((a) => (
            <div
              key={a.id}
              className="group relative flex min-h-32 flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 transition-all hover:border-zinc-300 hover:shadow-md"
            >
              {renamingId === a.id ? (
                <input
                  autoFocus
                  defaultValue={a.title}
                  aria-label="Article title"
                  onBlur={(e) => rename(a.id, e.currentTarget.value.trim())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                  className="relative z-10 mb-4 w-full rounded border border-zinc-300 px-2 py-1 text-sm font-medium text-zinc-900 outline-none focus:border-zinc-400"
                />
              ) : (
                <>
                  <Link
                    href={`/articles/${a.id}`}
                    aria-label={`Open ${a.title || 'Untitled'}`}
                    className="absolute inset-0 rounded-xl"
                  />
                  <p className="relative z-10 mb-4 line-clamp-3 pr-7 text-sm leading-relaxed font-medium text-zinc-900">
                    {a.title || 'Untitled'}
                  </p>
                </>
              )}

              <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <StatusBadge status={a.status} />
                  {a.published && a.publicId && (
                    <button
                      type="button"
                      onClick={() => copyPublic(a.publicId!, a.id)}
                      title="Copy public link"
                      className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 transition hover:bg-green-100"
                    >
                      <span className="size-1.5 rounded-full bg-green-500" />
                      {copiedId === a.id ? 'Copied' : 'Public'}
                    </button>
                  )}
                </div>
                <span className="text-xs text-zinc-400">
                  {new Date(a.updatedAt).toLocaleDateString()}
                </span>
              </div>

              {/* Kebab menu */}
              <div className="absolute top-3 right-3 z-20">
                <button
                  type="button"
                  aria-label="Article actions"
                  aria-haspopup="menu"
                  onClick={() => setMenuId(menuId === a.id ? null : a.id)}
                  className="rounded p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <Icon name="ellipsis" size={16} />
                </button>
                {menuId === a.id && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1 w-36 overflow-hidden rounded-lg border border-zinc-200 bg-white py-1 shadow-lg"
                  >
                    {a.published && a.publicId && (
                      <a
                        href={`/p/${a.publicId}`}
                        target="_blank"
                        rel="noreferrer"
                        role="menuitem"
                        className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-50"
                      >
                        Open public page <Icon name="external-link" size={12} />
                      </a>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setRenamingId(a.id);
                        setMenuId(null);
                      }}
                      className="block w-full px-3 py-1.5 text-left text-sm text-zinc-600 hover:bg-zinc-50"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setConfirmId(a.id);
                        setMenuId(null);
                      }}
                      className="block w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>

              {confirmId === a.id && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 rounded-xl bg-white/95 p-4 text-center">
                  <p className="text-sm text-zinc-700">
                    Delete “{a.title || 'Untitled'}”? This can&apos;t be undone.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      className="rounded-md px-3 py-1.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(a.id)}
                      className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-red-700"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
