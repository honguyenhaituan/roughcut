import {
  segmentStep,
  planStep,
  metadataStep,
  completePlan,
  failPlan,
} from './plan.steps';

export async function planWorkflow(articleId: string, jobId: string) {
  'use workflow';
  try {
    await segmentStep(articleId, jobId);
    await planStep(articleId, jobId);
    await metadataStep(articleId, jobId);
    await completePlan(articleId, jobId);
  } catch (err) {
    await failPlan(jobId, (err as Error).message ?? 'Planning failed');
    throw err;
  }
}
