/**
 * @file 展示浏览器状态、Agent 目标和同波任务分页。
 * @implementation 复用原生标签选择动作切换分组，保留状态提示与受控标签跳转。
 * @updated 2027-01-02T13:10:26+08:00
 */
import { ArrowLeft, ArrowRight, Bot } from 'lucide-react';
import type { DesktopBrowserState } from '@shared/desktop/browser';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { DesktopBrowserStatusTone } from './desktop-browser-status';
import type { LiveGridPresentation } from './multi-slot-control-bar';

export function BrowserStatusBar({
  status,
  statusTone,
  statusError,
  agentTab,
  disabled,
  gridPresentation,
  onSelect,
}: {
  status: string;
  statusTone: DesktopBrowserStatusTone;
  statusError: boolean;
  agentTab?: DesktopBrowserState['tabs'][number];
  disabled: boolean;
  gridPresentation: LiveGridPresentation<DesktopBrowserState['tabs'][number]>;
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
      {gridPresentation.pages && gridPresentation.pages > 1 ? (
        <div className="ms-auto flex shrink-0 items-center gap-1 tabular-nums">
          <AppTooltip content={t('desktop.previousWavePage')}>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t('desktop.previousWavePage')}
              disabled={disabled || !gridPresentation.previousTabId}
              onClick={() => onSelect(gridPresentation.previousTabId)}
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
          </AppTooltip>
          <span>
            {gridPresentation.page} / {gridPresentation.pages}
          </span>
          <AppTooltip content={t('desktop.nextWavePage')}>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t('desktop.nextWavePage')}
              disabled={disabled || !gridPresentation.nextTabId}
              onClick={() => onSelect(gridPresentation.nextTabId)}
            >
              <ArrowRight aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
      ) : null}
    </div>
  );
}
