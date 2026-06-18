import { z } from 'zod';

export const provenanceEnum = z.enum(['sourced', 'ai_added', 'human']);
export const llmProvenance = z.enum(['sourced', 'ai_added']);
export const articleStatusEnum = z.enum([
  'planning',
  'planned',
  'drafting',
  'ready',
]);
export type ArticleStatus = z.infer<typeof articleStatusEnum>;

export const claimSchema = z.object({
  id: z.string(),
  text: z.string(),
  sourceSegmentIds: z.array(z.string()),
  provenance: provenanceEnum,
  verified: z.boolean(),
});
export type Claim = z.infer<typeof claimSchema>;

export const subsectionSchema = z.object({
  id: z.string(),
  heading: z.string(),
  intent: z.string().optional(),
  body: z.array(claimSchema),
  sourceSegmentIds: z.array(z.string()),
  imageId: z.string().nullable().optional(),
  tips: z.array(claimSchema).optional(),
  draftError: z.boolean().optional(),
});
export type Subsection = z.infer<typeof subsectionSchema>;

// Inline claim shape for LLM I/O (NOT persisted). Persisted claims add id +
// verified; the LLM only returns text + attribution + provenance.
const llmClaimShape = {
  text: z.string(),
  sourceSegmentIds: z.array(z.string()),
  provenance: llmProvenance,
};

export const planOutputSchema = z.object({
  isTravelExperience: z.boolean(),
  reason: z.string().nullable(),
  articleType: z.string(),
  purpose: z.string(),
  title: z.string(),
  narrativeArc: z.string(),
  hookSubtitle: z.object(llmClaimShape),
  intro: z.object(llmClaimShape),
  sections: z.array(
    z.object({
      heading: z.string(),
      intent: z.string(),
      subsections: z.array(
        z.object({
          heading: z.string(),
          intent: z.string(),
          sourceSegmentIds: z.array(z.string()),
        }),
      ),
    }),
  ),
  openQuestions: z.array(z.string()),
  unassignedSegments: z.array(z.string()),
});
export type PlanOutput = z.infer<typeof planOutputSchema>;

export const metadataOutputSchema = z.object({
  keyFacts: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      sourceSegmentIds: z.array(z.string()),
      provenance: llmProvenance,
    }),
  ),
  bestFor: z.array(z.object(llmClaimShape)),
  notFor: z.array(z.object(llmClaimShape)),
  ethicsSafety: z.array(
    z.object({ ...llmClaimShape, needsExternalSource: z.boolean() }),
  ),
  topTips: z.array(z.object(llmClaimShape)),
  faq: z.array(z.object({ q: z.string(), a: z.object(llmClaimShape) })),
});
export type MetadataOutput = z.infer<typeof metadataOutputSchema>;

export const draftProseSchema = z.object({
  paragraphs: z.array(z.string()),
});
export type DraftProse = z.infer<typeof draftProseSchema>;

export const attributionSchema = z.object({
  attributions: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      sourceSegmentIds: z.array(z.string()),
      provenance: llmProvenance,
    }),
  ),
});
export type Attribution = z.infer<typeof attributionSchema>;

export const resegmentOutputSchema = z.object({
  segmentStarts: z.array(z.number().int().nonnegative()),
});
export type ResegmentOutput = z.infer<typeof resegmentOutputSchema>;

export const suggestOutputSchema = z.object({
  suggestions: z.array(
    z.object({
      id: z.string(),
      relevance: z.enum(['strong', 'maybe']),
    }),
  ),
});
export type SuggestOutput = z.infer<typeof suggestOutputSchema>;

export const polishOutputSchema = z.object({
  paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
});
export type PolishOutput = z.infer<typeof polishOutputSchema>;

export const sectionSchema = z.object({
  id: z.string(),
  heading: z.string(),
  intent: z.string(),
  sourceSegmentIds: z.array(z.string()),
  body: z.array(claimSchema),
  subsections: z.array(subsectionSchema).optional(),
  imageId: z.string().nullable(),
  draftError: z.boolean().optional(),
});
export const keyFactSchema = claimSchema.extend({
  label: z.string(),
  value: z.string(),
});
export const contentSchema = z.object({
  hookSubtitle: claimSchema,
  intro: claimSchema,
  sections: z.array(sectionSchema),
  keyFacts: z.array(keyFactSchema),
  bestFor: z.array(claimSchema),
  notFor: z.array(claimSchema),
  ethicsSafety: z.array(
    claimSchema.extend({ needsExternalSource: z.boolean() }),
  ),
  topTips: z.array(claimSchema),
  faq: z.array(z.object({ id: z.string(), q: z.string(), a: claimSchema })),
  openQuestions: z.array(z.string()),
  unassignedSegments: z.array(z.string()),
  isTravelExperience: z.boolean(),
  heroImageId: z.string().nullable(),
  narrativeArc: z.string().optional(),
});
export type ArticleContent = z.infer<typeof contentSchema>;

export const segmentSchema = z.object({
  id: z.string(),
  text: z.string(),
  fileName: z.string(),
  kind: z.enum(['prose', 'heading']).optional(),
});
export type Segment = z.infer<typeof segmentSchema>;
export const mediaSchema = z.object({
  id: z.string(),
  src: z.string(),
  sourceFileName: z.string(),
  origin: z.enum(['extracted', 'uploaded']),
  mimeType: z.string(),
});
export type Media = z.infer<typeof mediaSchema>;

export function emptyArticleContent(): ArticleContent {
  const claim = (): Claim => ({
    id: crypto.randomUUID(),
    text: '',
    sourceSegmentIds: [],
    provenance: 'ai_added',
    verified: false,
  });
  return {
    hookSubtitle: claim(),
    intro: claim(),
    sections: [],
    keyFacts: [],
    bestFor: [],
    notFor: [],
    ethicsSafety: [],
    topTips: [],
    faq: [],
    openQuestions: [],
    unassignedSegments: [],
    isTravelExperience: true,
    heroImageId: null,
    narrativeArc: '',
  };
}
