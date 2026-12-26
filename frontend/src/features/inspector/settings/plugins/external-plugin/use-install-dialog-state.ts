/**
 * @file 外部插件安装弹窗的双模式（URL / 本地扫描）编排控制器 Hook。
 * @implementation 组合 useUrlSourceState 与 useLocalScanState，协调模式切换、单条/批量安装提交与弹窗生命周期。
 * @updated 2026-12-26T06:33:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import type {
  ExternalPluginPreviewResponse,
  InstalledExternalPlugin,
  ScannedLocalPlugin,
} from '@shared/plugins';
import { useUiTranslation } from '@/i18n';
import { useInstallExternalPlugin } from '@/use-query/plugins/use-install-external-plugin';
import {
  buildInstallRequestFromPreview,
  canDevReloadPreview,
  readLastLocalScanDir,
} from '../local-plugin-batch';
import { runLocalBatchInstall } from './batch-runner';
import { formatExternalPluginError } from './catalog';
import { useLocalScanState } from './use-local-scan-state';
import { useUrlSourceState } from './use-url-source-state';

export type SourceMode = 'url' | 'local';

export interface UseInstallDialogStateOptions {
  open: boolean;
  allowTrustedHostPlugins: boolean;
  initialSource: string;
  initialPreview?: ExternalPluginPreviewResponse;
  autoPreview: boolean;
  onOpenChange(open: boolean): void;
  onInstalled?(plugin: InstalledExternalPlugin): void;
}

export function useInstallDialogState({
  open,
  allowTrustedHostPlugins,
  initialSource,
  initialPreview,
  autoPreview,
  onOpenChange,
  onInstalled,
}: UseInstallDialogStateOptions) {
  const { t } = useUiTranslation('plugins');
  const fallbackError = t('error.toggleFailed');
  const [sourceMode, setSourceMode] = useState<SourceMode>('url');
  const installMutation = useInstallExternalPlugin();
  const installingRef = useRef(false);

  const url = useUrlSourceState(initialSource, initialPreview, fallbackError);
  const local = useLocalScanState(allowTrustedHostPlugins, fallbackError);

  useEffect(() => {
    if (!open) return;
    url.cancelUrlRequests();
    local.cancelLocalScanRequests();
    local.cancelLocalPreviewRequests();

    const savedDir = readLastLocalScanDir() ?? '';
    const trimmed = initialSource.trim();
    const isInitialLocal = trimmed.startsWith('local:') || initialPreview?.source.kind === 'local';

    setSourceMode(isInitialLocal ? 'local' : 'url');
    url.resetUrlState(
      isInitialLocal ? '' : initialSource,
      isInitialLocal ? undefined : initialPreview,
    );
    local.resetLocalState(
      savedDir,
      isInitialLocal ? initialSource : '',
      isInitialLocal ? initialPreview : undefined,
    );

    if (isInitialLocal) {
      if (autoPreview && !initialPreview && trimmed) void local.inspectLocalSingleSource(trimmed);
    } else if (autoPreview && !initialPreview && trimmed) {
      void url.inspectUrlSource(trimmed);
    }

    return () => {
      url.cancelUrlRequests();
      local.cancelLocalScanRequests();
      local.cancelLocalPreviewRequests();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSource, initialPreview, autoPreview]);

  const isInstalling =
    url.urlInstalling || local.localSingleInstalling || local.localBatchPhase === 'installing';

  const activeSinglePreview = sourceMode === 'url' ? url.urlPreview : local.localSinglePreview;
  const activeSingleTrustedConfirmed =
    sourceMode === 'url' ? url.urlTrustedConfirmed : local.localSingleTrustedConfirmed;
  const activeSingleIsTrustedHost = activeSinglePreview?.trustLevel === 'trusted-host';
  const activeSingleCanDevReload = activeSinglePreview
    ? canDevReloadPreview(activeSinglePreview)
    : false;
  const activeSingleNeedsTrustedConfirm = Boolean(
    activeSinglePreview && activeSingleIsTrustedHost && !activeSingleCanDevReload,
  );
  const activeSingleBlockedByPolicy = Boolean(
    activeSinglePreview && activeSingleIsTrustedHost && !allowTrustedHostPlugins,
  );

  function handleDialogOpenChange(next: boolean) {
    if (isInstalling) return;
    if (!next) {
      url.cancelUrlRequests();
      local.cancelLocalScanRequests();
      local.cancelLocalPreviewRequests();
    }
    onOpenChange(next);
  }

  function handleSwitchSourceMode(nextMode: SourceMode) {
    if (isInstalling || sourceMode === nextMode) return;
    if (nextMode === 'local') {
      url.cancelUrlRequests();
      setSourceMode('local');
      if (!local.localScanResult && !local.localScanning) {
        const persisted = local.localDirPath.trim() || readLastLocalScanDir() || '';
        if (persisted) void local.scanLocalDirectoryPath(persisted);
      }
    } else {
      local.cancelLocalScanRequests();
      local.cancelLocalPreviewRequests();
      setSourceMode('url');
    }
  }

  async function handlePreviewUrlInput() {
    const trimmed = url.urlSource.trim();
    if (!trimmed || url.urlInstalling) return;
    if (trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/u.test(trimmed)) {
      url.cancelUrlRequests();
      setSourceMode('local');
      await local.scanLocalDirectoryPath(trimmed);
      return;
    }
    await url.inspectUrlSource(trimmed);
  }

  async function handleConfirmBatchInstall() {
    await runLocalBatchInstall({
      localBatchPhase: local.localBatchPhase,
      localBatchEntries: local.localBatchEntries,
      localBatchTrustedConfirmed: local.localBatchTrustedConfirmed,
      batchSummary: local.batchSummary,
      installingRef,
      installMutate: installMutation.mutateAsync,
      fallbackError,
      onInstalled,
      setLocalBatchPhase: local.setLocalBatchPhase,
      setLocalBatchEntries: local.setLocalBatchEntries,
      setLocalScanResult: local.setLocalScanResult,
      setLocalSelectedPaths: local.setLocalSelectedPaths,
    });
  }

  async function handleConfirmSingleInstall() {
    if (
      installingRef.current ||
      !activeSinglePreview ||
      activeSingleBlockedByPolicy ||
      (activeSingleNeedsTrustedConfirm && !activeSingleTrustedConfirmed)
    ) {
      return;
    }
    const targetSource = sourceMode === 'url' ? url.urlSource : local.localSingleSource;
    const setError = sourceMode === 'url' ? url.setUrlErrorText : local.setLocalSingleErrorText;
    const setInstalling =
      sourceMode === 'url' ? url.setUrlInstalling : local.setLocalSingleInstalling;

    installingRef.current = true;
    setError(undefined);
    setInstalling(true);
    try {
      const result = await installMutation.mutateAsync(
        buildInstallRequestFromPreview(targetSource, activeSinglePreview),
      );
      onInstalled?.(result.installed);
      onOpenChange(false);
    } catch (error) {
      setError(formatExternalPluginError(error, fallbackError));
    } finally {
      installingRef.current = false;
      setInstalling(false);
    }
  }

  return {
    sourceMode,
    ...url,
    ...local,
    isInstalling,
    activeSinglePreview,
    activeSingleTrustedConfirmed,
    activeSingleCanDevReload,
    activeSingleNeedsTrustedConfirm,
    activeSingleBlockedByPolicy,
    handleDialogOpenChange,
    handleSwitchSourceMode,
    handleBrowseAndScanLocal: () => local.handleBrowseAndScanLocal(isInstalling),
    handlePreviewUrlInput,
    handleToggleSelectPlugin: (item: ScannedLocalPlugin) =>
      local.handleToggleSelectPlugin(item, isInstalling),
    handleToggleSelectAll: () => local.handleToggleSelectAll(isInstalling),
    handleStartBatchPreview: () => local.handleStartBatchPreview(isInstalling),
    handleConfirmBatchInstall,
    handleConfirmSingleInstall,
  };
}
