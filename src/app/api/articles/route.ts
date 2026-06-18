import { NextRequest, NextResponse } from 'next/server';
import { start } from 'workflow/api';
import { getSessionUser } from '@/server/auth';
import { articleService } from '@/server/services/article.service';
import { jobService } from '@/server/services/job.service';
import { planWorkflow } from '@/workflows/plan.workflow';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const form = await req.formData();
  const files = form
    .getAll('files')
    .filter((f): f is File => typeof f !== 'string');
  if (!files.length)
    return NextResponse.json({ error: 'No files uploaded' }, { status: 400 });
  const buffers = await Promise.all(
    files.map(async (f) => ({
      name: f.name,
      mimeType: f.type,
      buffer: Buffer.from(await f.arrayBuffer()),
    })),
  );
  try {
    const { articleId, jobId, truncated, skipped } =
      await articleService.createShellFromFiles(user.userId, buffers);
    const run = await start(planWorkflow, [articleId, jobId]);
    await jobService.setRunId(jobId, run.runId);
    return NextResponse.json({ id: articleId, truncated, skipped });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 422 });
  }
}
