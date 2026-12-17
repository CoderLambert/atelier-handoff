/**
 * @file 渲染通用动态插件主视图路由（/plugins/$pluginId）宿主容器。
 * @implementation 当目标插件为已安装且启用态的外部独立插件时直接挂载无同源特权沙箱 iframe 容器，否则显示状态引导与前往插件设置入口。
 * @updated 2026-12-17T17:25:00+08:00
 */
import { Puzzle } from 'lucide-react';
import type { InstalledExternalPlugin } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { ExternalPluginSandboxFrame } from './external/sandbox-frame';
import type { ResolvedWorkbenchPlugin } from './types';

export interface PluginViewHostProps {
  readonly pluginId: string;
  readonly plugin?: ResolvedWorkbenchPlugin;
  readonly installed?: InstalledExternalPlugin;
  readonly activeProjectId?: string;
  readonly sessionId?: string | null;
  readonly onOpenPluginSettings: () => void;
}

export function PluginViewHost({
  pluginId,
  plugin,
  installed,
  activeProjectId,
  sessionId,
  onOpenPluginSettings,
}: PluginViewHostProps) {
  const { t } = useUiTranslation('plugins');
  const displayName = plugin?.manifest.title ?? installed?.manifest.name ?? pluginId;

  if (installed && plugin?.enabled) {
    return (
      <ExternalPluginSandboxFrame
        installed={installed}
        projectId={activeProjectId ?? null}
        sessionId={sessionId ?? null}
      />
    );
  }

  return (
    <section className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="bg-muted text-muted-foreground flex size-11 items-center justify-center rounded-xl">
        <Puzzle size={20} aria-hidden="true" />
      </div>
      <h2 className="text-base font-medium">{displayName}</h2>
      <p className="text-muted-foreground max-w-md text-sm">
        {plugin && !plugin.enabled
          ? t('toast.disabledAction', { name: displayName })
          : t('external.empty')}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onOpenPluginSettings}>
        {t('settingsTitle')}
      </Button>
    </section>
  );
}
