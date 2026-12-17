/**
 * @file 渲染「设置 → 工作台插件」管理面板。
 * @implementation 分组展示核心/内置模块与已安装外部插件，呈现 availability 环境状态徽章，提供受单飞锁与二次确认弹窗（409 CONFIRMATION_REQUIRED / 活跃自动化任务提示）保护的开关控制。
 * @updated 2026-12-17T12:04:00+08:00
 */
import { useMemo, useState } from 'react';
import { Puzzle } from 'lucide-react';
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
import { Switch } from '@components/ui/switch';
import { translateError, translateUiMessage, useUiTranslation } from '@/i18n';
import {
  resolvePluginIcon,
  useWorkbenchPlugins,
  type ResolvedWorkbenchPlugin,
} from '@/app/plugins';
import { useSchedules } from '@/use-query/schedules/use-schedules';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';

interface PendingConfirmDialog {
  readonly pluginId: string;
  readonly kind: 'terminal' | 'schedules';
  readonly activeCount: number;
}

type SectionBucket = 'workspace' | 'tools' | 'manage' | 'contextual' | 'external';

function classifyBucket(item: ResolvedWorkbenchPlugin): SectionBucket {
  if (item.manifest.tier === 'external') return 'external';
  const group = item.manifest.contributes.rail?.group;
  if (group === 'workspace') return 'workspace';
  if (group === 'tools') return 'tools';
  if (group === 'manage') return 'manage';
  return 'contextual';
}

export function PluginSettingsPanel() {
  const { t } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');
  const bootstrap = useBootstrap();
  const schedules = useSchedules();
  const { plugins, isPluginPending, updatePluginPreference } = useWorkbenchPlugins({
    bootstrap: bootstrap.data,
  });

  const [errorText, setErrorText] = useState<string>();
  const [confirmDialog, setConfirmDialog] = useState<PendingConfirmDialog>();
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);

  const activeSchedulesCount = useMemo(
    () => (schedules.data ?? []).filter((task) => task.status === 'active').length,
    [schedules.data],
  );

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

  async function handleToggle(item: ResolvedWorkbenchPlugin, nextEnabled: boolean) {
    setErrorText(undefined);

    if (!nextEnabled && item.manifest.id === 'atelier.schedules' && activeSchedulesCount > 0) {
      setConfirmDialog({
        pluginId: item.manifest.id,
        kind: 'schedules',
        activeCount: activeSchedulesCount,
      });
      return;
    }

    try {
      await updatePluginPreference({
        pluginId: item.manifest.id,
        enabled: nextEnabled,
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONFIRMATION_REQUIRED') {
        const detailCount =
          typeof error.details?.activeCount === 'number' ? error.details.activeCount : undefined;
        const countMatch = detailCount === undefined ? /(\d+)/u.exec(error.message) : undefined;
        setConfirmDialog({
          pluginId: item.manifest.id,
          kind: item.manifest.id === 'atelier.schedules' ? 'schedules' : 'terminal',
          activeCount: detailCount ?? (countMatch?.[1] ? Number(countMatch[1]) : 1),
        });
        return;
      }
      if (error instanceof ApiError && error.code === 'PLUGIN_BUSY') {
        setErrorText(t('error.gitBusy'));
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
        enabled: false,
        confirm: true,
      });
      setConfirmDialog(undefined);
    } catch (error) {
      setErrorText(translateError(error, t('error.toggleFailed')));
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

    const availabilityHint =
      item.availability === 'degraded'
        ? t('availability.webPreviewDegraded')
        : item.availability === 'unavailable'
          ? item.missingCapability === 'pty-terminal'
            ? t('availability.ptyUnavailable')
            : t('availability.desktopRequired')
          : undefined;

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
              {item.availability !== 'available' ? (
                <Badge variant="outline">{t(`availability.${item.availability}`)}</Badge>
              ) : null}
              <span className="text-muted-foreground font-mono text-xs">{manifest.id}</span>
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">{description}</p>
            {availabilityHint ? (
              <p className="text-muted-foreground text-xs">{availabilityHint}</p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          <Switch
            checked={item.enabled}
            disabled={!manifest.toggleable || pending}
            aria-label={
              manifest.toggleable
                ? t(item.enabled ? 'action.disable' : 'action.enable', { name: title })
                : `${title} · ${t('status.coreLocked')}`
            }
            onCheckedChange={(checked) => void handleToggle(item, checked)}
          />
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
      <div className="settings-section-intro">
        <h2 id="settings-plugins-heading">{t('settings.heading')}</h2>
        <p>{t('settings.description')}</p>
      </div>

      {errorText ? (
        <div className="settings-notice settings-notice-error" role="alert">
          <span>{errorText}</span>
        </div>
      ) : null}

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
        <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          {t('group.external')}
        </h3>
        {buckets.external.length > 0 ? (
          <div className="space-y-2">{buckets.external.map(renderPluginRow)}</div>
        ) : (
          <div className="border-border bg-muted/30 flex items-center gap-3 rounded-xl border border-dashed p-4">
            <Puzzle size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
            <p className="text-muted-foreground text-xs leading-relaxed">{t('external.empty')}</p>
          </div>
        )}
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
    </div>
  );
}
