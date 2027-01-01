/**
 * @file 在智能体面板摘要展示当前项目可见的原生文件角色。
 * @implementation 按文件来源展示目录，提供项目文件的管理入口及扫描提示。
 * @updated 2027-01-02T02:12:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import { useRef, useState } from 'react';
import {
  type useProjectSubagents,
  useRoleDelegation,
} from '@/use-query/subagents/use-project-subagents';
import { Button } from '@components/ui/button';
import { FieldDescription, FieldError } from '@components/ui/field';
import type { SubagentCatalogItem } from '@shared/subagents/schema';
import { AgentDialog } from './components';
import { NativeManageDialog } from './native-manage-dialog';

export function NativeCatalog({
  query,
  projectId,
  search,
  onSaved,
}: {
  query: ReturnType<typeof useProjectSubagents>;
  projectId: string;
  search: string;
  onSaved: (notice: string) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const [management, setManagement] = useState<{
    item: SubagentCatalogItem;
    action: 'update' | 'withdraw';
    trigger: HTMLButtonElement;
  }>();
  const delegation = useRoleDelegation(projectId);
  const [selected, setSelected] = useState<SubagentCatalogItem>();
  const summary = useRef<HTMLElement>(null);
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
  if (!items.length && !incomplete && !query.isError && !management && !selected) return null;
  return (
    <details className="mb-4 rounded-lg border border-border p-3 text-sm">
      <summary ref={summary} className="cursor-pointer font-medium">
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
            {item.source === 'project_file' ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={query.isError}
                  onClick={(event) =>
                    setManagement({ item, action: 'update', trigger: event.currentTarget })
                  }
                >
                  {t('agents.nativeEditDescription')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={query.isError}
                  onClick={(event) =>
                    setManagement({ item, action: 'withdraw', trigger: event.currentTarget })
                  }
                >
                  {t('agents.nativeWithdraw')}
                </Button>
                {item.autoEligible && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={query.isError || delegation.isPending}
                    onClick={() => {
                      delegation.reset();
                      setSelected(item);
                    }}
                  >
                    {t(item.invocation === 'auto' ? 'agents.disableAuto' : 'agents.enableAuto')}
                  </Button>
                )}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {selected && (
        <AgentDialog
          title={t(selected.invocation === 'auto' ? 'agents.disableAuto' : 'agents.enableAuto')}
          description={selected.location}
          busy={delegation.isPending}
          onClose={() => {
            if (!delegation.isPending) setSelected(undefined);
          }}
        >
          <p>{selected.description}</p>
          <FieldDescription>
            {t('agents.autoScope', { tools: selected.tools.join(', ') })}
          </FieldDescription>
          {delegation.isError && <FieldError>{t('agents.nativeReadFailed')}</FieldError>}
          <footer className="agent-dialog-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={delegation.isPending}
              onClick={() => setSelected(undefined)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              disabled={delegation.isPending}
              onClick={() =>
                delegation.mutate(
                  {
                    id: selected.id,
                    version: selected.version,
                    enabled: selected.invocation !== 'auto',
                  },
                  { onSuccess: () => setSelected(undefined) },
                )
              }
            >
              {t(selected.invocation === 'auto' ? 'agents.disableAuto' : 'agents.enableAuto')}
            </Button>
          </footer>
        </AgentDialog>
      )}
      {management ? (
        <NativeManageDialog
          projectId={projectId}
          item={management.item}
          action={management.action}
          onClose={() => setManagement(undefined)}
          onSaved={onSaved}
          returnFocus={(event) => {
            const target = management.trigger.isConnected ? management.trigger : summary.current;
            if (!target) return;
            event.preventDefault();
            target.focus();
          }}
        />
      ) : null}
    </details>
  );
}
