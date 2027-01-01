/**
 * @file 已安装外部插件的行内操作条与卸载确认弹窗。
 * @implementation 本机 Orca 包的同版本内容变化使用独立提示。提供来源标识（commit SHA 或本地徽章）、检查更新以及可选清除插件数据的卸载确认弹窗。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import type { ExternalPluginPreviewResponse, InstalledExternalPlugin } from '@shared/plugins';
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
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { useCheckExternalPluginUpdate } from '@/use-query/plugins/use-check-external-plugin-update';
import { useUninstallExternalPlugin } from '@/use-query/plugins/use-uninstall-external-plugin';
import { findLocalOrcaPackage, formatExternalPluginError } from './catalog';
import { AppTooltip } from '@components/ui/tooltip';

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
      ? `${installed.source.orca ? 'orca:' : ''}https://github.com/${installed.source.owner}/${installed.source.repo}${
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
          findLocalOrcaPackage(result.preview) &&
            result.currentVersion === result.preview.manifest.version
            ? t('external.orca.updateAvailable')
            : t('external.updateAvailable', {
                version: result.latestVersion ?? result.currentVersion,
              }),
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
        <AppTooltip content={installed.source.commitSha}>
          <code className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-2xs">
            {installed.source.commitSha.slice(0, 10)}
          </code>
        </AppTooltip>
      ) : (
        <Badge variant="outline" className="text-2xs">
          {t('external.localSource')}
        </Badge>
      )}
      {statusNote ? <span className="text-muted-foreground text-2xs">{statusNote}</span> : null}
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
