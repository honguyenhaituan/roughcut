import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { AppHeader } from '@/components/AppHeader';
import { LibraryView } from '@/components/LibraryView';
import { logout } from './login/actions';

export default async function LibraryPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');

  const articles = await articleService.list(user.userId);

  return (
    <div className="min-h-screen bg-zinc-50">
      <AppHeader
        right={
          <>
            <span className="hidden text-sm text-zinc-500 sm:block">
              {user.email}
            </span>
            <form action={logout}>
              <button
                type="submit"
                className="rounded-md px-3 py-1.5 text-sm text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
              >
                Log out
              </button>
            </form>
          </>
        }
      />

      {/* Main content */}
      <main className="mx-auto max-w-5xl px-6 py-10">
        {/* Page title + New article action */}
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Your articles
            </h1>
            <p className="mt-1 text-sm text-zinc-500">
              {articles.length === 0
                ? 'Turn rough travel notes into grounded articles.'
                : `${articles.length} article${articles.length !== 1 ? 's' : ''}`}
            </p>
          </div>
          <Link
            href="/new"
            className="shrink-0 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-700"
          >
            New article
          </Link>
        </div>

        <LibraryView
          articles={articles.map((a) => ({
            id: a.id,
            title: a.title,
            status: a.status,
            updatedAt:
              a.updatedAt instanceof Date
                ? a.updatedAt.toISOString()
                : String(a.updatedAt),
            published: a.published,
            publicId: a.publicId,
          }))}
        />
      </main>
    </div>
  );
}
