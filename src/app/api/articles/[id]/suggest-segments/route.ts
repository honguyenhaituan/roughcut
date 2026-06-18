import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { suggestRelatedSegments } from '@/server/services/suggest.service';
import type { Segment } from '@/server/validations/article.schema';

const bodySchema = z.object({
  heading: z.string(),
  intent: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  const { id } = await params;
  try {
    const article = await articleService.get(id, user.userId);
    if (!article)
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const suggestions = await suggestRelatedSegments({
      heading: parsed.data.heading,
      intent: parsed.data.intent ?? '',
      segments: article.sourceSegments as Segment[],
    });
    return NextResponse.json({ suggestions });
  } catch {
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
