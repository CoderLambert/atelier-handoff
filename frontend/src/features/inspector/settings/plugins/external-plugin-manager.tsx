/**
 * @file 提供外部独立插件的安装/升级预览弹窗、官方示例目录与卸载确认弹窗组件。
 * @implementation 承接 GitHub URL 与本地目录扫描双模式切换、两阶段安全预览（40 位 Commit SHA、SHA-256 包摘要、Tier 2 高危红色风险确认、提权告警与 local: 开发态热重载快路径）以及保留/清除数据的卸载流程。
 * @updated 2026-12-18T12:45:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  FolderOpen,
  FolderSearch,
  Globe,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  ExternalPluginPermission,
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
import { usePickProjectDirectory } from '@/use-query/projects/use-pick-project-directory';
import { useUninstallExternalPlugin } from '@/use-query/plugins/use-uninstall-external-plugin';

const PERMISSION_LABEL_KEY = {
  storage: 'permission.storage',
  'mcp-tools': 'permission.mcpTools',
  'backend-worker': 'permission.backendWorker',
  network: 'permission.network',
  'workspace-fs:read': 'permission.workspaceFsRead',
  'workspace-fs:write': 'permission.workspaceFsWrite',
  'git:read': 'permission.gitRead',
  'git:write': 'permission.gitWrite',
  credentials: 'permission.credentials',
  'workspace-events': 'permission.workspaceEvents',
  terminal: 'permission.terminal',
} as const satisfies Record<ExternalPluginPermission, string>;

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
  const [source, setSource] = useState(initialSource);
  const [preview, setPreview] = useState<ExternalPluginPreviewResponse | undefined>(initialPreview);
  const [scanResult, setScanResult] = useState<ExternalPluginScanLocalResponse | undefined>();
  const [trustedConfirmed, setTrustedConfirmed] = useState(false);
  const [errorText, setErrorText] = useState<string>();

  const previewMutation = usePreviewExternalPlugin();
  const installMutation = useInstallExternalPlugin();
  const scanLocalMutation = useScanLocalPlugins();
  const pickDirectoryMutation = usePickProjectDirectory();
  const pickAbortRef = useRef<AbortController | null>(null);
  const previewMutateRef = useRef(previewMutation.mutateAsync);
  previewMutateRef.current = previewMutation.mutateAsync;
  const fallbackErrorRef = useRef(t('error.toggleFailed'));
  fallbackErrorRef.current = t('error.toggleFailed');

  useEffect(() => {
    if (!open) return;
    const isInitialLocal =
      initialSource.trim().startsWith('local:') || initialPreview?.source.kind === 'local';
    setSourceMode(isInitialLocal ? 'local' : 'url');
    setSource(initialSource);
    setPreview(initialPreview);
    setScanResult(undefined);
    setTrustedConfirmed(false);
    setErrorText(undefined);

    const trimmed = initialSource.trim();
    if (!autoPreview || initialPreview || !trimmed) return;

    let cancelled = false;
    void previewMutateRef.current({ source: trimmed }).then(
      (result) => {
        if (!cancelled) {
          setPreview(result);
          setTrustedConfirmed(false);
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setPreview(undefined);
          setErrorText(formatExternalPluginError(error, fallbackErrorRef.current));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, initialSource, initialPreview, autoPreview]);

  const scanning = pickDirectoryMutation.isPending || scanLocalMutation.isPending;
  const busy = previewMutation.isPending || installMutation.isPending || scanning;
  const isTrustedHost = preview?.trustLevel === 'trusted-host';
  const canDevReload = Boolean(
    preview &&
    isTrustedHost &&
    preview.source.kind === 'local' &&
    preview.existingVersion &&
    !preview.requiresTrustedHostApproval &&
    !preview.trustEscalation,
  );
  const needsTrustedHostConfirm = Boolean(preview && isTrustedHost && !canDevReload);
  const blockedByPolicy = Boolean(preview && isTrustedHost && !allowTrustedHostPlugins);

  function handleDialogOpenChange(next: boolean) {
    if (busy) return;
    if (!next) {
      pickAbortRef.current?.abort();
      pickAbortRef.current = null;
      setSource('');
      setPreview(undefined);
      setScanResult(undefined);
      setTrustedConfirmed(false);
      setErrorText(undefined);
    }
    onOpenChange(next);
  }

  async function inspectSource(targetSource: string) {
    setErrorText(undefined);
    setTrustedConfirmed(false);
    try {
      const result = await previewMutation.mutateAsync({ source: targetSource });
      setPreview(result);
    } catch (error) {
      setPreview(undefined);
      setErrorText(formatExternalPluginError(error, t('error.toggleFailed')));
    }
  }

  async function scanLocalDirectoryPath(dirPath: string) {
    setErrorText(undefined);
    setPreview(undefined);
    setTrustedConfirmed(false);
    try {
      const scanned = await scanLocalMutation.mutateAsync({ path: dirPath });
      setScanResult(scanned);
      if (scanned.plugins.length === 1) {
        const only = scanned.plugins[0];
        if (only) {
          setSource(only.source);
          await inspectSource(only.source);
        }
      }
    } catch (error) {
      setScanResult(undefined);
      setErrorText(formatExternalPluginError(error, t('error.toggleFailed')));
    }
  }

  async function handleBrowseAndScanLocal() {
    pickAbortRef.current?.abort();
    const controller = new AbortController();
    pickAbortRef.current = controller;
    setErrorText(undefined);
    try {
      const picked = await pickDirectoryMutation.mutateAsync(controller.signal);
      if (!picked.path) return;
      await scanLocalDirectoryPath(picked.path);
    } catch (error) {
      if (controller.signal.aborted) return;
      setErrorText(formatExternalPluginError(error, t('error.toggleFailed')));
    } finally {
      if (pickAbortRef.current === controller) {
        pickAbortRef.current = null;
      }
    }
  }

  async function handleSelectScannedPlugin(plugin: ScannedLocalPlugin) {
    setSource(plugin.source);
    await inspectSource(plugin.source);
  }

  async function handlePreview() {
    const trimmed = source.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/u.test(trimmed)) {
      setSourceMode('local');
      await scanLocalDirectoryPath(trimmed);
      return;
    }
    setScanResult(undefined);
    await inspectSource(trimmed);
  }

  async function handleConfirmInstall() {
    if (!preview || blockedByPolicy || (needsTrustedHostConfirm && !trustedConfirmed)) return;
    setErrorText(undefined);
    try {
      const result = await installMutation.mutateAsync({
        source: source.trim(),
        expectedCommitSha: preview.source.kind === 'github' ? preview.source.commitSha : undefined,
        expectedDigest: preview.packageDigest,
        grantedPermissions: preview.manifest.permissions,
        confirmPermissions: true,
        ...(needsTrustedHostConfirm ? { confirmTrustedHost: true } : {}),
        ...(canDevReload ? { devReload: true } : {}),
      });
      setSource('');
      setPreview(undefined);
      setTrustedConfirmed(false);
      setErrorText(undefined);
      onInstalled?.(result.installed);
      onOpenChange(false);
    } catch (error) {
      setErrorText(formatExternalPluginError(error, t('error.toggleFailed')));
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="w-[min(640px,calc(100vw-32px))] max-w-none">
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
              aria-selected={sourceMode === 'url'}
              disabled={busy}
              onClick={() => {
                setSourceMode('url');
                setErrorText(undefined);
              }}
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
              aria-selected={sourceMode === 'local'}
              disabled={busy}
              onClick={() => {
                setSourceMode('local');
                setErrorText(undefined);
              }}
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
                  value={source}
                  disabled={busy}
                  placeholder={t('external.sourcePlaceholder')}
                  onChange={(event) => {
                    setSource(event.target.value);
                    setPreview(undefined);
                    setTrustedConfirmed(false);
                    setErrorText(undefined);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && source.trim() && !busy) {
                      event.preventDefault();
                      void handlePreview();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0 whitespace-nowrap"
                  disabled={busy || !source.trim()}
                  onClick={() => void handlePreview()}
                >
                  {previewMutation.isPending
                    ? t('external.previewing')
                    : t('external.previewButton')}
                </Button>
              </div>
              <p className="text-muted-foreground text-[11px] leading-relaxed">
                {t('external.urlHint')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {!scanResult ? (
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
                    className="shrink-0 whitespace-nowrap"
                    disabled={busy}
                    onClick={() => void handleBrowseAndScanLocal()}
                  >
                    <FolderSearch className="size-3.5" aria-hidden="true" />
                    {scanning ? t('external.scanningLocal') : t('external.scanLocalButton')}
                  </Button>
                </div>
              ) : (
                <div className="border-border bg-muted/20 space-y-3 rounded-xl border p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-foreground font-medium">
                        {scanResult.plugins.length > 0
                          ? t('external.scanFoundHeading', { count: scanResult.plugins.length })
                          : t('external.scanEmptyPathLabel')}
                      </div>
                      <div
                        title={scanResult.rootPath}
                        className="text-muted-foreground truncate font-mono text-[11px]"
                      >
                        {scanResult.rootPath}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0 whitespace-nowrap"
                      disabled={busy}
                      onClick={() => void handleBrowseAndScanLocal()}
                    >
                      <FolderSearch className="size-3.5" aria-hidden="true" />
                      {scanning ? t('external.scanningLocal') : t('external.scanAgainButton')}
                    </Button>
                  </div>

                  {scanResult.plugins.length === 0 ? (
                    <div className="border-border/70 bg-card/70 text-muted-foreground rounded-lg border px-3 py-2.5 leading-relaxed">
                      {t('external.scanEmpty')}
                    </div>
                  ) : (
                    <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                      {scanResult.plugins.map((item) => {
                        const selected = source.trim() === item.source;
                        return (
                          <div
                            key={item.path}
                            className={`flex items-start justify-between gap-3 rounded-lg border p-3 transition-colors ${
                              selected
                                ? 'border-primary/50 bg-accent/40'
                                : 'border-border/80 bg-card hover:bg-accent/20'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-foreground font-medium">{item.name}</span>
                                <Badge variant="outline">{item.version}</Badge>
                                <Badge
                                  variant={
                                    item.trustLevel === 'trusted-host' ? 'destructive' : 'outline'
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
                              </div>
                              <p className="text-muted-foreground line-clamp-2 text-[11px] leading-relaxed">
                                {item.description}
                              </p>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant={selected ? 'secondary' : 'outline'}
                              className="shrink-0 whitespace-nowrap"
                              disabled={busy}
                              onClick={() => void handleSelectScannedPlugin(item)}
                            >
                              {selected ? (
                                <>
                                  <Check className="size-3.5" aria-hidden="true" />
                                  {t('external.scanSelectedButton')}
                                </>
                              ) : (
                                t('external.scanSelectButton')
                              )}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {errorText ? (
            <div className="settings-notice settings-notice-error" role="alert">
              <span>{errorText}</span>
            </div>
          ) : null}

          {preview ? (
            <div className="border-border bg-muted/25 space-y-3.5 rounded-xl border p-4 text-xs">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-foreground text-sm font-semibold">
                    {preview.manifest.name}
                  </span>
                  <Badge variant="outline">{preview.manifest.version}</Badge>
                  <Badge variant="secondary" className="font-mono">
                    {preview.manifest.id}
                  </Badge>
                  <Badge variant={isTrustedHost ? 'destructive' : 'outline'}>
                    {t(isTrustedHost ? 'trusted.badgeTrustedHost' : 'trusted.badgeSandboxed')}
                  </Badge>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {preview.manifest.description}
                </p>
              </div>

              {preview.existingVersion ? (
                <div className="border-border/70 bg-card/80 text-foreground rounded-lg border px-3 py-2 font-medium">
                  {t('external.upgradeNotice', {
                    current: preview.existingVersion,
                    next: preview.manifest.version,
                  })}
                </div>
              ) : null}

              <div className="border-border/70 bg-card/60 space-y-1.5 rounded-lg border p-3">
                {preview.source.kind === 'github' ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted-foreground shrink-0">
                      {t('external.commitSha')}:
                    </span>
                    <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px] break-all">
                      {preview.source.commitSha}
                    </code>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted-foreground shrink-0">
                      {t('external.localSource')}:
                    </span>
                    <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px] break-all">
                      {preview.source.path}
                    </code>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground shrink-0">
                    {t('trusted.digestLabel')}:
                  </span>
                  <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px] break-all">
                    {preview.packageDigest}
                  </code>
                </div>
                <div className="text-muted-foreground">
                  {t('external.packageFiles', {
                    count: preview.files.length,
                    size: Math.max(1, Math.ceil(preview.totalBytes / 1024)),
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-foreground font-medium">
                  {t('external.permissionsHeading')}
                </div>
                {preview.manifest.permissions.length === 0 ? (
                  <p className="text-muted-foreground">{t('external.permissionsNone')}</p>
                ) : (
                  <ul className="space-y-1.5">
                    {preview.manifest.permissions.map((perm) => {
                      const isAdded =
                        Boolean(preview.existingVersion) && preview.addedPermissions.includes(perm);
                      return (
                        <li key={perm} className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={isAdded ? 'destructive' : 'outline'}
                            className="font-mono"
                          >
                            {perm}
                          </Badge>
                          <span className="text-muted-foreground">
                            {t(PERMISSION_LABEL_KEY[perm])}
                          </span>
                          {isAdded ? (
                            <Badge variant="destructive">
                              {t('external.addedPermissionBadge')}
                            </Badge>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {blockedByPolicy ? (
                <div
                  role="alert"
                  className="border-destructive/40 bg-destructive/10 text-destructive rounded-lg border p-3 leading-relaxed"
                >
                  {t('trusted.policyDisabledAlert')}
                </div>
              ) : null}

              {preview.trustEscalation ? (
                <div
                  role="alert"
                  className="border-destructive/40 bg-destructive/10 text-destructive rounded-lg border p-3 font-medium leading-relaxed"
                >
                  {t('trusted.escalationAlert')}
                </div>
              ) : null}

              {canDevReload && !blockedByPolicy ? (
                <div className="border-border bg-card/80 text-muted-foreground rounded-lg border p-3 leading-relaxed">
                  {t('trusted.localDevReloadHint')}
                </div>
              ) : null}

              {needsTrustedHostConfirm && !blockedByPolicy ? (
                <div
                  data-trusted-host-risk-box="true"
                  className="border-destructive/50 bg-destructive/10 space-y-2.5 rounded-lg border p-3.5"
                >
                  <div className="text-destructive flex items-center gap-1.5 font-semibold">
                    <ShieldAlert size={14} aria-hidden="true" />
                    <span>{t('trusted.riskHeading')}</span>
                  </div>
                  <p className="text-destructive/90 leading-relaxed">
                    {t('trusted.riskDescription')}
                  </p>
                  <label className="text-foreground flex cursor-pointer items-center justify-between gap-3 pt-1">
                    <span className="leading-snug">{t('trusted.riskCheckboxLabel')}</span>
                    <Switch
                      checked={trustedConfirmed}
                      disabled={busy}
                      onCheckedChange={setTrustedConfirmed}
                    />
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="border-border/60 mt-5 border-t pt-4">
          <Button
            type="button"
            variant="outline"
            className="shrink-0 whitespace-nowrap"
            disabled={busy}
            onClick={() => handleDialogOpenChange(false)}
          >
            {wb('cancel')}
          </Button>
          <Button
            type="button"
            variant={needsTrustedHostConfirm ? 'destructive' : 'default'}
            className="shrink-0 whitespace-nowrap"
            disabled={
              busy || !preview || blockedByPolicy || (needsTrustedHostConfirm && !trustedConfirmed)
            }
            onClick={() => void handleConfirmInstall()}
          >
            <Download size={14} aria-hidden="true" />
            {installMutation.isPending
              ? t('external.installing')
              : canDevReload
                ? t('external.confirmDevReload')
                : preview?.existingVersion
                  ? t('external.confirmUpgrade')
                  : t('external.confirmInstall')}
          </Button>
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
