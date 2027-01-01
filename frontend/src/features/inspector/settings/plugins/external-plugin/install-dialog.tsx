/**
 * @file 外部插件安装/升级预览弹窗主壳体组件。
 * @implementation 组合双模式切换标签栏、UrlSourceTab、LocalScanTab、Orca 安装及本机适配包更新预览与确认栏。
 * @updated 2027-01-01T16:51:18+08:00
 */
import { orcaEditorScopeKeys } from '@shared/plugins/orca-conversion';
import { orcaLocalSource, orcaPackages } from '@shared/plugins/orca-catalog';
import { ExternalPluginPreviewCard } from '../external-plugin-preview-card';
import { Download, FolderSearch, Globe } from 'lucide-react';
import type { ExternalPluginPreviewResponse, InstalledExternalPlugin } from '@shared/plugins';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import { findLocalOrcaPackage } from './catalog';
import { LocalScanTab } from './local-scan-tab';
import { UrlSourceTab } from './url-source-tab';
import { useInstallDialogState } from './use-install-dialog-state';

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
  const state = useInstallDialogState({
    open,
    allowTrustedHostPlugins,
    initialSource,
    initialPreview,
    autoPreview,
    onOpenChange,
    onInstalled,
  });

  const orca = initialPreview
    ? findLocalOrcaPackage(initialPreview)
    : orcaPackages.find((entry) => initialSource === orcaLocalSource(entry.directory));
  const converted =
    initialSource.startsWith('orca:') ||
    (initialPreview?.source.kind === 'github' && initialPreview.source.orca);
  const updatingOrca = Boolean(orca && initialPreview?.existingVersion);
  const orcaContentUpdate =
    updatingOrca && initialPreview?.existingVersion === initialPreview?.manifest.version;
  const batchNeedsTrustedConfirm = state.batchSummary.trustedHostNeedsConfirmEntries.length > 0;
  const batchInstallCompletedCount = state.localBatchEntries.filter(
    (entry) => entry.status === 'succeeded' || entry.status === 'failed',
  ).length;
  const batchInstallTargetCount = state.localBatchEntries.filter(
    (entry) => entry.status !== 'preview-failed',
  ).length;
  const isLocalBatchVisible = state.sourceMode === 'local' && state.localBatchPhase !== 'idle';

  return (
    <Dialog open={open} onOpenChange={state.handleDialogOpenChange}>
      <DialogContent className="w-[min(660px,calc(100vw-32px))] max-w-none">
        <DialogHeader>
          <DialogTitle>
            {orca
              ? t(updatingOrca ? 'external.orca.updateTitle' : 'external.orca.installTitle', {
                  name: t(`external.orca.${orca.directory}.title`),
                })
              : t(converted ? 'market.previewTitle' : 'external.installTitle')}
          </DialogTitle>
          <DialogDescription>
            {t(
              updatingOrca
                ? 'external.orca.updateDescription'
                : orca
                  ? 'external.orca.installDescription'
                  : converted
                    ? 'market.previewInfo'
                    : 'external.installDescription',
            )}
          </DialogDescription>
        </DialogHeader>

        {converted ? (
          <div className="space-y-2">
            <p className="text-muted-foreground break-all font-mono text-xs">
              {initialSource.replace(/^orca:/u, '')}
            </p>
            {state.urlPreview?.manifest.contributes.orcaEditor ? (
              <p className="text-muted-foreground text-sm">
                {t(orcaEditorScopeKeys[state.urlPreview.manifest.contributes.orcaEditor])}
              </p>
            ) : null}
            {state.urlPreviewing && <p role="status">{t('external.previewing')}</p>}
            {state.urlErrorText && (
              <p role="alert" className="settings-notice settings-notice-error">
                {state.urlErrorText}
              </p>
            )}
            {state.urlPreview && (
              <ExternalPluginPreviewCard
                preview={state.urlPreview}
                allowTrustedHostPlugins={allowTrustedHostPlugins}
                trustedConfirmed={state.urlTrustedConfirmed}
                disabled={state.isInstalling}
                onTrustedConfirmedChange={state.setUrlTrustedConfirmed}
              />
            )}
          </div>
        ) : orca ? (
          <div className="space-y-2">
            {state.localSinglePreviewing ? (
              <p role="status" className="text-muted-foreground text-sm">
                {t('external.previewing')}
              </p>
            ) : null}
            {state.localSingleErrorText ? (
              <p role="alert" className="settings-notice settings-notice-error">
                {state.localSingleErrorText}
              </p>
            ) : null}
            {state.localSinglePreview ? (
              <ExternalPluginPreviewCard
                preview={state.localSinglePreview}
                orcaContentUpdate={orcaContentUpdate}
                allowTrustedHostPlugins={allowTrustedHostPlugins}
                trustedConfirmed={state.localSingleTrustedConfirmed}
                disabled={state.isInstalling}
                onTrustedConfirmedChange={state.setLocalSingleTrustedConfirmed}
              />
            ) : null}
          </div>
        ) : (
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
                aria-selected={state.sourceMode === 'url'}
                disabled={state.isInstalling}
                onClick={() => state.handleSwitchSourceMode('url')}
                className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  state.sourceMode === 'url'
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
                aria-selected={state.sourceMode === 'local'}
                disabled={state.isInstalling}
                onClick={() => state.handleSwitchSourceMode('local')}
                className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  state.sourceMode === 'local'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <FolderSearch className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t('external.tabLocal')}</span>
              </button>
            </div>

            {state.sourceMode === 'url' ? (
              <UrlSourceTab
                urlSource={state.urlSource}
                urlPreview={state.urlPreview}
                urlPreviewing={state.urlPreviewing}
                urlErrorText={state.urlErrorText}
                urlTrustedConfirmed={state.urlTrustedConfirmed}
                urlInstalling={state.urlInstalling}
                allowTrustedHostPlugins={allowTrustedHostPlugins}
                onSourceChange={state.handleUrlSourceChange}
                onPreview={() => void state.handlePreviewUrlInput()}
                onTrustedConfirmedChange={state.setUrlTrustedConfirmed}
              />
            ) : (
              <LocalScanTab
                localDirPath={state.localDirPath}
                localScanResult={state.localScanResult}
                localScanning={state.localScanning}
                localScanError={state.localScanError}
                localSelectedPaths={state.localSelectedPaths}
                selectedLocalPluginsCount={state.selectedLocalPlugins.length}
                allLocalSelected={state.allLocalSelected}
                localSingleSource={state.localSingleSource}
                localSinglePreview={state.localSinglePreview}
                localSinglePreviewing={state.localSinglePreviewing}
                localSingleErrorText={state.localSingleErrorText}
                localSingleTrustedConfirmed={state.localSingleTrustedConfirmed}
                localSingleInstalling={state.localSingleInstalling}
                localBatchPhase={state.localBatchPhase}
                localBatchEntries={state.localBatchEntries}
                localBatchTrustedConfirmed={state.localBatchTrustedConfirmed}
                isInstalling={state.isInstalling}
                allowTrustedHostPlugins={allowTrustedHostPlugins}
                onBrowseAndScan={() => void state.handleBrowseAndScanLocal()}
                onRefreshScan={(rootPath) => void state.scanLocalDirectoryPath(rootPath)}
                onToggleSelectAll={state.handleToggleSelectAll}
                onToggleSelectPlugin={state.handleToggleSelectPlugin}
                onStartBatchPreview={() => void state.handleStartBatchPreview()}
                onPreviewSingle={(source) => void state.inspectLocalSingleSource(source)}
                onLocalBatchTrustedConfirmedChange={state.setLocalBatchTrustedConfirmed}
                onCloseBatchPanel={state.resetLocalBatchState}
                onLocalSingleTrustedConfirmedChange={state.setLocalSingleTrustedConfirmed}
              />
            )}
          </div>
        )}

        <DialogFooter className="border-border/60 mt-5 border-t pt-4">
          {isLocalBatchVisible && state.localBatchPhase === 'done' ? (
            <Button
              type="button"
              variant="default"
              data-batch-done-close="true"
              className="shrink-0 whitespace-nowrap"
              onClick={() => state.handleDialogOpenChange(false)}
            >
              {t('external.batchCloseDone')}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className="shrink-0 whitespace-nowrap"
                disabled={state.isInstalling}
                onClick={() => state.handleDialogOpenChange(false)}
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
                    state.localBatchPhase !== 'ready' ||
                    !state.batchSummary.canStartInstall ||
                    (batchNeedsTrustedConfirm && !state.localBatchTrustedConfirmed)
                  }
                  onClick={() => void state.handleConfirmBatchInstall()}
                >
                  <Download size={14} aria-hidden="true" />
                  {state.localBatchPhase === 'installing'
                    ? t('external.batchInstallingProgress', {
                        done: batchInstallCompletedCount,
                        total: batchInstallTargetCount,
                      })
                    : t('external.batchConfirmInstall', {
                        count: state.batchSummary.readyEntries.length,
                      })}
                </Button>
              ) : (
                <Button
                  type="button"
                  data-single-confirm-install="true"
                  variant={state.activeSingleNeedsTrustedConfirm ? 'destructive' : 'default'}
                  className="shrink-0 whitespace-nowrap"
                  disabled={
                    state.isInstalling ||
                    (state.sourceMode === 'url'
                      ? state.urlPreviewing
                      : state.localSinglePreviewing) ||
                    !state.activeSinglePreview ||
                    state.activeSingleBlockedByPolicy ||
                    (state.activeSingleNeedsTrustedConfirm && !state.activeSingleTrustedConfirmed)
                  }
                  onClick={() => void state.handleConfirmSingleInstall()}
                >
                  <Download size={14} aria-hidden="true" />
                  {state.isInstalling
                    ? t(updatingOrca ? 'external.orca.updating' : 'external.installing')
                    : updatingOrca
                      ? t(
                          state.activeSingleNeedsTrustedConfirm
                            ? 'external.orca.approveUpdate'
                            : 'external.orca.confirmUpdate',
                        )
                      : state.activeSingleCanDevReload
                        ? t('external.confirmDevReload')
                        : state.activeSinglePreview?.existingVersion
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
