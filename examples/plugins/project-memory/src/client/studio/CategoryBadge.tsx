/**
 * @file examples/plugins/project-memory/src/client/studio/CategoryBadge.tsx
 * @implementation Project Memory 分类标签徽章组件。
 * @updated 2026-12-26
 */

import { CATEGORY_LABELS, type HostUiComponents, type MemoryCategory } from '../types';

export function CategoryBadge({
  category,
  Badge,
}: {
  readonly category: MemoryCategory;
  readonly Badge: HostUiComponents['Badge'];
}) {
  const safeCategory: MemoryCategory = category in CATEGORY_LABELS ? category : 'note';
  return (
    <Badge variant="outline" className={`pm-cat-badge pm-cat-${safeCategory}`}>
      {CATEGORY_LABELS[safeCategory]}
    </Badge>
  );
}
