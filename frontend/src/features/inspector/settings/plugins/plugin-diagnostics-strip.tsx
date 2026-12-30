/**
 * @file 在插件设置卡片中渲染单个外部插件的只读运行态诊断条。
 * @implementation 订阅 TrustedHostPluginLoader 渲染侧冷启/激活状态，并合并 engines.atelier 兼容性校验与后端 Worker RPC/P95/崩溃/熔断倒计时统计，以紧凑只读徽章呈现。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useCallback, useSyncExternalStore } from 'react';
import { Activity, AlertTriangle, Clock } from 'lucide-react';
import {
  ATELIER_HOST_VERSION,
  checkAtelierEngineCompatibility,
  type InstalledExternalPlugin,
  type PluginWorkerDiagnostics,
} from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import { trustedPluginLoader } from '@/app/plugins/host-sdk/trusted-loader';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface PluginDiagnosticsAlerts {
  readonly engineIncompatible: {
    readonly requiredRange: string;
    readonly hostVersion: string;
    readonly reason: string;
  } | null;
  readonly circuitRemainingSeconds: number | null;
}

export function derivePluginDiagnosticsAlerts(
  installed: Pick<InstalledExternalPlugin, 'manifest'>,
  workerDiagnostics?: Pick<PluginWorkerDiagnostics, 'circuitOpenUntil'>,
  nowMs: number = Date.now(),
): PluginDiagnosticsAlerts {
  const requiredRange = installed.manifest.engines?.atelier;
  const compat = checkAtelierEngineCompatibility(ATELIER_HOST_VERSION, requiredRange);
  const engineIncompatible =
    !compat.compatible && requiredRange
      ? {
          requiredRange,
          hostVersion: ATELIER_HOST_VERSION,
          reason: compat.reason ?? `Requires Atelier ${requiredRange}`,
        }
      : null;

  const circuitOpenUntil = workerDiagnostics?.circuitOpenUntil ?? null;
  const circuitRemainingSeconds =
    circuitOpenUntil !== null && circuitOpenUntil > nowMs
      ? Math.max(1, Math.ceil((circuitOpenUntil - nowMs) / 1000))
      : null;

  return { engineIncompatible, circuitRemainingSeconds };
}

export function subscribeCircuitCountdown(
  circuitOpenUntil: number | null,
  onChange: () => void,
  now: () => number = Date.now,
  intervalMs = 1000,
): () => void {
  if (circuitOpenUntil === null || circuitOpenUntil <= now()) {
    return () => undefined;
  }
  const timer = setInterval(() => {
    onChange();
    if (now() >= circuitOpenUntil) {
      clearInterval(timer);
    }
  }, intervalMs);
  return () => clearInterval(timer);
}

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

  const circuitOpenUntil = workerDiagnostics?.circuitOpenUntil ?? null;
  const subscribeCountdown = useCallback(
    (onStoreChange: () => void) => subscribeCircuitCountdown(circuitOpenUntil, onStoreChange),
    [circuitOpenUntil],
  );
  const getRemainingSeconds = useCallback(() => {
    if (circuitOpenUntil === null) return null;
    const remainingMs = circuitOpenUntil - Date.now();
    return remainingMs > 0 ? Math.max(1, Math.ceil(remainingMs / 1000)) : null;
  }, [circuitOpenUntil]);
  const circuitRemainingSeconds = useSyncExternalStore(
    subscribeCountdown,
    getRemainingSeconds,
    () => null,
  );

  const clientDiag =
    installed.trustLevel === 'trusted-host'
      ? trustedPluginLoader.getPluginDiagnostics(installed.id)
      : undefined;

  const { engineIncompatible } = derivePluginDiagnosticsAlerts(installed, undefined, 0);

  const hasWorkerActivity = Boolean(
    workerDiagnostics &&
    (workerDiagnostics.running ||
      workerDiagnostics.callCount > 0 ||
      workerDiagnostics.crashCount > 0 ||
      circuitRemainingSeconds !== null),
  );

  if (!clientDiag && !hasWorkerActivity && !engineIncompatible) {
    return null;
  }

  const effectiveState = clientDiag?.state ?? (engineIncompatible ? 'incompatible' : undefined);

  const stateVariant =
    effectiveState === 'failed' || effectiveState === 'incompatible'
      ? 'destructive'
      : effectiveState === 'active'
        ? 'secondary'
        : 'outline';

  const engineHint = engineIncompatible
    ? t('diagnostics.engineIncompatibleHint', {
        required: engineIncompatible.requiredRange,
        current: engineIncompatible.hostVersion,
      })
    : null;

  const unapprovedDigest =
    installed.trustLevel === 'trusted-host' &&
    (!installed.trustedApprovedDigest ||
      installed.trustedApprovedDigest !== installed.packageDigest);

  const inactiveReason =
    effectiveState === 'inactive'
      ? unapprovedDigest
        ? 'unapproved-digest'
        : (clientDiag?.inactiveReason ?? null)
      : null;

  const inactiveHint =
    inactiveReason === 'unapproved-digest'
      ? t('diagnostics.inactiveReason.unapprovedDigest')
      : inactiveReason === 'disabled-in-project'
        ? t('diagnostics.inactiveReason.disabledInProject')
        : inactiveReason === 'policy-disabled'
          ? t('diagnostics.inactiveReason.policyDisabled')
          : inactiveReason === 'missing-ui-bundle'
            ? t('diagnostics.inactiveReason.missingUiBundle')
            : inactiveReason === 'loading'
              ? t('diagnostics.inactiveReason.loading')
              : null;

  const errorParts = [
    engineHint ?? clientDiag?.incompatibleReason ?? clientDiag?.lastError ?? null,
    unapprovedDigest ? t('diagnostics.inactiveReason.unapprovedDigest') : null,
    workerDiagnostics?.lastError ?? null,
  ].filter((part, idx, arr): part is string => Boolean(part) && arr.indexOf(part) === idx);
  const errorDetail = errorParts.length > 0 ? errorParts.join(' · ') : null;

  return (
    <div
      data-plugin-diagnostics={installed.id}
      className="text-muted-foreground flex flex-wrap items-center gap-1.5 pt-1 text-2xs"
    >
      <Activity size={12} className="shrink-0" aria-hidden="true" />
      {effectiveState ? (
        <Badge variant={stateVariant} className="h-5 px-1.5 text-2xs">
          {t(`diagnostics.state.${effectiveState}`)}
        </Badge>
      ) : null}
      {inactiveHint && !unapprovedDigest ? (
        <AppTooltip content={inactiveHint}>
          <span className="text-muted-foreground">{inactiveHint}</span>
        </AppTooltip>
      ) : null}
      {clientDiag && clientDiag.coldActivationMs !== null ? (
        <span className="font-mono">
          {t('diagnostics.coldActivation', { ms: clientDiag.coldActivationMs })}
        </span>
      ) : null}
      {workerDiagnostics?.running ? (
        <Badge variant="outline" className="h-5 px-1.5 text-2xs">
          {t('diagnostics.workerRunning')}
        </Badge>
      ) : null}
      {circuitRemainingSeconds !== null ? (
        <Badge variant="destructive" className="h-5 gap-1 px-1.5 font-mono text-2xs">
          <Clock size={10} className="shrink-0" aria-hidden="true" />
          {t('diagnostics.circuitOpen', { seconds: circuitRemainingSeconds })}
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
        <AppTooltip content={errorDetail}>
          <span
            className="text-destructive inline-flex max-w-full items-center gap-1 truncate"
            aria-label={errorDetail}
          >
            <AlertTriangle size={11} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{errorDetail}</span>
          </span>
        </AppTooltip>
      ) : null}
    </div>
  );
}
