/**
 * @file 本地多选外部插件的批量预览与顺序容错安装执行辅助函数。
 * @implementation 封装串行预览 Abort 竞态防护与顺序容错安装状态更新，供安装弹窗状态 Hook 调用。
 * @updated 2026-12-26T06:30:00-08:00
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type {
  ExternalPluginPreviewResponse,
  ExternalPluginScanLocalResponse,
  InstalledExternalPlugin,
  ScannedLocalPlugin,
} from '@shared/plugins';
import {
  buildInstallRequestFromPreview,
  isAbortError,
  type BatchPluginEntry,
  type BatchPreviewSummary,
} from '../local-plugin-batch';
import type { BatchPanelPhase } from '../local-plugin-batch-panel';
import { formatExternalPluginError } from './catalog';

export interface RunBatchPreviewOptions {
  selectedLocalPlugins: ScannedLocalPlugin[];
  seq: number;
  controller: AbortController;
  localPreviewSeqRef: MutableRefObject<number>;
  localPreviewAbortRef: MutableRefObject<AbortController | null>;
  previewMutate: (input: {
    source: string;
    signal?: AbortSignal;
  }) => Promise<ExternalPluginPreviewResponse>;
  fallbackError: string;
  setLocalBatchEntries: Dispatch<SetStateAction<BatchPluginEntry[]>>;
  setLocalBatchPhase: Dispatch<SetStateAction<BatchPanelPhase>>;
}

export async function runLocalBatchPreview({
  selectedLocalPlugins,
  seq,
  controller,
  localPreviewSeqRef,
  localPreviewAbortRef,
  previewMutate,
  fallbackError,
  setLocalBatchEntries,
  setLocalBatchPhase,
}: RunBatchPreviewOptions): Promise<void> {
  const initialEntries: BatchPluginEntry[] = selectedLocalPlugins.map((plugin) => ({
    plugin,
    status: 'previewing',
  }));
  setLocalBatchEntries(initialEntries);
  setLocalBatchPhase('previewing');

  const working = [...initialEntries];
  try {
    for (let i = 0; i < working.length; i += 1) {
      if (controller.signal.aborted || localPreviewSeqRef.current !== seq) return;
      const current = working[i];
      if (!current) continue;
      try {
        const preview = await previewMutate({
          source: current.plugin.source,
          signal: controller.signal,
        });
        if (controller.signal.aborted || localPreviewSeqRef.current !== seq) return;
        working[i] = { ...current, status: 'ready', preview };
      } catch (error) {
        if (
          controller.signal.aborted ||
          isAbortError(error) ||
          localPreviewSeqRef.current !== seq
        ) {
          return;
        }
        working[i] = {
          ...current,
          status: 'preview-failed',
          error: formatExternalPluginError(error, fallbackError),
        };
      }
      setLocalBatchEntries([...working]);
    }
    if (!controller.signal.aborted && localPreviewSeqRef.current === seq) {
      setLocalBatchPhase('ready');
    }
  } finally {
    if (localPreviewAbortRef.current === controller) {
      localPreviewAbortRef.current = null;
    }
  }
}

export interface RunBatchInstallOptions {
  localBatchPhase: BatchPanelPhase;
  localBatchEntries: BatchPluginEntry[];
  localBatchTrustedConfirmed: boolean;
  batchSummary: BatchPreviewSummary;
  installingRef: MutableRefObject<boolean>;
  installMutate: (
    payload: ReturnType<typeof buildInstallRequestFromPreview>,
  ) => Promise<{ installed: InstalledExternalPlugin; upgraded: boolean }>;
  fallbackError: string;
  onInstalled?: (plugin: InstalledExternalPlugin) => void;
  setLocalBatchPhase: Dispatch<SetStateAction<BatchPanelPhase>>;
  setLocalBatchEntries: Dispatch<SetStateAction<BatchPluginEntry[]>>;
  setLocalScanResult: Dispatch<SetStateAction<ExternalPluginScanLocalResponse | undefined>>;
  setLocalSelectedPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
}

export async function runLocalBatchInstall({
  localBatchPhase,
  localBatchEntries,
  localBatchTrustedConfirmed,
  batchSummary,
  installingRef,
  installMutate,
  fallbackError,
  onInstalled,
  setLocalBatchPhase,
  setLocalBatchEntries,
  setLocalScanResult,
  setLocalSelectedPaths,
}: RunBatchInstallOptions): Promise<void> {
  if (installingRef.current || localBatchPhase !== 'ready' || !batchSummary.canStartInstall) {
    return;
  }
  if (batchSummary.trustedHostNeedsConfirmEntries.length > 0 && !localBatchTrustedConfirmed) {
    return;
  }

  installingRef.current = true;
  setLocalBatchPhase('installing');
  const working = [...localBatchEntries];
  const succeededVersions = new Map<string, string>();
  const succeededPaths = new Set<string>();

  try {
    for (let i = 0; i < working.length; i += 1) {
      const entry = working[i];
      if (!entry || entry.status !== 'ready' || !entry.preview) continue;

      working[i] = { ...entry, status: 'installing', error: undefined };
      setLocalBatchEntries([...working]);

      try {
        const payload = buildInstallRequestFromPreview(entry.plugin.source, entry.preview);
        const result = await installMutate(payload);
        working[i] = {
          ...entry,
          status: 'succeeded',
          installed: result.installed,
          upgraded: result.upgraded,
        };
        succeededVersions.set(entry.plugin.id, result.installed.manifest.version);
        succeededPaths.add(entry.plugin.path);
        onInstalled?.(result.installed);
      } catch (error) {
        working[i] = {
          ...entry,
          status: 'failed',
          error: formatExternalPluginError(error, fallbackError),
        };
      }
      setLocalBatchEntries([...working]);
    }

    if (succeededVersions.size > 0) {
      setLocalScanResult((prev) =>
        prev
          ? {
              ...prev,
              plugins: prev.plugins.map((item) => {
                const nextVersion = succeededVersions.get(item.id);
                return nextVersion ? { ...item, installedVersion: nextVersion } : item;
              }),
            }
          : prev,
      );
      setLocalSelectedPaths((prev) => {
        const next = new Set(prev);
        for (const p of succeededPaths) next.delete(p);
        return next;
      });
    }

    setLocalBatchPhase('done');
  } finally {
    installingRef.current = false;
  }
}
