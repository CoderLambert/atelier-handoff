/**
 * @file 在智能体面板摘要展示当前项目可见的原生文件角色。
 * @implementation 按文件来源过滤目录，展示版本和工具预览，扫描不完整或失败时提示手动刷新。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import type { useProjectSubagents } from '@/use-query/subagents/use-project-subagents';
import { FieldDescription, FieldError } from '@components/ui/field';

export function NativeCatalog({
  query,
  search,
}: {
  query: ReturnType<typeof useProjectSubagents>;
  search: string;
}) {
  const { t } = useUiTranslation('extensions');
  const items =
    query.data?.items.filter(
      (item) =>
        (item.source === 'project_file' || item.source === 'user_file') &&
        `${item.name} ${item.description}`.toLocaleLowerCase().includes(search),
    ) ?? [];
  const incomplete =
    query.data &&
    (!query.data.complete ||
      query.data.issues.some(
        (issue) => issue.source === 'project_file' || issue.source === 'user_file',
      ));
  if (!items.length && !incomplete && !query.isError) return null;
  return (
    <details className="mb-4 rounded-lg border border-border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        {t('agents.nativeCatalog', { total: items.length })}
      </summary>
      {query.isError ? (
        <FieldError>{t('agents.nativeCatalogError')}</FieldError>
      ) : incomplete ? (
        <FieldDescription>{t('agents.nativeIncomplete')}</FieldDescription>
      ) : null}
      <ul className="mt-2 grid max-h-56 gap-2 overflow-auto [overflow-wrap:anywhere]">
        {items.map((item) => (
          <li key={item.id} className="border-t border-border pt-2">
            <strong>{item.name}</strong> ·{' '}
            {item.source === 'user_file' ? t('agents.nativePersonal') : t('common.currentProject')}{' '}
            · <code>{item.location}</code>
            <FieldDescription>{item.description}</FieldDescription>
            <FieldDescription>
              {t('agents.nativeToolPreview', { tools: item.tools.join(', ') || '—' })} ·{' '}
              {item.version.slice(0, 12)}
            </FieldDescription>
          </li>
        ))}
      </ul>
    </details>
  );
}
