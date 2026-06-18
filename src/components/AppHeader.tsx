import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface Props {
  /** Content rendered on the right (user menu, save state, actions). */
  right?: ReactNode;
  /** Show a "Back to library" link before the wordmark. */
  back?: boolean;
  /** Widen the inner container to match the article workspace. */
  wide?: boolean;
  /** Current article title, shown after the wordmark for context. */
  title?: string;
}

export function AppHeader({ right, back, wide, title }: Props) {
  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/85 backdrop-blur">
      <div
        className={`mx-auto flex items-center justify-between gap-4 px-6 py-3 ${
          wide ? 'max-w-6xl' : 'max-w-5xl'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {back && (
            <Link
              href="/"
              className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
            >
              <Icon name="arrow-left" size={16} />
              <span className="hidden sm:inline">Library</span>
            </Link>
          )}
          <Link
            href="/"
            className="shrink-0 text-sm font-semibold tracking-tight text-zinc-900"
          >
            Article Studio
          </Link>
          {title && (
            <>
              <span className="text-zinc-300" aria-hidden>
                /
              </span>
              <span className="hidden min-w-0 truncate text-sm text-zinc-500 md:block">
                {title}
              </span>
            </>
          )}
        </div>
        {right && <div className="flex items-center gap-3">{right}</div>}
      </div>
    </header>
  );
}
