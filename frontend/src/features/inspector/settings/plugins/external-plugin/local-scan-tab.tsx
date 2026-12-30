/**
 * @file 外部插件安装弹窗中的本地目录扫描与批量导入标签页视图。
 * @implementation 展示目录选择空态、扫描结果多选列表、批量预览/安装面板以及单条本地插件安全预览卡片。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Check, FolderOpen, FolderSearch, Layers, RefreshCw } from 'lucide-react';
import type {
  ExternalPluginPreviewResponse,
  ExternalPluginScanLocalResponse,
  ScannedLocalPlugin,
} from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import { useUiTranslation } from '@/i18n';
import { ExternalPluginPreviewCard } from '../external-plugin-preview-card';
import { classifyScannedPluginStatus, type BatchPluginEntry } from '../local-plugin-batch';
import { LocalPluginBatchPanel, type BatchPanelPhase } from '../local-plugin-batch-panel';
import { AppTooltip } from '@components/ui/tooltip';

export interface LocalScanTabProps {
  localDirPath: string;
  localScanResult?: ExternalPluginScanLocalResponse;
  localScanning: boolean;
  localScanError?: string;
  localSelectedPaths: ReadonlySet<string>;
  selectedLocalPluginsCount: number;
  allLocalSelected: boolean;
  localSingleSource: string;
  localSinglePreview?: ExternalPluginPreviewResponse;
  localSinglePreviewing: boolean;
  localSingleErrorText?: string;
  localSingleTrustedConfirmed: boolean;
  localSingleInstalling: boolean;
  localBatchPhase: BatchPanelPhase;
  localBatchEntries: BatchPluginEntry[];
  localBatchTrustedConfirmed: boolean;
  isInstalling: boolean;
  allowTrustedHostPlugins: boolean;
  onBrowseAndScan(): void;
  onRefreshScan(rootPath: string): void;
  onToggleSelectAll(): void;
  onToggleSelectPlugin(item: ScannedLocalPlugin): void;
  onStartBatchPreview(): void;
  onPreviewSingle(source: string): void;
  onLocalBatchTrustedConfirmedChange(confirmed: boolean): void;
  onCloseBatchPanel(): void;
  onLocalSingleTrustedConfirmedChange(confirmed: boolean): void;
}

export function LocalScanTab({
  localDirPath,
  localScanResult,
  localScanning,
  localScanError,
  localSelectedPaths,
  selectedLocalPluginsCount,
  allLocalSelected,
  localSingleSource,
  localSinglePreview,
  localSinglePreviewing,
  localSingleErrorText,
  localSingleTrustedConfirmed,
  localSingleInstalling,
  localBatchPhase,
  localBatchEntries,
  localBatchTrustedConfirmed,
  isInstalling,
  allowTrustedHostPlugins,
  onBrowseAndScan,
  onRefreshScan,
  onToggleSelectAll,
  onToggleSelectPlugin,
  onStartBatchPreview,
  onPreviewSingle,
  onLocalBatchTrustedConfirmedChange,
  onCloseBatchPanel,
  onLocalSingleTrustedConfirmedChange,
}: LocalScanTabProps) {
  const { t } = useUiTranslation('plugins');

  return (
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
            onClick={onBrowseAndScan}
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
              <AppTooltip content={localScanResult?.rootPath ?? localDirPath}>
                <div
                  data-local-scan-root-path="true"
                  className="text-muted-foreground truncate font-mono text-2xs"
                >
                  {localScanResult?.rootPath ?? localDirPath}
                </div>
              </AppTooltip>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-local-scan-refresh="true"
                className="shrink-0 whitespace-nowrap"
                disabled={isInstalling || localScanning || !localDirPath.trim()}
                onClick={() => onRefreshScan(localScanResult?.rootPath ?? localDirPath)}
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
                onClick={onBrowseAndScan}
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
                    <Checkbox
                      data-local-select-all="true"
                      className="size-3.5"
                      checked={allLocalSelected}
                      disabled={isInstalling}
                      onCheckedChange={onToggleSelectAll}
                    />
                    <span className="font-medium">
                      {t(allLocalSelected ? 'external.deselectAll' : 'external.selectAll')}
                    </span>
                  </label>
                  <span data-local-selected-count="true" className="text-muted-foreground text-2xs">
                    {t('external.selectedCount', {
                      selected: selectedLocalPluginsCount,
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
                    selectedLocalPluginsCount === 0
                  }
                  onClick={onStartBatchPreview}
                >
                  <Layers className="size-3.5" aria-hidden="true" />
                  {t('external.batchPreviewButton', {
                    count: selectedLocalPluginsCount,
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
                        <Checkbox
                          data-local-plugin-checkbox={item.id}
                          aria-label={item.name}
                          className="mt-0.5 size-3.5 shrink-0"
                          checked={isChecked}
                          disabled={isInstalling}
                          onCheckedChange={() => onToggleSelectPlugin(item)}
                        />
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
                            {installState === 'updatable' ? (
                              <Badge data-local-plugin-updatable={item.id} variant="default">
                                {t('external.scanUpdatableBadge')}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-muted-foreground line-clamp-2 text-2xs leading-relaxed">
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
                        onClick={() => onPreviewSingle(item.source)}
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

      {localBatchPhase !== 'idle' ? (
        <LocalPluginBatchPanel
          phase={localBatchPhase}
          entries={localBatchEntries}
          allowTrustedHostPlugins={allowTrustedHostPlugins}
          trustedConfirmed={localBatchTrustedConfirmed}
          onTrustedConfirmedChange={onLocalBatchTrustedConfirmedChange}
          onClose={onCloseBatchPanel}
        />
      ) : localSinglePreview ? (
        <ExternalPluginPreviewCard
          preview={localSinglePreview}
          allowTrustedHostPlugins={allowTrustedHostPlugins}
          trustedConfirmed={localSingleTrustedConfirmed}
          disabled={localSingleInstalling}
          onTrustedConfirmedChange={onLocalSingleTrustedConfirmedChange}
        />
      ) : null}
    </div>
  );
}
