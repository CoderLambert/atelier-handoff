/**
 * @file 提供外部独立插件的安装/升级预览弹窗与卸载确认弹窗组件。
 * @implementation 承接 GitHub URL 或受控 local: 目录的两阶段预览（展示 40 位 Commit SHA、文件统计与权限审阅清单）、权限新增重确认升级，以及保留/清除数据的卸载流程。
 * @updated 2026-12-17T23:55:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import type {
  ExternalPluginPermission,
  ExternalPluginPreviewResponse,
  InstalledExternalPlugin,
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
  initialSource?: string;
  initialPreview?: ExternalPluginPreviewResponse;
  autoPreview?: boolean;
  onOpenChange(open: boolean): void;
  onInstalled?(plugin: InstalledExternalPlugin): void;
}

export function ExternalPluginInstallDialog({
  open,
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
  const [errorText, setErrorText] = useState<string>();

  const previewMutation = usePreviewExternalPlugin();
  const installMutation = useInstallExternalPlugin();
  const previewMutateRef = useRef(previewMutation.mutateAsync);
  previewMutateRef.current = previewMutation.mutateAsync;
  const fallbackErrorRef = useRef(t('error.toggleFailed'));
  fallbackErrorRef.current = t('error.toggleFailed');

  useEffect(() => {
    if (!open) return;
    setSource(initialSource);
    setPreview(initialPreview);
    setErrorText(undefined);

    const trimmed = initialSource.trim();
    if (!autoPreview || initialPreview || !trimmed) return;

    let cancelled = false;
    void previewMutateRef.current({ source: trimmed }).then(
      (result) => {
        if (!cancelled) setPreview(result);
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

  const busy = previewMutation.isPending || installMutation.isPending;

  function handleDialogOpenChange(next: boolean) {
    if (busy) return;
    if (!next) {
      setSource('');
      setPreview(undefined);
      setErrorText(undefined);
    }
    onOpenChange(next);
  }

  async function handlePreview() {
    const trimmed = source.trim();
    if (!trimmed) return;
    setErrorText(undefined);
    try {
      const result = await previewMutation.mutateAsync({ source: trimmed });
      setPreview(result);
    } catch (error) {
      setPreview(undefined);
      setErrorText(formatExternalPluginError(error, t('error.toggleFailed')));
    }
  }

  async function handleConfirmInstall() {
    if (!preview) return;
    setErrorText(undefined);
    try {
      const result = await installMutation.mutateAsync({
        source: source.trim(),
        expectedCommitSha: preview.source.kind === 'github' ? preview.source.commitSha : undefined,
        expectedDigest: preview.packageDigest,
        grantedPermissions: preview.manifest.permissions,
        confirmPermissions: true,
      });
      setSource('');
      setPreview(undefined);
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
            </div>
          </div>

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
            disabled={busy || !preview}
            onClick={() => void handleConfirmInstall()}
          >
            <Download size={14} className="mr-1.5" aria-hidden="true" />
            {installMutation.isPending
              ? t('external.installing')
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
