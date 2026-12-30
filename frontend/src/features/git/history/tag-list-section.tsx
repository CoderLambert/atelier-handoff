/**
 * @file 呈现 Git 标签列表分区，支持附注标签徽标、短 OID 展示、新建标签入口、一键与 HEAD 对比及删除操作。
 * @implementation 复用 @components/ui/button 与 useUiTranslation('git')，无硬编码文案或原生按钮。
 * @updated 2026-12-29T20:52:00-08:00
 */
import { memo } from 'react';
import { GitCompareArrows, Plus, Tag, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { GitTag } from '@shared/git/git-workbench';

export interface TagListSectionProps {
  tags: readonly GitTag[];
  selectedTagName?: string;
  deletingTagName?: string;
  onCreate?: () => void;
  onSelect?: (tag: GitTag) => void;
  onCompareWithHead?: (tag: GitTag) => void;
  onDelete?: (tag: GitTag) => void;
}

export const TagListSection = memo(function TagListSection({
  tags,
  selectedTagName,
  deletingTagName,
  onCreate,
  onSelect,
  onCompareWithHead,
  onDelete,
}: TagListSectionProps) {
  const { t } = useUiTranslation('git');

  return (
    <section className="flex min-w-0 flex-col gap-1" aria-label={t('tags.title')}>
      <div className="flex items-center justify-between px-2 py-1 text-xs font-medium text-muted-foreground">
        <span>{t('tags.title')}</span>
        <div className="flex items-center gap-1">
          <span className="tabular-nums">{tags.length}</span>
          {onCreate && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="h-6 w-6"
              aria-label={t('tags.create')}
              title={t('tags.create')}
              onClick={onCreate}
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {tags.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">{t('tags.empty')}</p>
      ) : (
        <ul className="m-0 flex min-w-0 list-none flex-col gap-0.5 p-0">
          {tags.map((tag) => {
            const isSelected = selectedTagName === tag.name;
            const isDeleting = deletingTagName === tag.name;
            const shortOid = (tag.targetOid ?? tag.oid).slice(0, 8);
            return (
              <li key={tag.name} className="group flex min-w-0 items-center gap-0.5">
                <Button
                  type="button"
                  variant={isSelected ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 min-w-0 flex-1 justify-start gap-1.5 px-2 font-normal"
                  aria-pressed={isSelected}
                  title={tag.message ? `${tag.name} — ${tag.message}` : tag.name}
                  onClick={() => onSelect?.(tag)}
                >
                  <Tag className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{tag.name}</span>
                  {tag.annotated && (
                    <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-2xs leading-none text-muted-foreground">
                      {t('tags.annotated')}
                    </span>
                  )}
                  <span className="ml-auto shrink-0 font-mono text-2xs tabular-nums text-muted-foreground">
                    {shortOid}
                  </span>
                </Button>

                {onCompareWithHead && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="size-7 shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={t('tags.compareWithHeadAria', { name: tag.name })}
                    title={t('tags.compareWithHead')}
                    onClick={() => onCompareWithHead(tag)}
                  >
                    <GitCompareArrows
                      className="size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </Button>
                )}

                {onDelete && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="size-7 shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                    disabled={isDeleting}
                    aria-label={t('tags.deleteAria', { name: tag.name })}
                    title={t('tags.delete')}
                    onClick={() => onDelete(tag)}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});
