import { NextRequest, NextResponse } from 'next/server';
import { start } from 'workflow/api';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { jobService } from '@/server/services/job.service';
import { draftWorkflow } from '@/workflows/draft.workflow';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { sectionIds } = await req.json().catch(() => ({}));
  try {
    const { id } = await params;
    const { jobId, leaves } = await articleService.beginDraft(
      id,
      user.userId,
      sectionIds,
    );
    const run = await start(draftWorkflow, [id, jobId, leaves]);
    await jobService.setRunId(jobId, run.runId);
    return NextResponse.json({ id });
  } catch (e) {
    const msg = (e as Error).message;
    const status =
      msg === 'NOT_FOUND' ? 404 : msg === 'JOB_ALREADY_ACTIVE' ? 409 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
