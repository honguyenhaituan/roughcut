import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';

export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { sectionId, subsectionId } = await req.json().catch(() => ({}));
  if (!sectionId)
    return NextResponse.json({ error: 'Missing sectionId' }, { status: 400 });
  try {
    const updated = await articleService.regenerateSection(
      (await params).id,
      user.userId,
      sectionId,
      subsectionId,
    );
    return NextResponse.json(updated);
  } catch (e) {
    const msg = (e as Error).message;
    const status =
      msg === 'NOT_FOUND' ||
      msg === 'SECTION_NOT_FOUND' ||
      msg === 'SUBSECTION_NOT_FOUND'
        ? 404
        : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
