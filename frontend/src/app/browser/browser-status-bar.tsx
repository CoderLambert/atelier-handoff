/**
 * @file 展示浏览器状态、Agent 目标。
 * @implementation 展示状态和受控标签跳转，任务列表由下方滚动区承载。
 * @updated 2027-01-02T13:55:57+08:00
 */
import { Bot } from 'lucide-react';
import type { DesktopBrowserState } from '@shared/desktop/browser';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { DesktopBrowserStatusTone } from './desktop-browser-status';

export function BrowserStatusBar({
  status,
  statusTone,
  statusError,
  agentTab,
  disabled,
  onSelect,
}: {
  status: string;
  statusTone: DesktopBrowserStatusTone;
  statusError: boolean;
  agentTab?: DesktopBrowserState['tabs'][number];
  disabled: boolean;
  onSelect: (id: string | undefined) => void;
}) {
  const { t } = useUiTranslation('browser');
  return (
    <div
      className="desktop-browser-status"
      data-tone={statusTone}
      role={statusError ? 'alert' : 'status'}
    >
      {statusTone === 'busy' ? (
        <span className="desktop-browser-status-dot" aria-hidden="true" />
      ) : null}
      {agentTab ? (
        <AppTooltip
          content={t('tabs.agentTitle', {
            label: agentTab.title || agentTab.url || t('tabs.untitled'),
          })}
        >
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('tabs.showAgent')}
            disabled={disabled}
            onClick={() => onSelect(agentTab.id)}
          >
            <Bot data-icon="inline-start" aria-hidden="true" />
            <span className="truncate">{status}</span>
          </Button>
        </AppTooltip>
      ) : (
        <AppTooltip content={status}>
          <span className="truncate">{status}</span>
        </AppTooltip>
      )}
    </div>
  );
}
