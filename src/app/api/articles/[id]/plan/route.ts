import { NextRequest, NextResponse } from 'next/server';
import { start } from 'workflow/api';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { jobService } from '@/server/services/job.service';
import { planWorkflow } from '@/workflows/plan.workflow';

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = await params;
    const { jobId } = await articleService.beginReplan(id, user.userId);
    const run = await start(planWorkflow, [id, jobId]);
    await jobService.setRunId(jobId, run.runId);
    return NextResponse.json({ id });
  } catch (e) {
    const msg = (e as Error).message;
    const status =
      msg === 'NOT_FOUND'
        ? 404
        : msg === 'JOB_ALREADY_ACTIVE' || msg === 'NO_RAW_SOURCES'
          ? 409
          : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
