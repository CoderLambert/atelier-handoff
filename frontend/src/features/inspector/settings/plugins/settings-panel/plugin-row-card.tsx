/**
 * @file 单个工作台插件设置行卡片组件。
 * @implementation 展示插件图标、等级/受信/环境徽章、诊断条、外部插件操作条以及全局开关或按项目三态覆写选择器。
 * @updated 2026-12-28T12:40:00-08:00
 */
import { createElement } from 'react';
import type {
  ExternalPluginPreviewResponse,
  InstalledExternalPlugin,
  PluginWorkerDiagnostics,
} from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { translateUiMessage, useUiTranslation } from '@/i18n';
import { resolvePluginIcon, type ResolvedWorkbenchPlugin } from '@/app/plugins';
import { ExternalPluginRowActions } from '../external-plugin-manager';
import { PluginDiagnosticsStrip } from '../plugin-diagnostics-strip';

type ProjectOverrideMode = 'inherit' | 'enabled' | 'disabled';

function toProjectOverrideMode(override: boolean | undefined): ProjectOverrideMode {
  if (override === true) return 'enabled';
  if (override === false) return 'disabled';
  return 'inherit';
}

export interface PluginRowCardProps {
  item: ResolvedWorkbenchPlugin;
  activeProjectId?: string;
  pending: boolean;
  allowTrustedHostPlugins: boolean;
  extRecord?: InstalledExternalPlugin;
  workerDiagnostics?: PluginWorkerDiagnostics;
  onApplyPreference(
    item: ResolvedWorkbenchPlugin,
    nextEnabled: boolean | null,
    projectId?: string,
  ): void;
  onUpgradeReady(source: string, preview: ExternalPluginPreviewResponse): void;
  onError(message: string): void;
}

export function PluginRowCard({
  item,
  activeProjectId,
  pending,
  allowTrustedHostPlugins,
  extRecord,
  workerDiagnostics,
  onApplyPreference,
  onUpgradeReady,
  onError,
}: PluginRowCardProps) {
  const { t } = useUiTranslation('plugins');
  const { manifest } = item;
  const title = manifest.titleKey
    ? translateUiMessage(manifest.titleKey)
    : (manifest.title ?? manifest.id);
  const description = manifest.descriptionKey
    ? translateUiMessage(manifest.descriptionKey)
    : (manifest.description ?? '');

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
      data-plugin-card={manifest.id}
      className="border-border bg-card flex items-start justify-between gap-4 rounded-xl border p-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="bg-muted text-foreground mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg">
          {createElement(resolvePluginIcon(manifest.icon), { size: 18, 'aria-hidden': true })}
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
              <PluginDiagnosticsStrip installed={extRecord} workerDiagnostics={workerDiagnostics} />
              <div className="pt-1">
                <ExternalPluginRowActions
                  installed={extRecord}
                  onUpgradeReady={onUpgradeReady}
                  onError={onError}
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
              onApplyPreference(item, nextEnabled, activeProjectId);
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
                disabled={extRecord?.trustLevel === 'trusted-host' && !allowTrustedHostPlugins}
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
                !allowTrustedHostPlugins &&
                !item.enabled)
            }
            aria-label={
              manifest.toggleable
                ? t(item.enabled ? 'action.disable' : 'action.enable', { name: title })
                : `${title} · ${t('status.coreLocked')}`
            }
            onCheckedChange={(checked) => onApplyPreference(item, checked)}
          />
        )}
      </div>
    </div>
  );
}
