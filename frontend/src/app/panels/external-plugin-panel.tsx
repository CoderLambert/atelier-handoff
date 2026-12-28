/**
 * @file 渲染挂载在工作台右侧伴随槽位的外部插件沙箱面板。
 * @implementation 复用标准 PanelLayoutButtons（全屏/还原/收起）与 ExternalPluginSandboxFrame，使外部插件可在对话旁侧边栏伴随运行并实时接收项目与会话上下文。
 * @updated 2026-12-28T12:40:00-08:00
 */
import { createElement } from 'react';
import { X } from 'lucide-react';
import type { InstalledExternalPlugin } from '@shared/plugins';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import type { PanelLayoutActions } from '@/panel-sdk';
import { useUiTranslation } from '@/i18n';
import { resolvePluginIcon } from '../plugins/icons';
import { ExternalPluginSandboxFrame } from '../plugins/external/sandbox-frame';

export interface ExternalPluginPanelProps {
  readonly installed: InstalledExternalPlugin;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly layout: PanelLayoutActions;
  readonly onClose: () => void;
}

export function ExternalPluginPanel({
  installed,
  projectId = null,
  sessionId = null,
  layout,
  onClose,
}: ExternalPluginPanelProps) {
  const { t } = useUiTranslation('plugins');
  const title = installed.manifest.contributes.rail?.label ?? installed.manifest.name;

  return (
    <section
      data-right-panel={installed.id}
      aria-label={title}
      className="bg-background flex h-full min-h-0 w-full flex-col overflow-hidden"
    >
      <header className="border-border flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {createElement(
            resolvePluginIcon(installed.manifest.contributes.rail?.icon ?? installed.manifest.icon),
            { className: 'text-muted-foreground size-4 shrink-0', 'aria-hidden': true },
          )}
          <h2 className="truncate text-sm font-semibold">{title}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <PanelLayoutButtons
            layout={layout}
            expandLabel={t('panel.expand')}
            dockLabel={t('panel.dock')}
            collapseLabel={t('panel.collapse')}
          />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={onClose}
            aria-label={t('panel.close')}
            title={t('panel.close')}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-hidden">
        <ExternalPluginSandboxFrame
          installed={installed}
          projectId={projectId}
          sessionId={sessionId}
        />
      </div>
    </section>
  );
}
