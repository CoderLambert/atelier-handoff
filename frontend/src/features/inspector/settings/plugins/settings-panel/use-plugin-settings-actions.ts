/**
 * @file 插件设置面板的偏好变更、受信策略切换、批量更新本地插件与禁用确认动作 Hook。
 * @implementation 集中处理 CONFIRMATION_REQUIRED、PLUGIN_TRUST_REQUIRED、PLUGIN_BUSY 等后端错误码映射。
 * @updated 2026-12-26T06:33:00-08:00
 */
import { useState } from 'react';
import type { ExternalPluginUpdateAllLocalResponse } from '@shared/plugins';
import { ApiError } from '@/api/client';
import { translateError, useUiTranslation } from '@/i18n';
import type { ResolvedWorkbenchPlugin } from '@/app/plugins';
import { useUpdateAllLocalPlugins } from '@/use-query/plugins/use-update-all-local-plugins';
import { useUpdatePluginTrustPolicy } from '@/use-query/plugins/use-update-plugin-trust-policy';
import type { PendingConfirmDialog } from './disable-confirm-dialog';

export interface UsePluginSettingsActionsOptions {
  activeSchedulesCount: number;
  updatePluginPreference(input: {
    pluginId: string;
    projectId?: string;
    enabled: boolean | null;
    confirm?: boolean;
  }): Promise<unknown>;
}

export function usePluginSettingsActions({
  activeSchedulesCount,
  updatePluginPreference,
}: UsePluginSettingsActionsOptions) {
  const { t } = useUiTranslation('plugins');
  const trustPolicyMutation = useUpdatePluginTrustPolicy();
  const updateAllLocalMutation = useUpdateAllLocalPlugins();

  const [errorText, setErrorText] = useState<string>();
  const [confirmDialog, setConfirmDialog] = useState<PendingConfirmDialog>();
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);
  const [batchUpdateResult, setBatchUpdateResult] =
    useState<ExternalPluginUpdateAllLocalResponse>();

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

  return {
    errorText,
    setErrorText,
    confirmDialog,
    setConfirmDialog,
    confirmSubmitting,
    batchUpdateResult,
    setBatchUpdateResult,
    trustPolicyPending: trustPolicyMutation.isPending,
    updateAllLocalPending: updateAllLocalMutation.isPending,
    handleUpdateAllLocal,
    handleTrustPolicyChange,
    applyPreferenceChange,
    handleConfirmDisable,
  };
}
