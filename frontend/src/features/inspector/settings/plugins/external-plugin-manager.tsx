/**
 * @file 提供外部独立插件的安装/升级预览弹窗、官方示例目录与卸载确认弹窗组件。
 * @implementation 承接 GitHub URL 与本地目录扫描双模式严格隔离的请求作用域、本地扫描目录 localStorage 持久化与自动回填重扫、多选批量预览授权与顺序容错安装，以及单条安全预览与卸载流程。
 * @updated 2026-12-18T17:58:00+08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FolderOpen,
  FolderSearch,
  Globe,
  Layers,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  ExternalPluginPreviewResponse,
  ExternalPluginScanLocalResponse,
  InstalledExternalPlugin,
  PluginTrustLevel,
  ScannedLocalPlugin,
} from '@shared/plugins';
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
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';
import { ApiError } from '@/api/client';
import { translateError, useUiTranslation } from '@/i18n';
import { useCheckExternalPluginUpdate } from '@/use-query/plugins/use-check-external-plugin-update';
import { useInstallExternalPlugin } from '@/use-query/plugins/use-install-external-plugin';
import { usePreviewExternalPlugin } from '@/use-query/plugins/use-preview-external-plugin';
import { useScanLocalPlugins } from '@/use-query/plugins/use-scan-local-plugins';
import { useUninstallExternalPlugin } from '@/use-query/plugins/use-uninstall-external-plugin';
import { usePickProjectDirectory } from '@/use-query/projects/use-pick-project-directory';
import { ExternalPluginPreviewCard } from './external-plugin-preview-card';
import {
  buildInstallRequestFromPreview,
  canDevReloadPreview,
  classifyScannedPluginStatus,
  isAbortError,
  readLastLocalScanDir,
  summarizeBatchPreview,
  writeLastLocalScanDir,
  type BatchPluginEntry,
} from './local-plugin-batch';
import { LocalPluginBatchPanel, type BatchPanelPhase } from './local-plugin-batch-panel';

function formatExternalPluginError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message.trim()) {
    return error.message;
  }
  return translateError(error, fallback);
}

export type OfficialExampleTitleKey =
  | 'external.example.todoKanban.title'
  | 'external.example.codeExplorerIde.title'
  | 'external.example.agentGuard.title'
  | 'external.example.projectMemory.title'
  | 'external.example.taskRunner.title'
  | 'external.example.gitReleasePilot.title'
  | 'external.example.notifyHub.title';

export type OfficialExampleDescriptionKey =
  | 'external.example.todoKanban.description'
  | 'external.example.codeExplorerIde.description'
  | 'external.example.agentGuard.description'
  | 'external.example.projectMemory.description'
  | 'external.example.taskRunner.description'
  | 'external.example.gitReleasePilot.description'
  | 'external.example.notifyHub.description';

export interface OfficialPluginExample {
  readonly id: string;
  readonly source: string;
  readonly trustLevel: PluginTrustLevel;
  readonly titleKey: OfficialExampleTitleKey;
  readonly descriptionKey: OfficialExampleDescriptionKey;
}

const OFFICIAL_REPO_BASE =
  'https://github.com/CoderLambert/atelier-handoff/tree/feat/workbench-plugin-system/examples/plugins';

export const OFFICIAL_PLUGIN_EXAMPLES: readonly OfficialPluginExample[] = [
  {
    id: 'community.todo-kanban',
    source: `${OFFICIAL_REPO_BASE}/todo-kanban`,
    trustLevel: 'sandboxed',
    titleKey: 'external.example.todoKanban.title',
    descriptionKey: 'external.example.todoKanban.description',
  },
  {
    id: 'community.code-explorer-ide',
    source: `${OFFICIAL_REPO_BASE}/code-explorer-ide`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.codeExplorerIde.title',
    descriptionKey: 'external.example.codeExplorerIde.description',
  },
  {
    id: 'community.agent-guard',
    source: `${OFFICIAL_REPO_BASE}/agent-guard`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.agentGuard.title',
    descriptionKey: 'external.example.agentGuard.description',
  },
  {
    id: 'community.project-memory',
    source: `${OFFICIAL_REPO_BASE}/project-memory`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.projectMemory.title',
    descriptionKey: 'external.example.projectMemory.description',
  },
  {
    id: 'community.task-runner',
    source: `${OFFICIAL_REPO_BASE}/task-runner`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.taskRunner.title',
    descriptionKey: 'external.example.taskRunner.description',
  },
  {
    id: 'community.git-release-pilot',
    source: `${OFFICIAL_REPO_BASE}/git-release-pilot`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.gitReleasePilot.title',
    descriptionKey: 'external.example.gitReleasePilot.description',
  },
  {
    id: 'community.notify-hub',
    source: `${OFFICIAL_REPO_BASE}/notify-hub`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.notifyHub.title',
    descriptionKey: 'external.example.notifyHub.description',
  },
];

type SourceMode = 'url' | 'local';

export interface ExternalPluginInstallDialogProps {
  open: boolean;
  allowTrustedHostPlugins?: boolean;
  initialSource?: string;
  initialPreview?: ExternalPluginPreviewResponse;
  autoPreview?: boolean;
  onOpenChange(open: boolean): void;
  onInstalled?(plugin: InstalledExternalPlugin): void;
}

export function ExternalPluginInstallDialog({
  open,
  allowTrustedHostPlugins = false,
  initialSource = '',
  initialPreview,
  autoPreview = false,
  onOpenChange,
  onInstalled,
}: ExternalPluginInstallDialogProps) {
  const { t } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');
  const [sourceMode, setSourceMode] = useState<SourceMode>('url');

  // --- URL Tab isolated state ---
  const [urlSource, setUrlSource] = useState(initialSource);
  const [urlPreview, setUrlPreview] = useState<ExternalPluginPreviewResponse | undefined>(
    initialPreview,
  );
  const [urlPreviewing, setUrlPreviewing] = useState(false);
  const [urlErrorText, setUrlErrorText] = useState<string>();
  const [urlTrustedConfirmed, setUrlTrustedConfirmed] = useState(false);
  const [urlInstalling, setUrlInstalling] = useState(false);

  // --- Local Scan Tab isolated state ---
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

  // --- Local Batch Preview & Sequential Install state ---
  const [localBatchPhase, setLocalBatchPhase] = useState<BatchPanelPhase>('idle');
  const [localBatchEntries, setLocalBatchEntries] = useState<BatchPluginEntry[]>([]);
  const [localBatchTrustedConfirmed, setLocalBatchTrustedConfirmed] = useState(false);

  const urlPreviewMutation = usePreviewExternalPlugin();
  const localPreviewMutation = usePreviewExternalPlugin();
  const installMutation = useInstallExternalPlugin();
  const scanLocalMutation = useScanLocalPlugins();
  const pickDirectoryMutation = usePickProjectDirectory();

  const urlAbortRef = useRef<AbortController | null>(null);
  const urlSeqRef = useRef(0);
  const pickAbortRef = useRef<AbortController | null>(null);
  const localScanAbortRef = useRef<AbortController | null>(null);
  const localScanSeqRef = useRef(0);
  const localPreviewAbortRef = useRef<AbortController | null>(null);
  const localPreviewSeqRef = useRef(0);
  const installingRef = useRef(false);

  const urlPreviewMutateRef = useRef(urlPreviewMutation.mutateAsync);
  urlPreviewMutateRef.current = urlPreviewMutation.mutateAsync;
  const localPreviewMutateRef = useRef(localPreviewMutation.mutateAsync);
  localPreviewMutateRef.current = localPreviewMutation.mutateAsync;
  const scanLocalMutateRef = useRef(scanLocalMutation.mutateAsync);
  scanLocalMutateRef.current = scanLocalMutation.mutateAsync;
  const fallbackErrorRef = useRef(t('error.toggleFailed'));
  fallbackErrorRef.current = t('error.toggleFailed');

  function cancelUrlRequests() {
    urlSeqRef.current += 1;
    urlAbortRef.current?.abort();
    urlAbortRef.current = null;
    setUrlPreviewing(false);
  }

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

  async function inspectUrlSource(targetSource: string) {
    const trimmed = targetSource.trim();
    if (!trimmed) return;
    cancelUrlRequests();
    const seq = ++urlSeqRef.current;
    const controller = new AbortController();
    urlAbortRef.current = controller;
    setUrlPreviewing(true);
    setUrlErrorText(undefined);
    setUrlTrustedConfirmed(false);
    try {
      const result = await urlPreviewMutateRef.current({
        source: trimmed,
        signal: controller.signal,
      });
      if (controller.signal.aborted || urlSeqRef.current !== seq) return;
      setUrlPreview(result);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error) || urlSeqRef.current !== seq) return;
      setUrlPreview(undefined);
      setUrlErrorText(formatExternalPluginError(error, fallbackErrorRef.current));
    } finally {
      if (urlAbortRef.current === controller) {
        urlAbortRef.current = null;
      }
      if (urlSeqRef.current === seq) {
        setUrlPreviewing(false);
      }
    }
  }

  async function inspectLocalSingleSource(targetSource: string) {
    const trimmed = targetSource.trim();
    if (!trimmed) return;
    cancelLocalPreviewRequests();
    const seq = ++localPreviewSeqRef.current;
    const controller = new AbortController();
    localPreviewAbortRef.current = controller;
    setLocalBatchPhase('idle');
    setLocalBatchEntries([]);
    setLocalBatchTrustedConfirmed(false);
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
      if (localPreviewAbortRef.current === controller) {
        localPreviewAbortRef.current = null;
      }
      if (localPreviewSeqRef.current === seq) {
        setLocalSinglePreviewing(false);
      }
    }
  }

  async function scanLocalDirectoryPath(dirPath: string) {
    const trimmed = dirPath.trim();
    if (!trimmed) return;
    cancelLocalPreviewRequests();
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
    setLocalBatchPhase('idle');
    setLocalBatchEntries([]);
    setLocalBatchTrustedConfirmed(false);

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
      if (scanned.plugins.length === 1) {
        const only = scanned.plugins[0];
        if (only) {
          void inspectLocalSingleSource(only.source);
        }
      }
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error) || localScanSeqRef.current !== seq) {
        return;
      }
      setLocalScanResult(undefined);
      setLocalScanError(formatExternalPluginError(error, fallbackErrorRef.current));
    } finally {
      if (localScanAbortRef.current === controller) {
        localScanAbortRef.current = null;
      }
      if (localScanSeqRef.current === seq) {
        setLocalScanning(false);
      }
    }
  }

  useEffect(() => {
    if (!open) return;
    cancelUrlRequests();
    cancelLocalScanRequests();
    cancelLocalPreviewRequests();

    const savedDir = readLastLocalScanDir() ?? '';
    const trimmed = initialSource.trim();
    const isInitialLocal = trimmed.startsWith('local:') || initialPreview?.source.kind === 'local';

    setSourceMode(isInitialLocal ? 'local' : 'url');
    setUrlSource(isInitialLocal ? '' : initialSource);
    setUrlPreview(isInitialLocal ? undefined : initialPreview);
    setUrlErrorText(undefined);
    setUrlTrustedConfirmed(false);
    setUrlInstalling(false);

    setLocalDirPath(savedDir);
    setLocalScanResult(undefined);
    setLocalScanError(undefined);
    setLocalSelectedPaths(new Set());
    setLocalSingleSource(isInitialLocal ? initialSource : '');
    setLocalSinglePreview(isInitialLocal ? initialPreview : undefined);
    setLocalSingleErrorText(undefined);
    setLocalSingleTrustedConfirmed(false);
    setLocalSingleInstalling(false);
    setLocalBatchPhase('idle');
    setLocalBatchEntries([]);
    setLocalBatchTrustedConfirmed(false);

    if (isInitialLocal) {
      if (autoPreview && !initialPreview && trimmed) {
        void inspectLocalSingleSource(trimmed);
      }
    } else if (autoPreview && !initialPreview && trimmed) {
      void inspectUrlSource(trimmed);
    }

    return () => {
      cancelUrlRequests();
      cancelLocalScanRequests();
      cancelLocalPreviewRequests();
    };
  }, [open, initialSource, initialPreview, autoPreview]);

  const localBatchInstalling = localBatchPhase === 'installing';
  const isInstalling = urlInstalling || localSingleInstalling || localBatchInstalling;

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

  const activeSinglePreview = sourceMode === 'url' ? urlPreview : localSinglePreview;
  const activeSingleTrustedConfirmed =
    sourceMode === 'url' ? urlTrustedConfirmed : localSingleTrustedConfirmed;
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
      cancelUrlRequests();
      cancelLocalScanRequests();
      cancelLocalPreviewRequests();
    }
    onOpenChange(next);
  }

  function handleSwitchSourceMode(nextMode: SourceMode) {
    if (isInstalling || sourceMode === nextMode) return;
    if (nextMode === 'local') {
      cancelUrlRequests();
      setSourceMode('local');
      if (!localScanResult && !localScanning) {
        const persisted = localDirPath.trim() || readLastLocalScanDir() || '';
        if (persisted) {
          void scanLocalDirectoryPath(persisted);
        }
      }
    } else {
      cancelLocalScanRequests();
      cancelLocalPreviewRequests();
      setSourceMode('url');
    }
  }

  async function handleBrowseAndScanLocal() {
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
      setLocalScanError(formatExternalPluginError(error, t('error.toggleFailed')));
    } finally {
      if (pickAbortRef.current === controller) {
        pickAbortRef.current = null;
      }
    }
  }

  async function handlePreviewUrlInput() {
    const trimmed = urlSource.trim();
    if (!trimmed || urlInstalling) return;
    if (trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/u.test(trimmed)) {
      cancelUrlRequests();
      setSourceMode('local');
      await scanLocalDirectoryPath(trimmed);
      return;
    }
    await inspectUrlSource(trimmed);
  }

  function handleToggleSelectPlugin(item: ScannedLocalPlugin) {
    if (isInstalling) return;
    setLocalSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(item.path)) {
        next.delete(item.path);
      } else {
        next.add(item.path);
      }
      return next;
    });
    if (localBatchPhase !== 'idle') {
      cancelLocalPreviewRequests();
      setLocalBatchPhase('idle');
      setLocalBatchEntries([]);
      setLocalBatchTrustedConfirmed(false);
    }
  }

  function handleToggleSelectAll() {
    if (isInstalling || !localScanResult || localScanResult.plugins.length === 0) return;
    if (allLocalSelected) {
      setLocalSelectedPaths(new Set());
    } else {
      setLocalSelectedPaths(new Set(localScanResult.plugins.map((item) => item.path)));
    }
    if (localBatchPhase !== 'idle') {
      cancelLocalPreviewRequests();
      setLocalBatchPhase('idle');
      setLocalBatchEntries([]);
      setLocalBatchTrustedConfirmed(false);
    }
  }

  async function handleStartBatchPreview() {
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
          const preview = await localPreviewMutateRef.current({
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
            error: formatExternalPluginError(error, fallbackErrorRef.current),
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

  async function handleConfirmBatchInstall() {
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
          const result = await installMutation.mutateAsync(payload);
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
            error: formatExternalPluginError(error, fallbackErrorRef.current),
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

  async function handleConfirmSingleInstall() {
    if (
      installingRef.current ||
      !activeSinglePreview ||
      activeSingleBlockedByPolicy ||
      (activeSingleNeedsTrustedConfirm && !activeSingleTrustedConfirmed)
    ) {
      return;
    }
    const targetSource = sourceMode === 'url' ? urlSource : localSingleSource;
    const setError = sourceMode === 'url' ? setUrlErrorText : setLocalSingleErrorText;
    const setInstalling = sourceMode === 'url' ? setUrlInstalling : setLocalSingleInstalling;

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
      setError(formatExternalPluginError(error, t('error.toggleFailed')));
    } finally {
      installingRef.current = false;
      setInstalling(false);
    }
  }

  const batchNeedsTrustedConfirm = batchSummary.trustedHostNeedsConfirmEntries.length > 0;
  const batchInstallCompletedCount = localBatchEntries.filter(
    (entry) => entry.status === 'succeeded' || entry.status === 'failed',
  ).length;
  const batchInstallTargetCount = localBatchEntries.filter(
    (entry) => entry.status !== 'preview-failed',
  ).length;
  const isLocalBatchVisible = sourceMode === 'local' && localBatchPhase !== 'idle';

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="w-[min(660px,calc(100vw-32px))] max-w-none">
        <DialogHeader>
          <DialogTitle>{t('external.installTitle')}</DialogTitle>
          <DialogDescription>{t('external.installDescription')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div
            role="tablist"
            aria-label={t('external.sourceLabel')}
            className="bg-muted/70 border-border/60 grid grid-cols-2 gap-1 rounded-lg border p-1"
          >
            <button
              type="button"
              role="tab"
              data-plugin-source-tab="url"
              aria-selected={sourceMode === 'url'}
              disabled={isInstalling}
              onClick={() => handleSwitchSourceMode('url')}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                sourceMode === 'url'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Globe className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('external.tabUrl')}</span>
            </button>
            <button
              type="button"
              role="tab"
              data-plugin-source-tab="local"
              aria-selected={sourceMode === 'local'}
              disabled={isInstalling}
              onClick={() => handleSwitchSourceMode('local')}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                sourceMode === 'local'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <FolderSearch className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('external.tabLocal')}</span>
            </button>
          </div>

          {sourceMode === 'url' ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <label
                  htmlFor="external-plugin-source"
                  className="text-foreground text-xs font-medium"
                >
                  {t('external.sourceLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="external-plugin-source"
                    className="min-w-0 flex-1"
                    value={urlSource}
                    disabled={urlInstalling}
                    placeholder={t('external.sourcePlaceholder')}
                    onChange={(event) => {
                      cancelUrlRequests();
                      setUrlSource(event.target.value);
                      setUrlPreview(undefined);
                      setUrlTrustedConfirmed(false);
                      setUrlErrorText(undefined);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && urlSource.trim() && !urlInstalling) {
                        event.preventDefault();
                        void handlePreviewUrlInput();
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 whitespace-nowrap"
                    disabled={urlInstalling || urlPreviewing || !urlSource.trim()}
                    onClick={() => void handlePreviewUrlInput()}
                  >
                    {urlPreviewing ? t('external.previewing') : t('external.previewButton')}
                  </Button>
                </div>
                <p className="text-muted-foreground text-[11px] leading-relaxed">
                  {t('external.urlHint')}
                </p>
              </div>

              {urlErrorText ? (
                <div className="settings-notice settings-notice-error" role="alert">
                  <span>{urlErrorText}</span>
                </div>
              ) : null}

              {urlPreview ? (
                <ExternalPluginPreviewCard
                  preview={urlPreview}
                  allowTrustedHostPlugins={allowTrustedHostPlugins}
                  trustedConfirmed={urlTrustedConfirmed}
                  disabled={urlInstalling}
                  onTrustedConfirmedChange={setUrlTrustedConfirmed}
                />
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              {!localScanResult && !localDirPath ? (
                <div className="border-border bg-muted/25 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-5 py-6 text-center">
                  <div className="bg-card border-border/70 text-foreground flex size-10 items-center justify-center rounded-xl border shadow-xs">
                    <FolderOpen className="size-5" aria-hidden="true" />
                  </div>
                  <p className="text-muted-foreground max-w-md text-xs leading-relaxed">
                    {t('external.localScanHint')}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    data-local-scan-choose="true"
                    className="shrink-0 whitespace-nowrap"
                    disabled={isInstalling || localScanning}
                    onClick={() => void handleBrowseAndScanLocal()}
                  >
                    <FolderSearch className="size-3.5" aria-hidden="true" />
                    {localScanning ? t('external.scanningLocal') : t('external.scanLocalButton')}
                  </Button>
                </div>
              ) : (
                <div className="border-border bg-muted/20 space-y-3 rounded-xl border p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-foreground font-medium">
                        {localScanning
                          ? t('external.scanningLocal')
                          : localScanResult && localScanResult.plugins.length > 0
                            ? t('external.scanFoundHeading', {
                                count: localScanResult.plugins.length,
                              })
                            : t('external.scanEmptyPathLabel')}
                      </div>
                      <div
                        data-local-scan-root-path="true"
                        title={localScanResult?.rootPath ?? localDirPath}
                        className="text-muted-foreground truncate font-mono text-[11px]"
                      >
                        {localScanResult?.rootPath ?? localDirPath}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-local-scan-refresh="true"
                        className="shrink-0 whitespace-nowrap"
                        disabled={isInstalling || localScanning || !localDirPath.trim()}
                        onClick={() =>
                          void scanLocalDirectoryPath(localScanResult?.rootPath ?? localDirPath)
                        }
                      >
                        <RefreshCw
                          className={localScanning ? 'size-3.5 animate-spin' : 'size-3.5'}
                          aria-hidden="true"
                        />
                        {t('external.scanRefreshButton')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-local-scan-choose="true"
                        className="shrink-0 whitespace-nowrap"
                        disabled={isInstalling || localScanning}
                        onClick={() => void handleBrowseAndScanLocal()}
                      >
                        <FolderSearch className="size-3.5" aria-hidden="true" />
                        {t('external.scanAgainButton')}
                      </Button>
                    </div>
                  </div>

                  {localScanResult && localScanResult.plugins.length === 0 ? (
                    <div className="border-border/70 bg-card/70 text-muted-foreground rounded-lg border px-3 py-2.5 leading-relaxed">
                      {t('external.scanEmpty')}
                    </div>
                  ) : localScanResult && localScanResult.plugins.length > 0 ? (
                    <div className="space-y-2.5">
                      <div className="border-border/60 bg-card/60 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                        <div className="flex items-center gap-3">
                          <label className="text-foreground flex cursor-pointer items-center gap-2 select-none">
                            <input
                              type="checkbox"
                              data-local-select-all="true"
                              className="accent-primary size-3.5 rounded"
                              checked={allLocalSelected}
                              disabled={isInstalling}
                              onChange={handleToggleSelectAll}
                            />
                            <span className="font-medium">
                              {t(allLocalSelected ? 'external.deselectAll' : 'external.selectAll')}
                            </span>
                          </label>
                          <span
                            data-local-selected-count="true"
                            className="text-muted-foreground text-[11px]"
                          >
                            {t('external.selectedCount', {
                              selected: selectedLocalPlugins.length,
                              total: localScanResult.plugins.length,
                            })}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          data-local-batch-preview="true"
                          className="h-7 shrink-0 text-xs whitespace-nowrap"
                          disabled={
                            isInstalling ||
                            localScanning ||
                            localBatchPhase === 'previewing' ||
                            selectedLocalPlugins.length === 0
                          }
                          onClick={() => void handleStartBatchPreview()}
                        >
                          <Layers className="size-3.5" aria-hidden="true" />
                          {t('external.batchPreviewButton', {
                            count: selectedLocalPlugins.length,
                          })}
                        </Button>
                      </div>

                      <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                        {localScanResult.plugins.map((item) => {
                          const isPreviewSelected = localSingleSource.trim() === item.source;
                          const isChecked = localSelectedPaths.has(item.path);
                          const installState = classifyScannedPluginStatus(item);

                          return (
                            <div
                              key={item.path}
                              data-local-plugin-row={item.id}
                              className={`flex items-start justify-between gap-3 rounded-lg border p-3 transition-colors ${
                                isChecked || isPreviewSelected
                                  ? 'border-primary/50 bg-accent/40'
                                  : 'border-border/80 bg-card hover:bg-accent/20'
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                <input
                                  type="checkbox"
                                  data-local-plugin-checkbox={item.id}
                                  aria-label={item.name}
                                  className="accent-primary mt-0.5 size-3.5 shrink-0 rounded"
                                  checked={isChecked}
                                  disabled={isInstalling}
                                  onChange={() => handleToggleSelectPlugin(item)}
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-foreground font-medium">{item.name}</span>
                                    <Badge variant="outline">{item.version}</Badge>
                                    <Badge
                                      variant={
                                        item.trustLevel === 'trusted-host'
                                          ? 'destructive'
                                          : 'outline'
                                      }
                                    >
                                      {t(
                                        item.trustLevel === 'trusted-host'
                                          ? 'trusted.badgeTrustedHost'
                                          : 'trusted.badgeSandboxed',
                                      )}
                                    </Badge>
                                    {item.installedVersion ? (
                                      <Badge variant="secondary">
                                        {t('external.scanInstalledBadge', {
                                          version: item.installedVersion,
                                        })}
                                      </Badge>
                                    ) : null}
                                    {installState === 'updatable' ? (
                                      <Badge
                                        data-local-plugin-updatable={item.id}
                                        variant="default"
                                      >
                                        {t('external.scanUpdatableBadge')}
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <p className="text-muted-foreground line-clamp-2 text-[11px] leading-relaxed">
                                    {item.description}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                data-local-plugin-preview={item.id}
                                variant={isPreviewSelected ? 'secondary' : 'outline'}
                                className="shrink-0 whitespace-nowrap"
                                disabled={isInstalling || localSinglePreviewing}
                                onClick={() => void inspectLocalSingleSource(item.source)}
                              >
                                {isPreviewSelected ? (
                                  <>
                                    <Check className="size-3.5" aria-hidden="true" />
                                    {t('external.scanSelectedButton')}
                                  </>
                                ) : (
                                  t('external.scanPreviewButton')
                                )}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

              {localScanError ? (
                <div
                  data-local-scan-error="true"
                  className="settings-notice settings-notice-error"
                  role="alert"
                >
                  <span>{localScanError}</span>
                </div>
              ) : null}

              {localSingleErrorText ? (
                <div className="settings-notice settings-notice-error" role="alert">
                  <span>{localSingleErrorText}</span>
                </div>
              ) : null}

              {isLocalBatchVisible ? (
                <LocalPluginBatchPanel
                  phase={localBatchPhase}
                  entries={localBatchEntries}
                  allowTrustedHostPlugins={allowTrustedHostPlugins}
                  trustedConfirmed={localBatchTrustedConfirmed}
                  onTrustedConfirmedChange={setLocalBatchTrustedConfirmed}
                  onClose={() => {
                    cancelLocalPreviewRequests();
                    setLocalBatchPhase('idle');
                    setLocalBatchEntries([]);
                    setLocalBatchTrustedConfirmed(false);
                  }}
                />
              ) : localSinglePreview ? (
                <ExternalPluginPreviewCard
                  preview={localSinglePreview}
                  allowTrustedHostPlugins={allowTrustedHostPlugins}
                  trustedConfirmed={localSingleTrustedConfirmed}
                  disabled={localSingleInstalling}
                  onTrustedConfirmedChange={setLocalSingleTrustedConfirmed}
                />
              ) : null}
            </div>
          )}
        </div>

        <DialogFooter className="border-border/60 mt-5 border-t pt-4">
          {isLocalBatchVisible && localBatchPhase === 'done' ? (
            <Button
              type="button"
              variant="default"
              data-batch-done-close="true"
              className="shrink-0 whitespace-nowrap"
              onClick={() => handleDialogOpenChange(false)}
            >
              {t('external.batchCloseDone')}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className="shrink-0 whitespace-nowrap"
                disabled={isInstalling}
                onClick={() => handleDialogOpenChange(false)}
              >
                {wb('cancel')}
              </Button>
              {isLocalBatchVisible ? (
                <Button
                  type="button"
                  data-batch-confirm-install="true"
                  variant={batchNeedsTrustedConfirm ? 'destructive' : 'default'}
                  className="shrink-0 whitespace-nowrap"
                  disabled={
                    localBatchPhase !== 'ready' ||
                    !batchSummary.canStartInstall ||
                    (batchNeedsTrustedConfirm && !localBatchTrustedConfirmed)
                  }
                  onClick={() => void handleConfirmBatchInstall()}
                >
                  <Download size={14} aria-hidden="true" />
                  {localBatchPhase === 'installing'
                    ? t('external.batchInstallingProgress', {
                        done: batchInstallCompletedCount,
                        total: batchInstallTargetCount,
                      })
                    : t('external.batchConfirmInstall', {
                        count: batchSummary.readyEntries.length,
                      })}
                </Button>
              ) : (
                <Button
                  type="button"
                  data-single-confirm-install="true"
                  variant={activeSingleNeedsTrustedConfirm ? 'destructive' : 'default'}
                  className="shrink-0 whitespace-nowrap"
                  disabled={
                    isInstalling ||
                    (sourceMode === 'url' ? urlPreviewing : localSinglePreviewing) ||
                    !activeSinglePreview ||
                    activeSingleBlockedByPolicy ||
                    (activeSingleNeedsTrustedConfirm && !activeSingleTrustedConfirmed)
                  }
                  onClick={() => void handleConfirmSingleInstall()}
                >
                  <Download size={14} aria-hidden="true" />
                  {isInstalling
                    ? t('external.installing')
                    : activeSingleCanDevReload
                      ? t('external.confirmDevReload')
                      : activeSinglePreview?.existingVersion
                        ? t('external.confirmUpgrade')
                        : t('external.confirmInstall')}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface ExternalPluginRowActionsProps {
  installed: InstalledExternalPlugin;
  onUpgradeReady(source: string, preview: ExternalPluginPreviewResponse): void;
  onError(message: string): void;
}

export function ExternalPluginRowActions({
  installed,
  onUpgradeReady,
  onError,
}: ExternalPluginRowActionsProps) {
  const { t } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');
  const checkUpdate = useCheckExternalPluginUpdate();
  const uninstall = useUninstallExternalPlugin();

  const [statusNote, setStatusNote] = useState<string>();
  const [uninstallOpen, setUninstallOpen] = useState(false);
  const [clearData, setClearData] = useState(false);

  const sourceUrl =
    installed.source.kind === 'github'
      ? `https://github.com/${installed.source.owner}/${installed.source.repo}${
          installed.source.ref !== 'HEAD' || installed.source.subdir
            ? `/tree/${installed.source.ref}${installed.source.subdir ? `/${installed.source.subdir}` : ''}`
            : ''
        }`
      : `local:${installed.source.path}`;

  async function handleCheckUpdate() {
    setStatusNote(undefined);
    try {
      const result = await checkUpdate.mutateAsync({ pluginId: installed.id });
      if (result.hasUpdate && result.preview) {
        setStatusNote(
          t('external.updateAvailable', { version: result.latestVersion ?? result.currentVersion }),
        );
        onUpgradeReady(sourceUrl, result.preview);
      } else {
        setStatusNote(t('external.upToDate'));
      }
    } catch (error) {
      onError(formatExternalPluginError(error, t('error.toggleFailed')));
    }
  }

  async function handleConfirmUninstall() {
    try {
      await uninstall.mutateAsync({ pluginId: installed.id, clearData });
      setUninstallOpen(false);
    } catch (error) {
      onError(formatExternalPluginError(error, t('error.toggleFailed')));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {installed.source.kind === 'github' ? (
        <code
          title={installed.source.commitSha}
          className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[10px]"
        >
          {installed.source.commitSha.slice(0, 10)}
        </code>
      ) : (
        <Badge variant="outline" className="text-[10px]">
          {t('external.localSource')}
        </Badge>
      )}
      {statusNote ? <span className="text-muted-foreground text-[11px]">{statusNote}</span> : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 shrink-0 px-2 text-xs whitespace-nowrap"
        disabled={checkUpdate.isPending}
        onClick={() => void handleCheckUpdate()}
      >
        <RefreshCw size={12} aria-hidden="true" />
        {checkUpdate.isPending ? t('external.checkingUpdate') : t('external.checkUpdate')}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive h-7 shrink-0 px-2 text-xs whitespace-nowrap"
        disabled={uninstall.isPending}
        onClick={() => {
          setClearData(false);
          setUninstallOpen(true);
        }}
      >
        <Trash2 size={12} aria-hidden="true" />
        {t('external.uninstallButton')}
      </Button>

      <Dialog
        open={uninstallOpen}
        onOpenChange={(next) => {
          if (!uninstall.isPending) setUninstallOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('external.uninstallTitle', { name: installed.manifest.name })}
            </DialogTitle>
            <DialogDescription>{t('external.uninstallDescription')}</DialogDescription>
          </DialogHeader>
          <label className="flex cursor-pointer items-center justify-between gap-3 py-2 text-xs">
            <span>{t('external.clearDataLabel')}</span>
            <Switch checked={clearData} onCheckedChange={setClearData} />
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="shrink-0 whitespace-nowrap"
              disabled={uninstall.isPending}
              onClick={() => setUninstallOpen(false)}
            >
              {wb('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="shrink-0 whitespace-nowrap"
              disabled={uninstall.isPending}
              onClick={() => void handleConfirmUninstall()}
            >
              {t('external.confirmUninstall')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
