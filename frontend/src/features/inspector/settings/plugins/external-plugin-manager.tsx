/**
 * @file 提供外部独立插件的安装/升级预览弹窗与卸载确认弹窗组件。
 * @implementation 承接 GitHub URL 或受控 local: 目录的两阶段预览（展示 40 位 Commit SHA、SHA-256 包摘要、Tier 2 高危红色风险确认、提权告警与 local: 开发态热重载快路径）以及保留/清除数据的卸载流程。
 * @updated 2026-12-18T11:15:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { Download, FolderSearch, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import type {
  ExternalPluginPermission,
  ExternalPluginPreviewResponse,
  ExternalPluginScanLocalResponse,
  InstalledExternalPlugin,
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

export interface OfficialPluginExample {
  readonly id: string;
  readonly source: string;
  readonly titleKey: 'external.example.todoKanban.title';
  readonly descriptionKey: 'external.example.todoKanban.description';
}

export const OFFICIAL_PLUGIN_EXAMPLES: readonly OfficialPluginExample[] = [
  {
    id: 'community.todo-kanban',
    source:
      'https://github.com/CoderLambert/atelier-handoff/tree/feat/workbench-plugin-system/examples/plugins/todo-kanban',
    titleKey: 'external.example.todoKanban.title',
    descriptionKey: 'external.example.todoKanban.description',
  },
];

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
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('external.installTitle')}</DialogTitle>
          <DialogDescription>{t('external.installDescription')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="external-plugin-source" className="text-xs font-medium">
              {t('external.sourceLabel')}
            </label>
            <div className="flex gap-2">
              <Input
                id="external-plugin-source"
                value={source}
                disabled={busy}
                placeholder={t('external.sourcePlaceholder')}
                onChange={(event) => {
                  setSource(event.target.value);
                  setPreview(undefined);
                  setTrustedConfirmed(false);
                  setErrorText(undefined);
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy || !source.trim()}
                onClick={() => void handlePreview()}
              >
                {previewMutation.isPending ? t('external.previewing') : t('external.previewButton')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleBrowseAndScanLocal()}
              >
                <FolderSearch className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {scanning ? t('external.scanningLocal') : t('external.scanLocalButton')}
              </Button>
            </div>
          </div>

          {scanResult ? (
            <div className="border-border bg-muted/20 space-y-2 rounded-lg border p-3 text-xs">
              {scanResult.plugins.length === 0 ? (
                <p className="text-muted-foreground">{t('external.scanEmpty')}</p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-foreground font-medium">
                      {t('external.scanFoundHeading', { count: scanResult.plugins.length })}
                    </span>
                    <code className="text-muted-foreground max-w-56 truncate font-mono text-[11px]">
                      {scanResult.rootPath}
                    </code>
                  </div>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                    {scanResult.plugins.map((item) => {
                      const selected = source.trim() === item.source;
                      return (
                        <div
                          key={item.path}
                          className="border-border bg-background flex items-start justify-between gap-2 rounded-md border p-2"
                        >
                          <div className="min-w-0 space-y-0.5">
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
                            <p className="text-muted-foreground line-clamp-2 text-[11px]">
                              {item.description}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant={selected ? 'secondary' : 'outline'}
                            disabled={busy}
                            onClick={() => void handleSelectScannedPlugin(item)}
                          >
                            {t('external.scanSelectButton')}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          ) : null}

          {errorText ? (
            <div className="settings-notice settings-notice-error" role="alert">
              <span>{errorText}</span>
            </div>
          ) : null}

          {preview ? (
            <div className="border-border bg-muted/30 space-y-3 rounded-lg border p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-foreground text-sm font-semibold">
                  {preview.manifest.name}
                </span>
                <Badge variant="outline">{preview.manifest.version}</Badge>
                <Badge variant="secondary">{preview.manifest.id}</Badge>
                <Badge variant={isTrustedHost ? 'destructive' : 'outline'}>
                  {t(isTrustedHost ? 'trusted.badgeTrustedHost' : 'trusted.badgeSandboxed')}
                </Badge>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                {preview.manifest.description}
              </p>

              {preview.existingVersion ? (
                <p className="text-foreground font-medium">
                  {t('external.upgradeNotice', {
                    current: preview.existingVersion,
                    next: preview.manifest.version,
                  })}
                </p>
              ) : null}

              <div className="space-y-1">
                {preview.source.kind === 'github' ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted-foreground">{t('external.commitSha')}:</span>
                    <code className="bg-background rounded px-1.5 py-0.5 font-mono text-[11px] break-all">
                      {preview.source.commitSha}
                    </code>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted-foreground">{t('external.localSource')}:</span>
                    <code className="bg-background rounded px-1.5 py-0.5 font-mono text-[11px] break-all">
                      {preview.source.path}
                    </code>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">{t('trusted.digestLabel')}:</span>
                  <code className="bg-background rounded px-1.5 py-0.5 font-mono text-[11px] break-all">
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

              <div className="space-y-1.5">
                <div className="font-medium">{t('external.permissionsHeading')}</div>
                {preview.manifest.permissions.length === 0 ? (
                  <p className="text-muted-foreground">{t('external.permissionsNone')}</p>
                ) : (
                  <ul className="space-y-1">
                    {preview.manifest.permissions.map((perm) => {
                      const isAdded =
                        Boolean(preview.existingVersion) && preview.addedPermissions.includes(perm);
                      return (
                        <li key={perm} className="flex items-center gap-2">
                          <Badge variant={isAdded ? 'destructive' : 'outline'}>{perm}</Badge>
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
                  className="border-destructive/50 bg-destructive/10 text-destructive rounded-md border p-2.5 leading-relaxed"
                >
                  {t('trusted.policyDisabledAlert')}
                </div>
              ) : null}

              {preview.trustEscalation ? (
                <div
                  role="alert"
                  className="border-destructive/50 bg-destructive/10 text-destructive rounded-md border p-2.5 font-medium leading-relaxed"
                >
                  {t('trusted.escalationAlert')}
                </div>
              ) : null}

              {canDevReload && !blockedByPolicy ? (
                <div className="border-border bg-background/80 text-muted-foreground rounded-md border p-2.5 leading-relaxed">
                  {t('trusted.localDevReloadHint')}
                </div>
              ) : null}

              {needsTrustedHostConfirm && !blockedByPolicy ? (
                <div
                  data-trusted-host-risk-box="true"
                  className="border-destructive/60 bg-destructive/10 space-y-2.5 rounded-md border p-3"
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

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => handleDialogOpenChange(false)}
          >
            {wb('cancel')}
          </Button>
          <Button
            type="button"
            variant={needsTrustedHostConfirm ? 'destructive' : 'default'}
            disabled={
              busy || !preview || blockedByPolicy || (needsTrustedHostConfirm && !trustedConfirmed)
            }
            onClick={() => void handleConfirmInstall()}
          >
            <Download size={14} className="mr-1.5" aria-hidden="true" />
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
        className="h-7 px-2 text-xs"
        disabled={checkUpdate.isPending}
        onClick={() => void handleCheckUpdate()}
      >
        <RefreshCw size={12} className="mr-1" aria-hidden="true" />
        {checkUpdate.isPending ? t('external.checkingUpdate') : t('external.checkUpdate')}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive h-7 px-2 text-xs"
        disabled={uninstall.isPending}
        onClick={() => {
          setClearData(false);
          setUninstallOpen(true);
        }}
      >
        <Trash2 size={12} className="mr-1" aria-hidden="true" />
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
              disabled={uninstall.isPending}
              onClick={() => setUninstallOpen(false)}
            >
              {wb('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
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
