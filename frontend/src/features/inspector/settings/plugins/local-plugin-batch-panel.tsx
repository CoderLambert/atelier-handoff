/**
 * @file 渲染本地插件批量预览授权汇总与顺序批量安装进度/结果面板。
 * @implementation 汇总展示已选插件的去重权限、Tier 2 受信宿主信任摘要与统一确认开关，并在批量安装期间及完成后逐项展示成功/失败状态。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { AlertCircle, CheckCircle2, Loader2, ShieldAlert, X } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { PERMISSION_LABEL_KEY } from './external-plugin-preview-card';
import {
  canDevReloadPreview,
  summarizeBatchPreview,
  type BatchPluginEntry,
} from './local-plugin-batch';
import { AppTooltip } from '@components/ui/tooltip';

export type BatchPanelPhase = 'idle' | 'previewing' | 'ready' | 'installing' | 'done';

export interface LocalPluginBatchPanelProps {
  phase: Exclude<BatchPanelPhase, 'idle'>;
  entries: readonly BatchPluginEntry[];
  allowTrustedHostPlugins: boolean;
  trustedConfirmed: boolean;
  onTrustedConfirmedChange(checked: boolean): void;
  onClose(): void;
}

export function LocalPluginBatchPanel({
  phase,
  entries,
  allowTrustedHostPlugins,
  trustedConfirmed,
  onTrustedConfirmedChange,
  onClose,
}: LocalPluginBatchPanelProps) {
  const { t, locale } = useUiTranslation('plugins');
  const nameSeparator = locale === 'zh-CN' ? '、' : ', ';
  const summary = summarizeBatchPreview(entries, allowTrustedHostPlugins);

  const previewDoneCount = entries.filter((entry) => entry.status !== 'previewing').length;
  const succeededCount = entries.filter((entry) => entry.status === 'succeeded').length;
  const failedCount = entries.filter(
    (entry) => entry.status === 'failed' || entry.status === 'preview-failed',
  ).length;
  const busy = phase === 'previewing' || phase === 'installing';

  const blockedNames = summary.policyBlockedEntries.map((e) => e.plugin.name).join(nameSeparator);
  const escalatingNames = summary.escalatingEntries.map((e) => e.plugin.name).join(nameSeparator);
  const trustedConfirmNames = summary.trustedHostNeedsConfirmEntries
    .map((e) => e.plugin.name)
    .join(nameSeparator);

  return (
    <div
      data-batch-plugin-panel="true"
      data-batch-phase={phase}
      className="border-border bg-muted/25 space-y-3.5 rounded-xl border p-4 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-foreground font-semibold">
          {phase === 'previewing'
            ? t('external.batchPreviewing', { done: previewDoneCount, total: entries.length })
            : t('external.batchPreviewHeading', { count: entries.length })}
        </div>
        {!busy ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2 text-xs whitespace-nowrap"
            onClick={onClose}
          >
            <X className="size-3.5" aria-hidden="true" />
            {t('external.batchBackToList')}
          </Button>
        ) : null}
      </div>

      {phase === 'done' ? (
        <div
          data-batch-install-summary="true"
          role="status"
          className={`rounded-lg border px-3 py-2 font-medium ${
            failedCount > 0
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-border bg-card/80 text-foreground'
          }`}
        >
          {failedCount === 0
            ? t('external.batchDoneAllSucceeded', { count: succeededCount })
            : t('external.batchDoneSummary', {
                succeeded: succeededCount,
                failed: failedCount,
              })}
        </div>
      ) : null}

      <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
        {entries.map((entry) => {
          const { plugin, preview, status, error, upgraded } = entry;
          const isTrustedHost = (preview?.trustLevel ?? plugin.trustLevel) === 'trusted-host';
          const isBlocked = Boolean(preview && isTrustedHost && !allowTrustedHostPlugins);
          const isDevReload = Boolean(preview && !isBlocked && canDevReloadPreview(preview));

          return (
            <div
              key={plugin.path}
              data-batch-item={plugin.id}
              data-batch-item-status={status}
              className="border-border/80 bg-card space-y-1 rounded-lg border px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-foreground font-medium">{plugin.name}</span>
                  <Badge variant="outline">{preview?.manifest.version ?? plugin.version}</Badge>
                  <Badge variant={isTrustedHost ? 'destructive' : 'outline'}>
                    {t(isTrustedHost ? 'trusted.badgeTrustedHost' : 'trusted.badgeSandboxed')}
                  </Badge>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {status === 'previewing' ? (
                    <Badge variant="outline" className="gap-1">
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                      {t('external.batchStatusPreviewing')}
                    </Badge>
                  ) : status === 'installing' ? (
                    <Badge variant="secondary" className="gap-1">
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                      {t('external.batchStatusInstalling')}
                    </Badge>
                  ) : status === 'succeeded' ? (
                    <Badge variant="secondary" className="gap-1 text-primary">
                      <CheckCircle2 className="size-3" aria-hidden="true" />
                      {t(
                        upgraded ? 'external.batchStatusUpgraded' : 'external.batchStatusInstalled',
                      )}
                    </Badge>
                  ) : status === 'failed' ? (
                    <Badge variant="destructive" className="gap-1">
                      <AlertCircle className="size-3" aria-hidden="true" />
                      {t('external.batchStatusFailed')}
                    </Badge>
                  ) : status === 'preview-failed' ? (
                    <Badge variant="destructive" className="gap-1">
                      <AlertCircle className="size-3" aria-hidden="true" />
                      {t('external.batchStatusPreviewFailed')}
                    </Badge>
                  ) : isBlocked ? (
                    <Badge variant="destructive">{t('external.batchStatusPolicyBlocked')}</Badge>
                  ) : isDevReload ? (
                    <Badge variant="secondary">{t('external.batchStatusReadyDevReload')}</Badge>
                  ) : preview?.existingVersion ? (
                    <Badge variant="secondary">
                      {t('external.batchStatusReadyUpgrade', {
                        current: preview.existingVersion,
                        next: preview.manifest.version,
                      })}
                    </Badge>
                  ) : (
                    <Badge variant="outline">{t('external.batchStatusReadyInstall')}</Badge>
                  )}
                </div>
              </div>
              {preview ? (
                <AppTooltip content={preview.packageDigest}>
                  <div className="text-muted-foreground truncate font-mono text-2xs">
                    {t('trusted.digestLabel')}: {preview.packageDigest.slice(0, 24)}…
                  </div>
                </AppTooltip>
              ) : null}
              {error ? (
                <p className="text-destructive text-2xs leading-relaxed" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {phase !== 'done' && summary.readyEntries.length > 0 ? (
        <div className="space-y-2">
          <div className="text-foreground font-medium">{t('external.batchPermissionsHeading')}</div>
          {summary.aggregatedPermissions.length === 0 ? (
            <p className="text-muted-foreground">{t('external.batchPermissionsNone')}</p>
          ) : (
            <ul className="space-y-1.5">
              {summary.aggregatedPermissions.map(({ permission, count, isAddedInAny }) => (
                <li key={permission} className="flex flex-wrap items-center gap-2">
                  <Badge variant={isAddedInAny ? 'destructive' : 'outline'} className="font-mono">
                    {permission}
                  </Badge>
                  <span className="text-muted-foreground">
                    {t(PERMISSION_LABEL_KEY[permission])}
                  </span>
                  {count > 1 ? (
                    <Badge variant="secondary">
                      {t('external.batchPermissionCount', { count })}
                    </Badge>
                  ) : null}
                  {isAddedInAny ? (
                    <Badge variant="destructive">{t('external.addedPermissionBadge')}</Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {phase !== 'done' && summary.policyBlockedEntries.length > 0 ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive rounded-lg border p-3 leading-relaxed"
        >
          {t('external.batchPolicyBlockedHint', { names: blockedNames })}
        </div>
      ) : null}

      {phase !== 'done' && summary.escalatingEntries.length > 0 ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive rounded-lg border p-3 font-medium leading-relaxed"
        >
          {t('external.batchEscalationHint', { names: escalatingNames })}
        </div>
      ) : null}

      {phase !== 'done' &&
      summary.trustedHostDevReloadEntries.length > 0 &&
      summary.trustedHostNeedsConfirmEntries.length === 0 &&
      summary.policyBlockedEntries.length === 0 ? (
        <div className="border-border bg-card/80 text-muted-foreground rounded-lg border p-3 leading-relaxed">
          {t('external.batchTrustedDevReloadHint')}
        </div>
      ) : null}

      {phase !== 'done' &&
      summary.trustedHostNeedsConfirmEntries.length > 0 &&
      summary.policyBlockedEntries.length === 0 ? (
        <div
          data-trusted-host-risk-box="true"
          className="border-destructive/50 bg-destructive/10 space-y-2.5 rounded-lg border p-3.5"
        >
          <div className="text-destructive flex items-center gap-1.5 font-semibold">
            <ShieldAlert size={14} aria-hidden="true" />
            <span>{t('trusted.riskHeading')}</span>
          </div>
          <p className="text-destructive/90 leading-relaxed">
            {t('external.batchTrustedHostSummary', {
              count: summary.trustedHostNeedsConfirmEntries.length,
              names: trustedConfirmNames,
            })}
          </p>
          <label className="text-foreground flex cursor-pointer items-center justify-between gap-3 pt-1">
            <span className="leading-snug">
              {t('external.batchTrustedHostCheckbox', {
                count: summary.trustedHostNeedsConfirmEntries.length,
              })}
            </span>
            <Switch
              checked={trustedConfirmed}
              disabled={busy}
              onCheckedChange={onTrustedConfirmedChange}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
