/**
 * @file ExtensionsSidebar 的扩展启用/配置/安装/卸载/重启与安装命令复制状态 Hook。
 * @implementation 从 ExtensionsSidebar.tsx 拆分 RPC 操作封装、忙碌状态追踪与安装耗时计时器。
 * @updated 2026-12-29T23:44:00-08:00
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type {
  AtelierHostSDK,
  EditorExtensionRuntimeItem,
  EditorExtensionScope,
} from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { copyText } from '../types';

export interface UseExtensionsActionsParams {
  readonly sdk: AtelierHostSDK;
  readonly extApi: NonNullable<AtelierHostSDK['workbench']>['editorExtensions'];
  readonly projectId: string | null;
  readonly scope: EditorExtensionScope;
  readonly items: readonly EditorExtensionRuntimeItem[];
  readonly applyUpdatedItem: (updated: EditorExtensionRuntimeItem) => void;
  readonly resolveManifestText: (key: string) => string;
  readonly setDraftInputs: Dispatch<SetStateAction<Readonly<Record<string, string>>>>;
  readonly setConfirmUninstallId: Dispatch<SetStateAction<string | null>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function useExtensionsActions({
  sdk,
  extApi,
  projectId,
  scope,
  items,
  applyUpdatedItem,
  resolveManifestText,
  setDraftInputs,
  setConfirmUninstallId,
  t,
}: UseExtensionsActionsParams) {
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [copiedHintId, setCopiedHintId] = useState<string | null>(null);
  const copyHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [installingSince, setInstallingSince] = useState<Readonly<Record<string, number>>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyHintTimerRef.current) clearTimeout(copyHintTimerRef.current);
    };
  }, []);

  const handleCopyInstallHint = useCallback((id: string, cmd: string) => {
    void copyText(cmd)
      .then(() => {
        if (!isMountedRef.current) return;
        setCopiedHintId(id);
        if (copyHintTimerRef.current) clearTimeout(copyHintTimerRef.current);
        copyHintTimerRef.current = setTimeout(() => {
          copyHintTimerRef.current = null;
          setCopiedHintId((prev) => (prev === id ? null : prev));
        }, 1600);
      })
      .catch(() => undefined);
  }, []);

  const withBusy = useCallback(async (extensionId: string, action: () => Promise<void>) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      next.add(extensionId);
      return next;
    });
    try {
      await action();
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(extensionId);
        return next;
      });
    }
  }, []);

  const handleSetEnabled = useCallback(
    (extensionId: string, targetScope: EditorExtensionScope, enabled: boolean | null) => {
      if (!extApi) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.setEnabled({
          extensionId,
          scope: targetScope,
          enabled,
          projectId: projectId ?? null,
        });
        if (res.ok) {
          applyUpdatedItem(res.data);
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy],
  );

  const handleUpdateSetting = useCallback(
    (extensionId: string, key: string, value: unknown) => {
      if (!extApi) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.updateSettings({
          extensionId,
          scope,
          projectId: projectId ?? null,
          patch: { [key]: value },
        });
        if (res.ok) {
          applyUpdatedItem(res.data);
          const draftKey = `${extensionId}:${key}`;
          setDraftInputs((prev) => {
            if (!(draftKey in prev)) return prev;
            const next = { ...prev };
            delete next[draftKey];
            return next;
          });
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, scope, sdk.ui, setDraftInputs, t, withBusy],
  );

  const handleInstall = useCallback(
    (extensionId: string) => {
      if (!extApi) return;
      const startedAt = Date.now();
      setNowMs(startedAt);
      setInstallingSince((prev) => ({ ...prev, [extensionId]: startedAt }));
      void withBusy(extensionId, async () => {
        try {
          const res = await extApi.install({ extensionId, projectId });
          if (res.ok) {
            applyUpdatedItem(res.data);
            sdk.ui.toast({
              message: t('extensions.installedToast', {
                name: resolveManifestText(res.data.manifest.nameKey),
              }),
              tone: 'success',
              durationMs: 2200,
            });
          } else {
            sdk.ui.toast({
              message: res.message ?? t('extensions.actionFailed'),
              tone: 'error',
              durationMs: 2600,
            });
          }
        } finally {
          setInstallingSince((prev) => {
            if (!(extensionId in prev)) return prev;
            const next = { ...prev };
            delete next[extensionId];
            return next;
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, resolveManifestText, sdk.ui, t, withBusy],
  );

  const handleUninstall = useCallback(
    (extensionId: string) => {
      if (!extApi) return;
      setConfirmUninstallId(null);
      void withBusy(extensionId, async () => {
        const res = await extApi.uninstall({ extensionId, projectId });
        if (res.ok) {
          applyUpdatedItem(res.data);
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, setConfirmUninstallId, t, withBusy],
  );

  const handleRestart = useCallback(
    (extensionId: string) => {
      if (!extApi || !projectId) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.restart({ extensionId, projectId });
        if (res.ok) {
          applyUpdatedItem(res.data);
          sdk.ui.toast({
            message: t('extensions.restarted'),
            tone: 'info',
            durationMs: 2000,
          });
        } else {
          sdk.ui.toast({
            message: res.message ?? t('extensions.actionFailed'),
            tone: 'error',
            durationMs: 2600,
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy],
  );

  const serverInstallingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of items) {
      if (item.installState === 'installing') ids.add(item.manifest.id);
    }
    return ids;
  }, [items]);

  useEffect(() => {
    setInstallingSince((prev) => {
      let changed = false;
      const next = { ...prev };
      const ts = Date.now();
      for (const id of serverInstallingIds) {
        if (!(id in next)) {
          next[id] = ts;
          changed = true;
        }
      }
      for (const id of Object.keys(next)) {
        if (!serverInstallingIds.has(id) && !busyIds.has(id)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [busyIds, serverInstallingIds]);

  const activeInstallingIds = useMemo(() => {
    const ids = new Set<string>(Object.keys(installingSince));
    for (const id of serverInstallingIds) {
      ids.add(id);
    }
    return ids;
  }, [installingSince, serverInstallingIds]);

  useEffect(() => {
    if (activeInstallingIds.size === 0) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeInstallingIds]);

  return {
    busyIds,
    copiedHintId,
    installingSince,
    nowMs,
    handleCopyInstallHint,
    handleSetEnabled,
    handleUpdateSetting,
    handleInstall,
    handleUninstall,
    handleRestart,
  };
}
