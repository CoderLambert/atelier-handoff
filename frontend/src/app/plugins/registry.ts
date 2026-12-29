/**
 * @file 聚合内置与已安装外部工作台插件注册表，派生三段式 ActivityRail 导航项与环境能力快照。
 * @implementation 消费 shared/plugins 静态清单与 Bootstrap 运行时能力，确保面板与主视图单源排序、双语义分组。
 * @updated 2026-12-20T19:24:00-08:00
 */
import {
  allBuiltinPluginManifests,
  isPluginEnabled,
  resolvePluginAvailability,
  toRuntimePluginManifest,
  type BuiltinPluginId,
  type InstalledExternalPlugin,
  type PluginEnvironmentSnapshot,
  type PluginLifecycle,
  type PluginManifest,
  type PluginPreferences,
} from '@shared/plugins';
import type { Bootstrap } from '@/api/types';
import { registerBuiltinTerminalSlot } from './builtin-terminal-adapter';
import { resolvePluginIcon } from './icons';
import {
  trustedPluginRegistry,
  type TrustedPluginContributionRegistry,
} from './host-sdk/slot-registry';
import type {
  ActivityRailPluginEntry,
  ActivityRailPluginGroups,
  BuiltinPluginAdapter,
  ResolvedWorkbenchPlugin,
} from './types';

export const builtinPluginAdapters: Readonly<
  Partial<Record<BuiltinPluginId, BuiltinPluginAdapter>>
> = Object.freeze({
  'atelier.terminal': {
    id: 'atelier.terminal',
    registerSlots: registerBuiltinTerminalSlot,
  },
});

export function syncBuiltinPluginSlots(options: {
  readonly plugins: readonly ResolvedWorkbenchPlugin[];
  readonly environment: PluginEnvironmentSnapshot;
  readonly terminalTabLabel: string;
  readonly registry?: TrustedPluginContributionRegistry;
}): () => void {
  const registry = options.registry ?? trustedPluginRegistry;
  const disposers: Array<() => void> = [];
  for (const plugin of options.plugins) {
    if (plugin.manifest.tier === 'external' || !plugin.enabled) continue;
    const adapter = builtinPluginAdapters[plugin.manifest.id as BuiltinPluginId];
    if (!adapter?.registerSlots) continue;
    disposers.push(
      adapter.registerSlots({
        environment: options.environment,
        registry,
        terminalTabLabel: options.terminalTabLabel,
      }),
    );
  }
  return () => {
    for (const dispose of disposers) {
      dispose();
    }
  };
}

export function detectPluginEnvironment(
  bootstrap?: Pick<Bootstrap, 'capabilities' | 'terminalCapabilities'>,
  hasDesktopWindow = typeof window !== 'undefined' &&
    Boolean(
      (window as Window & { atelierDesktop?: unknown; atelierRpc?: unknown }).atelierDesktop ||
      (window as Window & { atelierRpc?: unknown }).atelierRpc,
    ),
): PluginEnvironmentSnapshot {
  const nativeExec = Boolean(bootstrap?.capabilities.nativeExecution);
  const ptySupported =
    bootstrap?.terminalCapabilities !== undefined
      ? bootstrap.terminalCapabilities.supported
      : hasDesktopWindow && nativeExec;

  return {
    isDesktopHost: hasDesktopWindow,
    supportsNativeBrowser: hasDesktopWindow,
    supportsPtyTerminal: ptySupported,
    supportsLocalGit: true,
    supportsSideChat: bootstrap?.capabilities.sideChat ?? hasDesktopWindow,
  };
}

export function resolveWorkbenchPlugins(options: {
  preferences?: PluginPreferences;
  installed?: readonly InstalledExternalPlugin[];
  activeProjectId?: string | null;
  environment: PluginEnvironmentSnapshot;
  getLifecycle?: (pluginId: string, enabled: boolean) => PluginLifecycle;
}): ResolvedWorkbenchPlugin[] {
  const { preferences, installed = [], activeProjectId, environment, getLifecycle } = options;
  const installedById = new Map(installed.map((entry) => [entry.id, entry]));
  const manifests: PluginManifest[] = [
    ...allBuiltinPluginManifests,
    ...installed.map(toRuntimePluginManifest),
  ];

  return manifests.map((manifest) => {
    const enabled = isPluginEnabled(manifest, preferences, activeProjectId);
    const globalEnabled = isPluginEnabled(manifest, preferences, undefined);
    const projectOverride = activeProjectId
      ? preferences?.byProject[activeProjectId]?.[manifest.id]
      : undefined;
    const { availability, missingCapability } = resolvePluginAvailability(manifest, environment);
    const lifecycle = getLifecycle
      ? getLifecycle(manifest.id, enabled)
      : enabled
        ? 'idle'
        : 'disabled';
    return {
      manifest,
      installed: installedById.get(manifest.id),
      enabled,
      globalEnabled,
      projectOverride,
      availability,
      missingCapability,
      lifecycle,
    };
  });
}

export function deriveRailPluginGroups(
  plugins: readonly ResolvedWorkbenchPlugin[],
): ActivityRailPluginGroups {
  const workspace: ActivityRailPluginEntry[] = [];
  const tools: ActivityRailPluginEntry[] = [];
  const manage: ActivityRailPluginEntry[] = [];

  for (const item of plugins) {
    if (!item.enabled) continue;
    const rail = item.manifest.contributes.rail;
    if (!rail) continue;

    const primaryView = item.manifest.contributes.views?.[0];
    const primaryPanel = item.manifest.contributes.panels?.[0];
    const primarySurface =
      item.manifest.trustLevel === 'trusted-host'
        ? item.manifest.contributes.surfaces?.[0]
        : undefined;
    const isRouteSurface = primarySurface?.placement === 'route' && Boolean(primaryView?.path);
    const kind: 'main-view' | 'right-panel' | 'plugin-surface' =
      primarySurface && !isRouteSurface
        ? 'plugin-surface'
        : isRouteSurface
          ? 'main-view'
          : rail.group === 'tools' || (!primaryView && Boolean(primaryPanel))
            ? 'right-panel'
            : 'main-view';

    const entry: ActivityRailPluginEntry = {
      pluginId: item.manifest.id,
      group: rail.group,
      order: rail.order,
      kind,
      Icon: resolvePluginIcon(rail.icon),
      labelKey: rail.labelKey,
      label: rail.label ?? item.manifest.title,
      viewId: primaryView?.id,
      viewPath: primaryView?.path,
      panelId: primaryPanel?.panelId,
      panelScope: primaryPanel?.scope,
      surfaceId: primarySurface?.id,
      surfaceTitle: primarySurface?.title,
      badgeKind: rail.badgeKind,
      quickKey: rail.quickKey,
      availability: item.availability,
      missingCapability: item.missingCapability,
    };

    if (rail.group === 'workspace') workspace.push(entry);
    else if (rail.group === 'tools') tools.push(entry);
    else manage.push(entry);
  }

  const byOrder = (a: ActivityRailPluginEntry, b: ActivityRailPluginEntry) =>
    a.order !== b.order
      ? a.order - b.order
      : a.pluginId < b.pluginId
        ? -1
        : a.pluginId > b.pluginId
          ? 1
          : 0;

  workspace.sort(byOrder);
  tools.sort(byOrder);
  manage.sort(byOrder);

  return { workspace, tools, manage };
}
