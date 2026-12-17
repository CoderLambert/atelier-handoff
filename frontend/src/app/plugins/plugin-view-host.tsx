/**
 * @file 渲染通用动态插件主视图路由（/plugins/$pluginId）宿主容器。
 * @implementation 校验目标插件安装与启用状态，为内置扩展视图与 Phase 3 外部沙箱 iframe 视图提供统一承载外壳与前往插件设置的引导。
 * @updated 2026-12-17T11:50:00+08:00
 */
import { Puzzle } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { ResolvedWorkbenchPlugin } from './types';

export interface PluginViewHostProps {
  readonly pluginId: string;
  readonly plugin?: ResolvedWorkbenchPlugin;
  readonly activeProjectId?: string;
  readonly onOpenPluginSettings: () => void;
}

export function PluginViewHost({ pluginId, plugin, onOpenPluginSettings }: PluginViewHostProps) {
  const { t } = useUiTranslation('plugins');
  const displayName = plugin?.manifest.title ?? pluginId;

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
