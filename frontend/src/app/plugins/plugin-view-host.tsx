/**
 * @file 渲染通用动态插件主视图路由（/plugins/$pluginId）宿主容器。
 * @implementation 支持 Tier 1 外部沙箱插件（iframe）与 Tier 2 受信宿主路由型 Surface 插件（全屏独占当前工作区视图），支持按需触发 onSurface 懒激活，并在版本不兼容、激活失败、策略拒止或禁用时提供明确提示与前往插件设置入口。
 * @updated 2026-12-20T01:46:00-08:00
 */
import { useCallback, useEffect, useState, useSyncExternalStore, type ComponentType } from 'react';
import { AlertTriangle, Puzzle } from 'lucide-react';
import type { InstalledExternalPlugin, PluginSurfaceRenderProps } from '@shared/plugins';
import type { Project } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { ExternalPluginSandboxFrame } from './external/sandbox-frame';
import {
  resolveWorkspacePluginProjectId,
  WorkspacePluginProjectBar,
} from './external/workspace-project-bar';
import { trustedPluginRegistry } from './host-sdk/slot-registry';
import { trustedPluginLoader } from './host-sdk/trusted-loader';
import { PluginErrorBoundary } from './slots/plugin-error-boundary';
import { pluginSurfaceRegistry } from './surfaces/surface-store';
import type { ResolvedWorkbenchPlugin } from './types';

export interface PluginViewHostProps {
  readonly pluginId: string;
  readonly plugin?: ResolvedWorkbenchPlugin;
  readonly installed?: InstalledExternalPlugin;
  readonly projects?: readonly Project[];
  readonly activeProjectId?: string;
  readonly sessionId?: string | null;
  readonly onOpenPluginSettings: () => void;
}

export function PluginViewHost({
  pluginId,
  plugin,
  installed,
  projects,
  activeProjectId,
  sessionId,
  onOpenPluginSettings,
}: PluginViewHostProps) {
  const { t } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');
  const updatePreference = useUpdatePluginPreference();
  const displayName = plugin?.manifest.title ?? installed?.manifest.name ?? pluginId;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const scopeKey = `${pluginId}:${activeProjectId ?? ''}`;
  const [projectOverride, setProjectOverride] = useState<{
    readonly scopeKey: string;
    readonly projectId: string;
  } | null>(null);
  const overrideProjectId =
    projectOverride?.scopeKey === scopeKey ? projectOverride.projectId : null;

  useSyncExternalStore(
    pluginSurfaceRegistry.subscribeDefinitions,
    pluginSurfaceRegistry.getDefinitionVersion,
    pluginSurfaceRegistry.getDefinitionVersion,
  );
  const loaderStateVersion = useSyncExternalStore(
    trustedPluginLoader.subscribeState,
    trustedPluginLoader.getStateVersion,
    trustedPluginLoader.getStateVersion,
  );
  const registryProjectId = useSyncExternalStore(
    trustedPluginRegistry.subscribeActiveProject,
    trustedPluginRegistry.getActiveProjectId,
    trustedPluginRegistry.getActiveProjectId,
  );
  const resolvedProjectId = activeProjectId ?? registryProjectId ?? null;

  const handleDisablePlugin = useCallback(
    (targetPluginId: string) => {
      updatePreference.mutate({
        pluginId: targetPluginId,
        enabled: false,
        ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
      });
    },
    [resolvedProjectId, updatePreference],
  );

  const isTrustedEnabled = Boolean(
    installed && plugin?.enabled && installed.trustLevel === 'trusted-host',
  );
  const primarySurfaceId = isTrustedEnabled
    ? installed?.manifest.contributes.surfaces?.[0]?.id
    : undefined;
  const definition = primarySurfaceId
    ? pluginSurfaceRegistry.getDefinition(pluginId, primarySurfaceId)
    : undefined;
  const incompatibleInfo = isTrustedEnabled
    ? trustedPluginLoader.getIncompatiblePlugins().get(pluginId)
    : undefined;
  const activationFailed = Boolean(
    isTrustedEnabled &&
    installed?.packageDigest &&
    trustedPluginLoader.getFailedPluginDigest(pluginId) === installed.packageDigest,
  );
  const hasSynced = trustedPluginLoader.hasSynced();
  const attemptKey = primarySurfaceId
    ? `${pluginId}:${primarySurfaceId}:${installed?.packageDigest ?? ''}:${loaderStateVersion}`
    : null;

  useEffect(() => {
    if (
      !isTrustedEnabled ||
      !hasSynced ||
      !primarySurfaceId ||
      !attemptKey ||
      definition ||
      incompatibleInfo ||
      activationFailed
    ) {
      return;
    }
    let cancelled = false;
    void trustedPluginLoader
      .activateByEvent(`onSurface:${primarySurfaceId}`, pluginId)
      .finally(() => {
        if (!cancelled) {
          setSettledKey(attemptKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    activationFailed,
    attemptKey,
    definition,
    hasSynced,
    incompatibleInfo,
    isTrustedEnabled,
    pluginId,
    primarySurfaceId,
  ]);

  if (isTrustedEnabled) {
    if (definition) {
      const SurfaceComponent = definition.render as ComponentType<PluginSurfaceRenderProps>;
      return (
        <div
          data-plugin-id={pluginId}
          data-plugin-surface={definition.id}
          data-plugin-route-view="true"
          className="bg-background flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
        >
          <PluginErrorBoundary pluginId={pluginId} onDisablePlugin={handleDisablePlugin}>
            <SurfaceComponent
              pluginId={pluginId}
              surfaceId={definition.id}
              title={definition.title}
              projectId={resolvedProjectId}
              resourceKey="singleton"
              refreshSeq={0}
              close={() => undefined}
            />
          </PluginErrorBoundary>
        </div>
      );
    }

    const activationUnresolved = Boolean(hasSynced && attemptKey && settledKey === attemptKey);
    if (incompatibleInfo || activationFailed || activationUnresolved) {
      return (
        <section
          role="alert"
          className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center"
        >
          <div className="bg-destructive/10 text-destructive flex size-11 items-center justify-center rounded-xl">
            <AlertTriangle size={20} aria-hidden="true" />
          </div>
          <h2 className="text-base font-medium">{displayName}</h2>
          <p className="text-muted-foreground max-w-md text-sm">
            {incompatibleInfo
              ? t('route.incompatible', { name: displayName, reason: incompatibleInfo.reason })
              : t('route.activationFailed', { name: displayName })}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onOpenPluginSettings}>
            {t('settingsTitle')}
          </Button>
        </section>
      );
    }

    if (primarySurfaceId) {
      return (
        <section
          role="status"
          className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm"
        >
          <p>{wb('route.opening')}</p>
        </section>
      );
    }
  }

  if (installed && plugin?.enabled) {
    const isWorkspaceScoped = installed.manifest.contributes.panel?.scope === 'workspace';
    const availableProjects = projects ?? [];
    const showProjectBar = isWorkspaceScoped && availableProjects.length > 0;
    const effectiveProjectId = showProjectBar
      ? resolveWorkspacePluginProjectId(availableProjects, activeProjectId, overrideProjectId)
      : (activeProjectId ?? null);

    if (showProjectBar) {
      return (
        <div
          data-plugin-id={pluginId}
          data-plugin-route-view="true"
          className="bg-background flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
        >
          <WorkspacePluginProjectBar
            pluginName={displayName}
            projects={availableProjects}
            selectedProjectId={effectiveProjectId}
            activeProjectId={activeProjectId}
            onSelectProject={(nextProjectId) =>
              setProjectOverride(
                nextProjectId === activeProjectId ? null : { scopeKey, projectId: nextProjectId },
              )
            }
            onFollowActiveProject={() => setProjectOverride(null)}
          />
          <div className="min-h-0 flex-1 overflow-hidden">
            <ExternalPluginSandboxFrame
              key={`${installed.id}:${effectiveProjectId ?? 'none'}`}
              installed={installed}
              projectId={effectiveProjectId}
              sessionId={sessionId ?? null}
            />
          </div>
        </div>
      );
    }

    return (
      <ExternalPluginSandboxFrame
        installed={installed}
        projectId={effectiveProjectId}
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
