import 'server-only';
import type { ArticleContent } from '@/server/validations/article.schema';

// The unit the draft workflow iterates: every subsection (H3), plus any section
// (H2) with no subsections, which drafts as a single leaf.
export interface Leaf {
  id: string;
  heading: string;
  sectionId: string;
  sectionHeading: string;
  isSubsection: boolean;
}

export function flattenLeaves(content: ArticleContent): Leaf[] {
  const leaves: Leaf[] = [];
  for (const section of content.sections) {
    const subs = section.subsections ?? [];
    if (subs.length === 0) {
      leaves.push({
        id: section.id,
        heading: section.heading,
        sectionId: section.id,
        sectionHeading: section.heading,
        isSubsection: false,
      });
      continue;
    }
    for (const sub of subs) {
      leaves.push({
        id: sub.id,
        heading: sub.heading,
        sectionId: section.id,
        sectionHeading: section.heading,
        isSubsection: true,
      });
    }
  }
  return leaves;
}
