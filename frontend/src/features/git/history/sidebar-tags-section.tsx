/**
 * @file 封装分支侧边栏的 Git 标签查询、搜索过滤与删除逻辑。
 * @implementation 通过 useGitTags 与 useGitTagDelete 驱动 TagListSection，保持 branch-sidebar 聚焦分支树编排。
 * @updated 2026-12-29T20:54:00-08:00
 */
import { useCallback, useMemo } from 'react';
import { useUiTranslation } from '@/i18n';
import { useGitTagDelete } from '@/use-query/git/use-git-tag-delete';
import { useGitTags } from '@/use-query/git/use-git-tags';
import type { GitTag } from '@shared/git/git-workbench';
import { TagListSection } from './tag-list-section';

export interface SidebarTagsSectionProps {
  projectId: string;
  worktreeId: string;
  searchQuery: string;
  selectedTagName?: string;
  onSelectTag?: (tag: GitTag) => void;
  onCompareTag?: (tag: GitTag) => void;
  onOpenCreateTag?: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function SidebarTagsSection({
  projectId,
  worktreeId,
  searchQuery,
  selectedTagName,
  onSelectTag,
  onCompareTag,
  onOpenCreateTag,
  showToast,
}: SidebarTagsSectionProps) {
  const { t } = useUiTranslation('git');
  const tagsQuery = useGitTags(projectId, worktreeId);
  const deleteTagMutation = useGitTagDelete(projectId, worktreeId);

  const filteredTags = useMemo(() => {
    const items = tagsQuery.data ?? [];
    if (!searchQuery) return items;
    return items.filter((tag) => tag.name.toLowerCase().includes(searchQuery));
  }, [tagsQuery.data, searchQuery]);

  const handleDeleteTag = useCallback(
    (tag: GitTag) =>
      deleteTagMutation.mutate(
        { name: tag.name },
        {
          onSuccess: () => showToast?.(t('tags.deleted', { name: tag.name }), 'success'),
          onError: (err) =>
            showToast?.(
              t('tags.deleteFailed'),
              'error',
              err instanceof Error ? err.message : String(err),
            ),
        },
      ),
    [deleteTagMutation, showToast, t],
  );

  if (filteredTags.length === 0 && searchQuery) return null;

  return (
    <div className="mt-2 border-t border-border/60 pt-2">
      <TagListSection
        tags={filteredTags}
        selectedTagName={selectedTagName}
        deletingTagName={
          deleteTagMutation.isPending ? deleteTagMutation.variables?.name : undefined
        }
        onCreate={onOpenCreateTag}
        onSelect={onSelectTag}
        onCompareWithHead={onCompareTag}
        onDelete={handleDeleteTag}
      />
    </div>
  );
}
