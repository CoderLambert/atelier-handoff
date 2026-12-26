/**
 * @file 外部插件安装弹窗的本地目录扫描、多选批量预览与单条预览状态 Hook。
 * @implementation 维护本地目录扫描持久化、AbortController 竞态取消、多选状态与单条/批量预览执行。
 * @updated 2026-12-26T06:33:00-08:00
 */
import { useMemo, useRef, useState } from 'react';
import type {
  ExternalPluginPreviewResponse,
  ExternalPluginScanLocalResponse,
  ScannedLocalPlugin,
} from '@shared/plugins';
import { usePreviewExternalPlugin } from '@/use-query/plugins/use-preview-external-plugin';
import { useScanLocalPlugins } from '@/use-query/plugins/use-scan-local-plugins';
import { usePickProjectDirectory } from '@/use-query/projects/use-pick-project-directory';
import {
  isAbortError,
  summarizeBatchPreview,
  writeLastLocalScanDir,
  type BatchPluginEntry,
} from '../local-plugin-batch';
import type { BatchPanelPhase } from '../local-plugin-batch-panel';
import { runLocalBatchPreview } from './batch-runner';
import { formatExternalPluginError } from './catalog';

export function useLocalScanState(allowTrustedHostPlugins: boolean, fallbackError: string) {
  const [localDirPath, setLocalDirPath] = useState('');
  const [localScanResult, setLocalScanResult] = useState<ExternalPluginScanLocalResponse>();
  const [localScanning, setLocalScanning] = useState(false);
  const [localScanError, setLocalScanError] = useState<string>();
  const [localSelectedPaths, setLocalSelectedPaths] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [localSingleSource, setLocalSingleSource] = useState('');
  const [localSinglePreview, setLocalSinglePreview] = useState<ExternalPluginPreviewResponse>();
  const [localSinglePreviewing, setLocalSinglePreviewing] = useState(false);
  const [localSingleErrorText, setLocalSingleErrorText] = useState<string>();
  const [localSingleTrustedConfirmed, setLocalSingleTrustedConfirmed] = useState(false);
  const [localSingleInstalling, setLocalSingleInstalling] = useState(false);
  const [localBatchPhase, setLocalBatchPhase] = useState<BatchPanelPhase>('idle');
  const [localBatchEntries, setLocalBatchEntries] = useState<BatchPluginEntry[]>([]);
  const [localBatchTrustedConfirmed, setLocalBatchTrustedConfirmed] = useState(false);

  const localPreviewMutation = usePreviewExternalPlugin();
  const scanLocalMutation = useScanLocalPlugins();
  const pickDirectoryMutation = usePickProjectDirectory();

  const pickAbortRef = useRef<AbortController | null>(null);
  const localScanAbortRef = useRef<AbortController | null>(null);
  const localScanSeqRef = useRef(0);
  const localPreviewAbortRef = useRef<AbortController | null>(null);
  const localPreviewSeqRef = useRef(0);

  const localPreviewMutateRef = useRef(localPreviewMutation.mutateAsync);
  localPreviewMutateRef.current = localPreviewMutation.mutateAsync;
  const scanLocalMutateRef = useRef(scanLocalMutation.mutateAsync);
  scanLocalMutateRef.current = scanLocalMutation.mutateAsync;
  const fallbackErrorRef = useRef(fallbackError);
  fallbackErrorRef.current = fallbackError;

  function cancelLocalScanRequests() {
    localScanSeqRef.current += 1;
    pickAbortRef.current?.abort();
    pickAbortRef.current = null;
    localScanAbortRef.current?.abort();
    localScanAbortRef.current = null;
    setLocalScanning(false);
  }

  function cancelLocalPreviewRequests() {
    localPreviewSeqRef.current += 1;
    localPreviewAbortRef.current?.abort();
    localPreviewAbortRef.current = null;
    setLocalSinglePreviewing(false);
    setLocalBatchPhase((prev) => (prev === 'previewing' ? 'idle' : prev));
  }

  function resetLocalBatchState() {
    cancelLocalPreviewRequests();
    setLocalBatchPhase('idle');
    setLocalBatchEntries([]);
    setLocalBatchTrustedConfirmed(false);
  }

  function resetLocalState(
    savedDir: string,
    singleSource: string,
    singlePreview?: ExternalPluginPreviewResponse,
  ) {
    setLocalDirPath(savedDir);
    setLocalScanResult(undefined);
    setLocalScanError(undefined);
    setLocalSelectedPaths(new Set());
    setLocalSingleSource(singleSource);
    setLocalSinglePreview(singlePreview);
    setLocalSingleErrorText(undefined);
    setLocalSingleTrustedConfirmed(false);
    setLocalSingleInstalling(false);
    setLocalBatchPhase('idle');
    setLocalBatchEntries([]);
    setLocalBatchTrustedConfirmed(false);
  }

  async function inspectLocalSingleSource(targetSource: string) {
    const trimmed = targetSource.trim();
    if (!trimmed) return;
    resetLocalBatchState();
    const seq = ++localPreviewSeqRef.current;
    const controller = new AbortController();
    localPreviewAbortRef.current = controller;
    setLocalSingleSource(trimmed);
    setLocalSinglePreviewing(true);
    setLocalSingleErrorText(undefined);
    setLocalSingleTrustedConfirmed(false);
    try {
      const result = await localPreviewMutateRef.current({
        source: trimmed,
        signal: controller.signal,
      });
      if (controller.signal.aborted || localPreviewSeqRef.current !== seq) return;
      setLocalSinglePreview(result);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error) || localPreviewSeqRef.current !== seq) {
        return;
      }
      setLocalSinglePreview(undefined);
      setLocalSingleErrorText(formatExternalPluginError(error, fallbackErrorRef.current));
    } finally {
      if (localPreviewAbortRef.current === controller) localPreviewAbortRef.current = null;
      if (localPreviewSeqRef.current === seq) setLocalSinglePreviewing(false);
    }
  }

  async function scanLocalDirectoryPath(dirPath: string) {
    const trimmed = dirPath.trim();
    if (!trimmed) return;
    resetLocalBatchState();
    cancelLocalScanRequests();
    const seq = ++localScanSeqRef.current;
    const controller = new AbortController();
    localScanAbortRef.current = controller;
    setLocalDirPath(trimmed);
    setLocalScanning(true);
    setLocalScanError(undefined);
    setLocalSingleSource('');
    setLocalSinglePreview(undefined);
    setLocalSingleErrorText(undefined);
    setLocalSingleTrustedConfirmed(false);
    setLocalSelectedPaths(new Set());
    try {
      const scanned = await scanLocalMutateRef.current({
        path: trimmed,
        signal: controller.signal,
      });
      if (controller.signal.aborted || localScanSeqRef.current !== seq) return;
      const canonicalPath = scanned.rootPath.trim() || trimmed;
      writeLastLocalScanDir(canonicalPath);
      setLocalDirPath(canonicalPath);
      setLocalScanResult(scanned);
      if (scanned.plugins.length === 1 && scanned.plugins[0]) {
        void inspectLocalSingleSource(scanned.plugins[0].source);
      }
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error) || localScanSeqRef.current !== seq) {
        return;
      }
      setLocalScanResult(undefined);
      setLocalScanError(formatExternalPluginError(error, fallbackErrorRef.current));
    } finally {
      if (localScanAbortRef.current === controller) localScanAbortRef.current = null;
      if (localScanSeqRef.current === seq) setLocalScanning(false);
    }
  }

  async function handleBrowseAndScanLocal(isInstalling: boolean) {
    if (isInstalling) return;
    cancelLocalScanRequests();
    const controller = new AbortController();
    pickAbortRef.current = controller;
    setLocalScanError(undefined);
    setLocalScanning(true);
    try {
      const picked = await pickDirectoryMutation.mutateAsync(controller.signal);
      if (controller.signal.aborted) return;
      if (!picked.path) {
        setLocalScanning(false);
        return;
      }
      await scanLocalDirectoryPath(picked.path);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      setLocalScanning(false);
      setLocalScanError(formatExternalPluginError(error, fallbackErrorRef.current));
    } finally {
      if (pickAbortRef.current === controller) pickAbortRef.current = null;
    }
  }

  const selectedLocalPlugins = useMemo(
    () => localScanResult?.plugins.filter((item) => localSelectedPaths.has(item.path)) ?? [],
    [localScanResult, localSelectedPaths],
  );
  const allLocalSelected = Boolean(
    localScanResult &&
    localScanResult.plugins.length > 0 &&
    selectedLocalPlugins.length === localScanResult.plugins.length,
  );
  const batchSummary = useMemo(
    () => summarizeBatchPreview(localBatchEntries, allowTrustedHostPlugins),
    [localBatchEntries, allowTrustedHostPlugins],
  );

  function handleToggleSelectPlugin(item: ScannedLocalPlugin, isInstalling: boolean) {
    if (isInstalling) return;
    setLocalSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(item.path)) next.delete(item.path);
      else next.add(item.path);
      return next;
    });
    if (localBatchPhase !== 'idle') resetLocalBatchState();
  }

  function handleToggleSelectAll(isInstalling: boolean) {
    if (isInstalling || !localScanResult || localScanResult.plugins.length === 0) return;
    setLocalSelectedPaths(
      allLocalSelected ? new Set() : new Set(localScanResult.plugins.map((item) => item.path)),
    );
    if (localBatchPhase !== 'idle') resetLocalBatchState();
  }

  async function handleStartBatchPreview(isInstalling: boolean) {
    if (isInstalling || selectedLocalPlugins.length === 0) return;
    cancelLocalPreviewRequests();
    const seq = ++localPreviewSeqRef.current;
    const controller = new AbortController();
    localPreviewAbortRef.current = controller;
    setLocalSingleSource('');
    setLocalSinglePreview(undefined);
    setLocalSingleErrorText(undefined);
    setLocalSingleTrustedConfirmed(false);
    setLocalBatchTrustedConfirmed(false);
    await runLocalBatchPreview({
      selectedLocalPlugins,
      seq,
      controller,
      localPreviewSeqRef,
      localPreviewAbortRef,
      previewMutate: localPreviewMutateRef.current,
      fallbackError: fallbackErrorRef.current,
      setLocalBatchEntries,
      setLocalBatchPhase,
    });
  }

  return {
    localDirPath,
    localScanResult,
    setLocalScanResult,
    localScanning,
    localScanError,
    localSelectedPaths,
    setLocalSelectedPaths,
    selectedLocalPlugins,
    allLocalSelected,
    localSingleSource,
    localSinglePreview,
    localSinglePreviewing,
    localSingleErrorText,
    setLocalSingleErrorText,
    localSingleTrustedConfirmed,
    setLocalSingleTrustedConfirmed,
    localSingleInstalling,
    setLocalSingleInstalling,
    localBatchPhase,
    setLocalBatchPhase,
    localBatchEntries,
    setLocalBatchEntries,
    localBatchTrustedConfirmed,
    setLocalBatchTrustedConfirmed,
    batchSummary,
    cancelLocalScanRequests,
    cancelLocalPreviewRequests,
    resetLocalBatchState,
    resetLocalState,
    inspectLocalSingleSource,
    scanLocalDirectoryPath,
    handleBrowseAndScanLocal,
    handleToggleSelectPlugin,
    handleToggleSelectAll,
    handleStartBatchPreview,
  };
}
