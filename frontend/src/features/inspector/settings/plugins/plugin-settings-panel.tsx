/**
 * @file 渲染「设置 → 工作台插件」管理面板。
 * @implementation 分组展示核心/内置模块与已安装外部插件，提供 Tier 2 受信宿主全局策略总开关、按项目（byProject）三态覆写、availability 环境状态徽章以及受单飞锁与二次确认弹窗保护的开关控制。
 * @updated 2026-12-20T02:09:00-08:00
 */
import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  Download,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Plus,
  Puzzle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ExternalPluginPreviewResponse,
  ExternalPluginUpdateAllLocalResponse,
} from '@shared/plugins';
import { ApiError } from '@/api/client';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { translateError, translateUiMessage, useUiTranslation } from '@/i18n';
import {
  resolvePluginIcon,
  useWorkbenchPlugins,
  type ResolvedWorkbenchPlugin,
} from '@/app/plugins';
import {
  pluginLayoutStore,
  type PluginDockPosition,
} from '@/app/plugins/slots/plugin-layout-store';
import { usePluginDiagnostics } from '@/use-query/plugins/use-plugin-diagnostics';
import { useUpdateAllLocalPlugins } from '@/use-query/plugins/use-update-all-local-plugins';
import { useUpdatePluginTrustPolicy } from '@/use-query/plugins/use-update-plugin-trust-policy';
import { useSchedules } from '@/use-query/schedules/use-schedules';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
import {
  ExternalPluginInstallDialog,
  ExternalPluginRowActions,
  OFFICIAL_PLUGIN_EXAMPLES,
} from './external-plugin-manager';
import { PluginDiagnosticsStrip } from './plugin-diagnostics-strip';

interface PendingConfirmDialog {
  readonly pluginId: string;
  readonly projectId?: string;
  readonly nextEnabled: boolean | null;
  readonly kind: 'terminal' | 'schedules';
  readonly activeCount: number;
}

type SectionBucket = 'workspace' | 'tools' | 'manage' | 'contextual' | 'external';
type ProjectOverrideMode = 'inherit' | 'enabled' | 'disabled';

function classifyBucket(item: ResolvedWorkbenchPlugin): SectionBucket {
  if (item.manifest.tier === 'external') return 'external';
  const group = item.manifest.contributes.rail?.group;
  if (group === 'workspace') return 'workspace';
  if (group === 'tools') return 'tools';
  if (group === 'manage') return 'manage';
  return 'contextual';
}

function toProjectOverrideMode(override: boolean | undefined): ProjectOverrideMode {
  if (override === true) return 'enabled';
  if (override === false) return 'disabled';
  return 'inherit';
}

export function PluginSettingsPanel() {
  const { t } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');
  const bootstrap = useBootstrap();
  const schedules = useSchedules();
  const trustPolicyMutation = useUpdatePluginTrustPolicy();
  const updateAllLocalMutation = useUpdateAllLocalPlugins();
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

  const [errorText, setErrorText] = useState<string>();
  const [confirmDialog, setConfirmDialog] = useState<PendingConfirmDialog>();
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);
  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const [installDialogSource, setInstallDialogSource] = useState('');
  const [installDialogPreview, setInstallDialogPreview] = useState<ExternalPluginPreviewResponse>();
  const [installDialogAutoPreview, setInstallDialogAutoPreview] = useState(false);
  const [batchUpdateResult, setBatchUpdateResult] =
    useState<ExternalPluginUpdateAllLocalResponse>();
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

  const buckets = useMemo(() => {
    const grouped: Record<SectionBucket, ResolvedWorkbenchPlugin[]> = {
      workspace: [],
      tools: [],
      manage: [],
      contextual: [],
      external: [],
    };
    for (const item of plugins) {
      grouped[classifyBucket(item)].push(item);
    }
    return grouped;
  }, [plugins]);

  async function handleUpdateAllLocal() {
    setErrorText(undefined);
    setBatchUpdateResult(undefined);
    try {
      const result = await updateAllLocalMutation.mutateAsync();
      setBatchUpdateResult(result);
    } catch (error) {
      setErrorText(translateError(error, t('error.toggleFailed')));
    }
  }

  async function handleTrustPolicyChange(nextAllowed: boolean) {
    setErrorText(undefined);
    try {
      await trustPolicyMutation.mutateAsync({ allowTrustedHostPlugins: nextAllowed });
    } catch (error) {
      setErrorText(translateError(error, t('error.toggleFailed')));
    }
  }

  async function applyPreferenceChange(
    item: ResolvedWorkbenchPlugin,
    nextEnabled: boolean | null,
    projectId?: string,
  ) {
    setErrorText(undefined);

    const willDisable =
      item.enabled && (nextEnabled === false || (nextEnabled === null && !item.globalEnabled));

    if (willDisable && item.manifest.id === 'atelier.schedules' && activeSchedulesCount > 0) {
      setConfirmDialog({
        pluginId: item.manifest.id,
        projectId,
        nextEnabled,
        kind: 'schedules',
        activeCount: activeSchedulesCount,
      });
      return;
    }

    try {
      await updatePluginPreference({
        pluginId: item.manifest.id,
        ...(projectId ? { projectId } : {}),
        enabled: nextEnabled,
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONFIRMATION_REQUIRED') {
        const detailCount =
          typeof error.details?.activeCount === 'number' ? error.details.activeCount : undefined;
        const countMatch = detailCount === undefined ? /(\d+)/u.exec(error.message) : undefined;
        setConfirmDialog({
          pluginId: item.manifest.id,
          projectId,
          nextEnabled,
          kind: item.manifest.id === 'atelier.schedules' ? 'schedules' : 'terminal',
          activeCount: detailCount ?? (countMatch?.[1] ? Number(countMatch[1]) : 1),
        });
        return;
      }
      if (error instanceof ApiError && error.code === 'PLUGIN_TRUST_REQUIRED') {
        setErrorText(t('trusted.policyDisabledAlert'));
        return;
      }
      if (error instanceof ApiError && error.code === 'PLUGIN_BUSY') {
        setErrorText(
          item.manifest.id === 'atelier.git'
            ? t('error.gitBusy')
            : error.message || t('error.toggleFailed'),
        );
        return;
      }
      setErrorText(translateError(error, t('error.toggleFailed')));
    }
  }

  async function handleConfirmDisable() {
    if (!confirmDialog || confirmSubmitting) return;
    setConfirmSubmitting(true);
    setErrorText(undefined);
    try {
      await updatePluginPreference({
        pluginId: confirmDialog.pluginId,
        ...(confirmDialog.projectId ? { projectId: confirmDialog.projectId } : {}),
        enabled: confirmDialog.nextEnabled,
        confirm: true,
      });
      setConfirmDialog(undefined);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PLUGIN_TRUST_REQUIRED') {
        setErrorText(t('trusted.policyDisabledAlert'));
      } else if (error instanceof ApiError && error.code === 'PLUGIN_BUSY') {
        setErrorText(
          confirmDialog.pluginId === 'atelier.git'
            ? t('error.gitBusy')
            : error.message || t('error.toggleFailed'),
        );
      } else {
        setErrorText(translateError(error, t('error.toggleFailed')));
      }
      setConfirmDialog(undefined);
    } finally {
      setConfirmSubmitting(false);
    }
  }

  const renderPluginRow = (item: ResolvedWorkbenchPlugin) => {
    const { manifest } = item;
    const Icon = resolvePluginIcon(manifest.icon);
    const title = manifest.titleKey
      ? translateUiMessage(manifest.titleKey)
      : (manifest.title ?? manifest.id);
    const description = manifest.descriptionKey
      ? translateUiMessage(manifest.descriptionKey)
      : (manifest.description ?? '');
    const pending = isPluginPending(manifest.id);
    const extRecord = manifest.tier === 'external' ? installedById.get(manifest.id) : undefined;

    const availabilityHint =
      item.availability === 'degraded'
        ? t('availability.webPreviewDegraded')
        : item.availability === 'unavailable'
          ? item.missingCapability === 'pty-terminal'
            ? t('availability.ptyUnavailable')
            : t('availability.desktopRequired')
          : undefined;

    const projectMode = toProjectOverrideMode(item.projectOverride);

    return (
      <div
        key={manifest.id}
        data-plugin-card={manifest.id}
        className="border-border bg-card flex items-start justify-between gap-4 rounded-xl border p-4"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="bg-muted text-foreground mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg">
            <Icon size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{title}</span>
              <Badge variant={manifest.tier === 'core' ? 'secondary' : 'outline'}>
                {t(`tier.${manifest.tier}`)}
              </Badge>
              {extRecord?.trustLevel === 'trusted-host' ? (
                <Badge variant="destructive">{t('trusted.badgeTrustedHost')}</Badge>
              ) : null}
              {item.availability !== 'available' ? (
                <Badge variant="outline">{t(`availability.${item.availability}`)}</Badge>
              ) : null}
              <span className="text-muted-foreground font-mono text-xs">{manifest.id}</span>
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">{description}</p>
            {availabilityHint ? (
              <p className="text-muted-foreground text-xs">{availabilityHint}</p>
            ) : null}
            {extRecord ? (
              <>
                <PluginDiagnosticsStrip
                  installed={extRecord}
                  workerDiagnostics={workerDiagnosticsById.get(extRecord.id)}
                />
                <div className="pt-1">
                  <ExternalPluginRowActions
                    installed={extRecord}
                    onUpgradeReady={(source, preview) => {
                      setInstallDialogSource(source);
                      setInstallDialogPreview(preview);
                      setInstallDialogAutoPreview(false);
                      setInstallDialogOpen(true);
                    }}
                    onError={(msg) => setErrorText(msg)}
                  />
                </div>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          {activeProjectId && manifest.toggleable ? (
            <Select
              value={projectMode}
              disabled={pending}
              onValueChange={(value) => {
                const nextEnabled = value === 'inherit' ? null : value === 'enabled';
                void applyPreferenceChange(item, nextEnabled, activeProjectId);
              }}
            >
              <SelectTrigger
                data-plugin-project-select={manifest.id}
                aria-label={`${title} · ${t('scope.label')}`}
                className="h-8 w-44 text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="inherit">
                  {t('scope.projectInherit', {
                    state: t(item.globalEnabled ? 'status.enabled' : 'status.disabled'),
                  })}
                </SelectItem>
                <SelectItem
                  value="enabled"
                  disabled={
                    extRecord?.trustLevel === 'trusted-host' && !preferences.allowTrustedHostPlugins
                  }
                >
                  {t('scope.projectEnabled')}
                </SelectItem>
                <SelectItem value="disabled">{t('scope.projectDisabled')}</SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <Switch
              checked={item.enabled}
              disabled={
                !manifest.toggleable ||
                pending ||
                (extRecord?.trustLevel === 'trusted-host' &&
                  !preferences.allowTrustedHostPlugins &&
                  !item.enabled)
              }
              aria-label={
                manifest.toggleable
                  ? t(item.enabled ? 'action.disable' : 'action.enable', { name: title })
                  : `${title} · ${t('status.coreLocked')}`
              }
              onCheckedChange={(checked) => void applyPreferenceChange(item, checked)}
            />
          )}
        </div>
      </div>
    );
  };

  const sectionOrder: readonly {
    key: Exclude<SectionBucket, 'external'>;
    titleKey: 'group.workspace' | 'group.tools' | 'group.manage' | 'group.contextual';
  }[] = [
    { key: 'workspace', titleKey: 'group.workspace' },
    { key: 'tools', titleKey: 'group.tools' },
    { key: 'manage', titleKey: 'group.manage' },
    { key: 'contextual', titleKey: 'group.contextual' },
  ];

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
                setErrorText(undefined);
                setConfirmDialog(undefined);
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

      {errorText ? (
        <div className="settings-notice settings-notice-error" role="alert">
          <span>{errorText}</span>
        </div>
      ) : null}

      <div
        data-trusted-host-policy-card="true"
        className="border-destructive/30 bg-destructive/5 flex items-start justify-between gap-4 rounded-xl border p-4"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="bg-destructive/15 text-destructive mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg">
            <ShieldAlert size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{t('trusted.policyTitle')}</span>
              <Badge variant="destructive">{t('trusted.badgeTrustedHost')}</Badge>
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {t('trusted.policyDescription')}
            </p>
          </div>
        </div>
        <div className="shrink-0 pt-0.5">
          <Switch
            checked={Boolean(preferences.allowTrustedHostPlugins)}
            disabled={trustPolicyMutation.isPending}
            aria-label={t('trusted.policyToggleLabel')}
            onCheckedChange={(checked) => void handleTrustPolicyChange(checked)}
          />
        </div>
      </div>

      <div
        data-plugin-dock-settings-card="true"
        className="border-border bg-card flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="bg-muted text-foreground mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg">
            {dockPosition === 'right' ? (
              <PanelRight size={18} aria-hidden="true" />
            ) : dockPosition === 'left' ? (
              <PanelLeft size={18} aria-hidden="true" />
            ) : (
              <PanelBottom size={18} aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <span className="text-sm font-medium">{t('dock.settingsTitle')}</span>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {t('dock.settingsDescription')}
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <Select
            value={dockPosition}
            onValueChange={(value) => {
              if (value === 'bottom' || value === 'right' || value === 'left') {
                pluginLayoutStore.setDockPosition(value);
              }
            }}
          >
            <SelectTrigger
              data-plugin-dock-position-select="true"
              aria-label={t('dock.settingsTitle')}
              className="h-8 w-40 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bottom">{t('dock.dropZone.bottom')}</SelectItem>
              <SelectItem value="right">{t('dock.dropZone.right')}</SelectItem>
              <SelectItem value="left">{t('dock.dropZone.left')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {sectionOrder.map(({ key, titleKey }) =>
        buckets[key].length > 0 ? (
          <div key={key} className="space-y-2.5">
            <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
              {t(titleKey)}
            </h3>
            <div className="space-y-2">{buckets[key].map(renderPluginRow)}</div>
          </div>
        ) : null,
      )}

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
            {t('group.external')}
          </h3>
          <div className="flex items-center gap-1.5">
            {installed.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-refresh-plugin-diagnostics="true"
                aria-label={t('diagnostics.refresh')}
                title={t('diagnostics.refresh')}
                disabled={diagnosticsQuery.isFetching}
                onClick={() => void diagnosticsQuery.refetch()}
              >
                <RefreshCw
                  size={13}
                  className={diagnosticsQuery.isFetching ? 'animate-spin' : undefined}
                  aria-hidden="true"
                />
              </Button>
            ) : null}
            {localInstalledCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-update-all-local-plugins="true"
                className="h-7 text-xs"
                disabled={updateAllLocalMutation.isPending}
                onClick={() => void handleUpdateAllLocal()}
              >
                <RefreshCw
                  size={13}
                  className={updateAllLocalMutation.isPending ? 'mr-1 animate-spin' : 'mr-1'}
                  aria-hidden="true"
                />
                {updateAllLocalMutation.isPending
                  ? t('external.updatingAllLocal')
                  : `${t('external.updateAllLocalButton')} (${localInstalledCount})`}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() => {
                setInstallDialogSource('');
                setInstallDialogPreview(undefined);
                setInstallDialogAutoPreview(false);
                setInstallDialogOpen(true);
              }}
            >
              <Plus size={13} className="mr-1" aria-hidden="true" />
              {t('external.installButton')}
            </Button>
          </div>
        </div>
        {batchUpdateResult ? (
          <div
            data-local-batch-update-result="true"
            className="border-border bg-muted/40 space-y-1.5 rounded-xl border px-3.5 py-2.5 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-medium">
                  {batchUpdateResult.updatedCount === 0 &&
                  batchUpdateResult.needsConfirmationCount === 0 &&
                  batchUpdateResult.failedCount === 0
                    ? t('external.updateAllLocalAllUpToDate', {
                        count: batchUpdateResult.total,
                      })
                    : t('external.updateAllLocalSummary', {
                        updated: batchUpdateResult.updatedCount,
                        upToDate: batchUpdateResult.upToDateCount,
                      })}
                </p>
                {batchUpdateResult.needsConfirmationCount > 0 ? (
                  <p className="text-muted-foreground font-medium">
                    {t('external.updateAllLocalNeedsConfirm', {
                      count: batchUpdateResult.needsConfirmationCount,
                    })}
                  </p>
                ) : null}
                {batchUpdateResult.failedCount > 0 ? (
                  <p className="text-destructive">
                    {t('external.updateAllLocalFailed', {
                      count: batchUpdateResult.failedCount,
                    })}
                  </p>
                ) : null}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('toast.close')}
                onClick={() => setBatchUpdateResult(undefined)}
              >
                <X size={13} aria-hidden="true" />
              </Button>
            </div>
            {batchUpdateResult.results.some(
              (item) => item.status === 'needs-confirmation' || item.status === 'failed',
            ) ? (
              <ul className="text-muted-foreground list-disc space-y-0.5 pl-4">
                {batchUpdateResult.results
                  .filter(
                    (item) => item.status === 'needs-confirmation' || item.status === 'failed',
                  )
                  .map((item) => (
                    <li key={item.pluginId}>
                      <span className="text-foreground font-medium">{item.name}</span>
                      {item.reason ? `：${item.reason}` : ''}
                    </li>
                  ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {buckets.external.length > 0 ? (
          <div className="space-y-2">{buckets.external.map(renderPluginRow)}</div>
        ) : (
          <div className="border-border bg-muted/30 flex items-center gap-3 rounded-xl border border-dashed p-4">
            <Puzzle size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
            <p className="text-muted-foreground text-xs leading-relaxed">{t('external.empty')}</p>
          </div>
        )}

        <div className="space-y-2 pt-2">
          <div className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
            <Sparkles size={13} aria-hidden="true" />
            <span>{t('external.officialExamplesHeading')}</span>
          </div>
          <div className="space-y-2">
            {OFFICIAL_PLUGIN_EXAMPLES.map((example) => {
              const isInstalled = installedById.has(example.id);
              return (
                <div
                  key={example.id}
                  data-official-plugin-example={example.id}
                  className="border-border bg-card flex items-center justify-between gap-4 rounded-xl border p-3.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{t(example.titleKey)}</span>
                      <Badge
                        variant={example.trustLevel === 'trusted-host' ? 'destructive' : 'outline'}
                      >
                        {t(
                          example.trustLevel === 'trusted-host'
                            ? 'trusted.badgeTrustedHost'
                            : 'trusted.badgeSandboxed',
                        )}
                      </Badge>
                      <span className="text-muted-foreground font-mono text-xs">{example.id}</span>
                    </div>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {t(example.descriptionKey)}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {isInstalled ? (
                      <Badge variant="secondary">{t('external.exampleInstalled')}</Badge>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-install-official-example={example.id}
                        className="h-8 shrink-0 text-xs whitespace-nowrap"
                        onClick={() => {
                          setInstallDialogSource(example.source);
                          setInstallDialogPreview(undefined);
                          setInstallDialogAutoPreview(true);
                          setInstallDialogOpen(true);
                        }}
                      >
                        <Download size={13} className="mr-1.5" aria-hidden="true" />
                        {t('external.installExampleButton')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <Dialog
        open={Boolean(confirmDialog)}
        onOpenChange={(open) => {
          if (!open && !confirmSubmitting) setConfirmDialog(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirmDialog?.kind === 'schedules'
                ? t('confirm.schedulesTitle')
                : t('confirm.terminalTitle')}
            </DialogTitle>
            <DialogDescription>
              {confirmDialog?.kind === 'schedules'
                ? t('confirm.schedulesDescription', { count: confirmDialog.activeCount })
                : t('confirm.terminalDescription', { count: confirmDialog?.activeCount ?? 1 })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={confirmSubmitting}
              onClick={() => setConfirmDialog(undefined)}
            >
              {wb('cancel')}
            </Button>
            <Button
              type="button"
              data-plugin-confirm="true"
              variant={confirmDialog?.kind === 'terminal' ? 'destructive' : 'default'}
              disabled={confirmSubmitting}
              onClick={() => void handleConfirmDisable()}
            >
              {confirmDialog?.kind === 'schedules'
                ? t('confirm.schedulesConfirm')
                : t('confirm.terminalConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
