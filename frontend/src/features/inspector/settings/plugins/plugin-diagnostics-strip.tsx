/**
 * @file 在插件设置卡片中渲染单个外部插件的只读运行态诊断条。
 * @implementation 订阅 TrustedHostPluginLoader 渲染侧冷启/激活状态，并合并后端 Worker RPC/P95/崩溃统计，以紧凑只读徽章呈现。
 * @updated 2026-12-20T02:08:00-08:00
 */
import { useSyncExternalStore } from 'react';
import { Activity, AlertTriangle } from 'lucide-react';
import type { InstalledExternalPlugin, PluginWorkerDiagnostics } from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import { trustedPluginLoader } from '@/app/plugins/host-sdk/trusted-loader';
import { useUiTranslation } from '@/i18n';

export interface PluginDiagnosticsStripProps {
  readonly installed: InstalledExternalPlugin;
  readonly workerDiagnostics?: PluginWorkerDiagnostics;
}

export function PluginDiagnosticsStrip({
  installed,
  workerDiagnostics,
}: PluginDiagnosticsStripProps) {
  const { t } = useUiTranslation('plugins');
  // Subscribe so activation state & cold-start ms stay fresh without polling.
  useSyncExternalStore(
    trustedPluginLoader.subscribeState,
    trustedPluginLoader.getStateVersion,
    trustedPluginLoader.getStateVersion,
  );

  const clientDiag =
    installed.trustLevel === 'trusted-host'
      ? trustedPluginLoader.getPluginDiagnostics(installed.id)
      : undefined;

  const hasWorkerActivity = Boolean(
    workerDiagnostics &&
    (workerDiagnostics.running ||
      workerDiagnostics.callCount > 0 ||
      workerDiagnostics.crashCount > 0),
  );

  if (!clientDiag && !hasWorkerActivity) {
    return null;
  }

  const stateVariant =
    clientDiag?.state === 'failed' || clientDiag?.state === 'incompatible'
      ? 'destructive'
      : clientDiag?.state === 'active'
        ? 'secondary'
        : 'outline';

  const errorParts = [
    clientDiag?.incompatibleReason ?? clientDiag?.lastError ?? null,
    workerDiagnostics?.lastError ?? null,
  ].filter((part, idx, arr): part is string => Boolean(part) && arr.indexOf(part) === idx);
  const errorDetail = errorParts.length > 0 ? errorParts.join(' · ') : null;

  return (
    <div
      data-plugin-diagnostics={installed.id}
      className="text-muted-foreground flex flex-wrap items-center gap-1.5 pt-1 text-[11px]"
    >
      <Activity size={12} className="shrink-0" aria-hidden="true" />
      {clientDiag ? (
        <Badge variant={stateVariant} className="h-5 px-1.5 text-[10px]">
          {t(`diagnostics.state.${clientDiag.state}`)}
        </Badge>
      ) : null}
      {clientDiag && clientDiag.coldActivationMs !== null ? (
        <span className="font-mono">
          {t('diagnostics.coldActivation', { ms: clientDiag.coldActivationMs })}
        </span>
      ) : null}
      {workerDiagnostics?.running ? (
        <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
          {t('diagnostics.workerRunning')}
        </Badge>
      ) : null}
      {workerDiagnostics && workerDiagnostics.callCount > 0 ? (
        <span className="font-mono">
          {t('diagnostics.workerRpc', { calls: workerDiagnostics.callCount })}
        </span>
      ) : null}
      {workerDiagnostics && workerDiagnostics.p95LatencyMs !== null ? (
        <span className="font-mono">
          {t('diagnostics.workerP95', { ms: workerDiagnostics.p95LatencyMs })}
        </span>
      ) : null}
      {workerDiagnostics && workerDiagnostics.errorCount > 0 ? (
        <span className="text-destructive font-mono">
          {t('diagnostics.workerErrors', { count: workerDiagnostics.errorCount })}
        </span>
      ) : null}
      {workerDiagnostics && workerDiagnostics.crashCount > 0 ? (
        <span className="text-destructive font-mono">
          {t('diagnostics.workerCrashes', { count: workerDiagnostics.crashCount })}
        </span>
      ) : null}
      {errorDetail ? (
        <span
          className="text-destructive inline-flex max-w-full items-center gap-1 truncate"
          title={errorDetail}
          aria-label={errorDetail}
        >
          <AlertTriangle size={11} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{errorDetail}</span>
        </span>
      ) : null}
    </div>
  );
}
