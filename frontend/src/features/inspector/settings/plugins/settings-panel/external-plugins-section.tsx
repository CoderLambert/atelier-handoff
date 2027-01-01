/**
 * @file 外部插件分区视图（诊断刷新、本地批量更新、已安装列表、官方示例与 Orca 本机扩展目录）。
 * @implementation 将外部插件工具栏、批量更新结果提示、空态及官方示例、Orca 市场入口和本机插件卡片从主设置面板中拆出。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { orcaLocalSource, orcaPackages } from '@shared/plugins/orca-catalog';
import type { ReactNode } from 'react';
import { CircleArrowUp, Download, Plus, Puzzle, RefreshCw, Sparkles, X } from 'lucide-react';
import type {
  ExternalPluginUpdateAllLocalResponse,
  InstalledExternalPlugin,
} from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { ResolvedWorkbenchPlugin } from '@/app/plugins';
import { OrcaMarketDialog } from '../orca-market/market-dialog';
import { OFFICIAL_PLUGIN_EXAMPLES } from '../external-plugin-manager';
import { AppTooltip } from '@components/ui/tooltip';

const catalogs = [
  { heading: 'external.officialExamplesHeading', examples: OFFICIAL_PLUGIN_EXAMPLES, orca: false },
  {
    heading: 'external.orca.heading',
    examples: orcaPackages.map(
      ({ id, directory }) =>
        ({
          id,
          source: orcaLocalSource(directory),
          trustLevel: 'trusted-host',
          titleKey: `external.orca.${directory}.title`,
          descriptionKey: `external.orca.${directory}.description`,
        }) as const,
    ),
    orca: true,
  },
] as const;

export interface ExternalPluginsSectionProps {
  projects: readonly { id: string; name: string }[];
  activeProjectId?: string;
  externalPlugins: ResolvedWorkbenchPlugin[];
  installedCount: number;
  installedById: ReadonlyMap<string, InstalledExternalPlugin>;
  localInstalledCount: number;
  diagnosticsFetching: boolean;
  updateAllLocalPending: boolean;
  batchUpdateResult?: ExternalPluginUpdateAllLocalResponse;
  renderPluginRow(item: ResolvedWorkbenchPlugin): ReactNode;
  onRefreshDiagnostics(): void;
  onUpdateAllLocal(): void;
  onDismissBatchUpdateResult(): void;
  onOpenInstallDialog(): void;
  onInstallOfficialExample(source: string): void;
}

export function ExternalPluginsSection({
  projects,
  activeProjectId,
  externalPlugins,
  installedCount,
  installedById,
  localInstalledCount,
  diagnosticsFetching,
  updateAllLocalPending,
  batchUpdateResult,
  renderPluginRow,
  onRefreshDiagnostics,
  onUpdateAllLocal,
  onDismissBatchUpdateResult,
  onOpenInstallDialog,
  onInstallOfficialExample,
}: ExternalPluginsSectionProps) {
  const { t } = useUiTranslation('plugins');

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          {t('group.external')}
        </h3>
        <div className="flex items-center gap-1.5">
          {installedCount > 0 ? (
            <AppTooltip content={t('diagnostics.refresh')}>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-refresh-plugin-diagnostics="true"
                aria-label={t('diagnostics.refresh')}
                disabled={diagnosticsFetching}
                onClick={onRefreshDiagnostics}
              >
                <RefreshCw
                  size={13}
                  className={diagnosticsFetching ? 'animate-spin' : undefined}
                  aria-hidden="true"
                />
              </Button>
            </AppTooltip>
          ) : null}
          {localInstalledCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-update-all-local-plugins="true"
              className="h-7 text-xs"
              disabled={updateAllLocalPending}
              onClick={onUpdateAllLocal}
            >
              <CircleArrowUp
                size={13}
                className={updateAllLocalPending ? 'mr-1 animate-spin' : 'mr-1'}
                aria-hidden="true"
              />
              {updateAllLocalPending
                ? t('external.updatingAllLocal')
                : `${t('external.updateAllLocalButton')} (${localInstalledCount})`}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={onOpenInstallDialog}
          >
            <Plus size={13} className="mr-1" aria-hidden="true" />
            {t('external.installButton')}
          </Button>
        </div>
      </div>

      {batchUpdateResult ? (
        <div
          data-local-batch-update-result="true"
          className="border-border bg-muted/40 space-y-1.5 rounded-xl border px-3.5 py-2.5 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <p className="font-medium">
                {batchUpdateResult.updatedCount === 0 &&
                batchUpdateResult.needsConfirmationCount === 0 &&
                batchUpdateResult.failedCount === 0
                  ? t('external.updateAllLocalAllUpToDate', {
                      count: batchUpdateResult.total,
                    })
                  : t('external.updateAllLocalSummary', {
                      updated: batchUpdateResult.updatedCount,
                      upToDate: batchUpdateResult.upToDateCount,
                    })}
              </p>
              {batchUpdateResult.needsConfirmationCount > 0 ? (
                <p className="text-muted-foreground font-medium">
                  {t('external.updateAllLocalNeedsConfirm', {
                    count: batchUpdateResult.needsConfirmationCount,
                  })}
                </p>
              ) : null}
              {batchUpdateResult.failedCount > 0 ? (
                <p className="text-destructive">
                  {t('external.updateAllLocalFailed', {
                    count: batchUpdateResult.failedCount,
                  })}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t('toast.close')}
              onClick={onDismissBatchUpdateResult}
            >
              <X size={13} aria-hidden="true" />
            </Button>
          </div>
          {batchUpdateResult.results.some(
            (item) => item.status === 'needs-confirmation' || item.status === 'failed',
          ) ? (
            <ul className="text-muted-foreground list-disc space-y-0.5 pl-4">
              {batchUpdateResult.results
                .filter((item) => item.status === 'needs-confirmation' || item.status === 'failed')
                .map((item) => (
                  <li key={item.pluginId}>
                    <span className="text-foreground font-medium">{item.name}</span>
                    {item.reason ? `：${item.reason}` : ''}
                  </li>
                ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {externalPlugins.length > 0 ? (
        <div className="space-y-2">{externalPlugins.map(renderPluginRow)}</div>
      ) : (
        <div className="border-border bg-muted/30 flex items-center gap-3 rounded-xl border border-dashed p-4">
          <Puzzle size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
          <p className="text-muted-foreground text-xs leading-relaxed">{t('external.empty')}</p>
        </div>
      )}

      {catalogs.map((catalog) => (
        <div key={catalog.heading} className="space-y-2 pt-2">
          <div className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
            <Sparkles size={13} aria-hidden="true" />
            <span>{t(catalog.heading)}</span>
            {catalog.orca ? (
              <OrcaMarketDialog
                projects={projects}
                activeProjectId={activeProjectId}
                onInstall={onInstallOfficialExample}
              />
            ) : null}
          </div>
          <div className="space-y-2">
            {catalog.examples.map((example) => {
              const isInstalled = installedById.has(example.id);
              return (
                <div
                  key={example.id}
                  data-official-plugin-example={catalog.orca ? undefined : example.id}
                  data-orca-plugin={catalog.orca ? example.id : undefined}
                  className="border-border bg-card flex items-center justify-between gap-4 rounded-xl border p-3.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{t(example.titleKey)}</span>
                      <Badge
                        variant={example.trustLevel === 'trusted-host' ? 'destructive' : 'outline'}
                      >
                        {t(
                          example.trustLevel === 'trusted-host'
                            ? 'trusted.badgeTrustedHost'
                            : 'trusted.badgeSandboxed',
                        )}
                      </Badge>
                      <span className="text-muted-foreground font-mono text-xs">{example.id}</span>
                    </div>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {t(example.descriptionKey)}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {isInstalled ? (
                      <Badge variant="secondary">{t('external.exampleInstalled')}</Badge>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-install-official-example={catalog.orca ? undefined : example.id}
                        data-install-orca-plugin={catalog.orca ? example.id : undefined}
                        className="h-8 shrink-0 text-xs whitespace-nowrap"
                        onClick={() => onInstallOfficialExample(example.source)}
                      >
                        <Download size={13} className="mr-1.5" aria-hidden="true" />
                        {t('external.installExampleButton')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
