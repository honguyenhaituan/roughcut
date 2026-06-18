import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth';
import { jobService } from '@/server/services/job.service';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  const job = await jobService.latest(id, user.userId);
  return NextResponse.json(job);
}
