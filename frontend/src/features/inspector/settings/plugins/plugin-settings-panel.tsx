/**
 * @file 渲染「设置 → 工作台插件」管理面板。
 * @implementation 编排作用域切换与插件分组，委托 usePluginSettingsActions 与 settings-panel/* 子组件渲染卡片与弹窗。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { useMemo, useState, useSyncExternalStore } from 'react';
import type { ExternalPluginPreviewResponse } from '@shared/plugins';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import { useWorkbenchPlugins, type ResolvedWorkbenchPlugin } from '@/app/plugins';
import {
  pluginLayoutStore,
  type PluginDockPosition,
} from '@/app/plugins/slots/plugin-layout-store';
import { usePluginDiagnostics } from '@/use-query/plugins/use-plugin-diagnostics';
import { useSchedules } from '@/use-query/schedules/use-schedules';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
import { ExternalPluginInstallDialog } from './external-plugin-manager';
import { PluginDisableConfirmDialog } from './settings-panel/disable-confirm-dialog';
import { ExternalPluginsSection } from './settings-panel/external-plugins-section';
import { PluginRowCard } from './settings-panel/plugin-row-card';
import { PluginDockSettingsCard, TrustPolicyCard } from './settings-panel/settings-header-cards';
import { usePluginSettingsActions } from './settings-panel/use-plugin-settings-actions';

type SectionBucket = 'workspace' | 'tools' | 'manage' | 'contextual' | 'external';

function classifyBucket(item: ResolvedWorkbenchPlugin): SectionBucket {
  if (item.manifest.tier === 'external') return 'external';
  const group = item.manifest.contributes.rail?.group;
  if (group === 'workspace') return 'workspace';
  if (group === 'tools') return 'tools';
  if (group === 'manage') return 'manage';
  return 'contextual';
}

const SECTION_ORDER: readonly {
  key: Exclude<SectionBucket, 'external'>;
  titleKey: 'group.workspace' | 'group.tools' | 'group.manage' | 'group.contextual';
}[] = [
  { key: 'workspace', titleKey: 'group.workspace' },
  { key: 'tools', titleKey: 'group.tools' },
  { key: 'manage', titleKey: 'group.manage' },
  { key: 'contextual', titleKey: 'group.contextual' },
];

export function PluginSettingsPanel() {
  const { t } = useUiTranslation('plugins');
  const bootstrap = useBootstrap();
  const schedules = useSchedules();
  const projects = bootstrap.data?.projects ?? [];

  const [selectedScope, setSelectedScope] = useState<'global' | string>('global');
  const activeProjectId =
    selectedScope !== 'global' && projects.some((project) => project.id === selectedScope)
      ? selectedScope
      : undefined;

  const { plugins, installed, preferences, isPluginPending, updatePluginPreference } =
    useWorkbenchPlugins({
      bootstrap: bootstrap.data,
      activeProjectId,
    });
  const dockPosition = useSyncExternalStore(
    pluginLayoutStore.subscribe,
    () => pluginLayoutStore.getSnapshot().dockPosition,
    () => 'bottom' as PluginDockPosition,
  );

  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const [installDialogSource, setInstallDialogSource] = useState('');
  const [installDialogPreview, setInstallDialogPreview] = useState<ExternalPluginPreviewResponse>();
  const [installDialogAutoPreview, setInstallDialogAutoPreview] = useState(false);

  const diagnosticsQuery = usePluginDiagnostics(installed.length > 0);
  const workerDiagnosticsById = useMemo(
    () => new Map((diagnosticsQuery.data?.workers ?? []).map((entry) => [entry.pluginId, entry])),
    [diagnosticsQuery.data?.workers],
  );
  const installedById = useMemo(
    () => new Map(installed.map((entry) => [entry.id, entry])),
    [installed],
  );
  const localInstalledCount = useMemo(
    () => installed.filter((entry) => entry.source.kind === 'local').length,
    [installed],
  );

  const activeSchedulesCount = useMemo(() => {
    const items = schedules.data ?? [];
    if (activeProjectId) {
      return items.filter((task) => task.projectId === activeProjectId && task.status === 'active')
        .length;
    }
    return items.filter(
      (task) =>
        task.status === 'active' &&
        preferences.byProject[task.projectId]?.['atelier.schedules'] === undefined,
    ).length;
  }, [activeProjectId, preferences.byProject, schedules.data]);

  const actions = usePluginSettingsActions({ activeSchedulesCount, updatePluginPreference });

  const buckets = useMemo(() => {
    const grouped: Record<SectionBucket, ResolvedWorkbenchPlugin[]> = {
      workspace: [],
      tools: [],
      manage: [],
      contextual: [],
      external: [],
    };
    for (const item of plugins) grouped[classifyBucket(item)].push(item);
    return grouped;
  }, [plugins]);

  const renderPluginRow = (item: ResolvedWorkbenchPlugin) => {
    const extRecord =
      item.manifest.tier === 'external' ? installedById.get(item.manifest.id) : undefined;
    return (
      <PluginRowCard
        key={item.manifest.id}
        item={item}
        activeProjectId={activeProjectId}
        pending={isPluginPending(item.manifest.id)}
        allowTrustedHostPlugins={Boolean(preferences.allowTrustedHostPlugins)}
        extRecord={extRecord}
        workerDiagnostics={extRecord ? workerDiagnosticsById.get(extRecord.id) : undefined}
        onApplyPreference={(target, nextEnabled, projectId) =>
          void actions.applyPreferenceChange(target, nextEnabled, projectId)
        }
        onUpgradeReady={(source, preview) => {
          setInstallDialogSource(source);
          setInstallDialogPreview(preview);
          setInstallDialogAutoPreview(false);
          setInstallDialogOpen(true);
        }}
        onError={(msg) => actions.setErrorText(msg)}
      />
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="settings-section-intro min-w-0 flex-1">
          <h2 id="settings-plugins-heading">{t('settings.heading')}</h2>
          <p>{t('settings.description')}</p>
        </div>
        {projects.length > 0 ? (
          <div className="flex shrink-0 items-center gap-2 pt-1">
            <span className="text-muted-foreground text-xs">{t('scope.label')}</span>
            <Select
              value={activeProjectId ?? 'global'}
              onValueChange={(value) => {
                actions.setErrorText(undefined);
                actions.setConfirmDialog(undefined);
                setSelectedScope(value);
              }}
            >
              <SelectTrigger
                data-plugin-scope-select="true"
                aria-label={t('scope.label')}
                className="h-8 w-52 text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="global">{t('scope.global')}</SelectItem>
                {projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>

      {actions.errorText ? (
        <div className="settings-notice settings-notice-error" role="alert">
          <span>{actions.errorText}</span>
        </div>
      ) : null}

      <TrustPolicyCard
        allowTrustedHostPlugins={Boolean(preferences.allowTrustedHostPlugins)}
        pending={actions.trustPolicyPending}
        onChange={(checked) => void actions.handleTrustPolicyChange(checked)}
      />

      <PluginDockSettingsCard
        dockPosition={dockPosition}
        onDockPositionChange={(position) => pluginLayoutStore.setDockPosition(position)}
      />

      {SECTION_ORDER.map(({ key, titleKey }) =>
        buckets[key].length > 0 ? (
          <div key={key} className="space-y-2.5">
            <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
              {t(titleKey)}
            </h3>
            <div className="space-y-2">{buckets[key].map(renderPluginRow)}</div>
          </div>
        ) : null,
      )}

      <ExternalPluginsSection
        projects={projects}
        activeProjectId={activeProjectId}
        externalPlugins={buckets.external}
        installedCount={installed.length}
        installedById={installedById}
        localInstalledCount={localInstalledCount}
        diagnosticsFetching={diagnosticsQuery.isFetching}
        updateAllLocalPending={actions.updateAllLocalPending}
        batchUpdateResult={actions.batchUpdateResult}
        renderPluginRow={renderPluginRow}
        onRefreshDiagnostics={() => void diagnosticsQuery.refetch()}
        onUpdateAllLocal={() => void actions.handleUpdateAllLocal()}
        onDismissBatchUpdateResult={() => actions.setBatchUpdateResult(undefined)}
        onOpenInstallDialog={() => {
          setInstallDialogSource('');
          setInstallDialogPreview(undefined);
          setInstallDialogAutoPreview(false);
          setInstallDialogOpen(true);
        }}
        onInstallOfficialExample={(source) => {
          setInstallDialogSource(source);
          setInstallDialogPreview(undefined);
          setInstallDialogAutoPreview(true);
          setInstallDialogOpen(true);
        }}
      />

      <PluginDisableConfirmDialog
        dialog={actions.confirmDialog}
        submitting={actions.confirmSubmitting}
        onClose={() => actions.setConfirmDialog(undefined)}
        onConfirm={() => void actions.handleConfirmDisable()}
      />

      <ExternalPluginInstallDialog
        open={installDialogOpen}
        allowTrustedHostPlugins={Boolean(preferences.allowTrustedHostPlugins)}
        initialSource={installDialogSource}
        initialPreview={installDialogPreview}
        autoPreview={installDialogAutoPreview}
        onOpenChange={(open) => {
          setInstallDialogOpen(open);
          if (!open) {
            setInstallDialogSource('');
            setInstallDialogPreview(undefined);
            setInstallDialogAutoPreview(false);
          }
        }}
      />
    </div>
  );
}
