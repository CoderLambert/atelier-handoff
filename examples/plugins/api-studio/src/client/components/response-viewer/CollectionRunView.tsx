/**
 * @file 渲染 API Studio 集合批量运行（Collection Runner）流式汇总视图。
 * @implementation 支持按全部/通过/失败过滤、重跑全部或失败用例、导出 Markdown/JSON 报告以及一键将失败报告发送至 AI 对话框。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useEffect, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
  Sparkles,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildRunReportDownloadFilename,
  exportCollectionRunAsJson,
  exportCollectionRunAsMarkdown,
} from '../../../shared/exporters.js';
import { buildCollectionFailurePrompt } from '../../../shared/redaction.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../../store.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

export interface CollectionRunViewProps {
  store: ApiStudioStoreState;
  run: NonNullable<ApiStudioStoreState['batchRun']>;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function CollectionRunView({
  store,
  run,
  actions,
  sdk,
  ui,
  t,
}: CollectionRunViewProps): React.ReactElement {
  const { Button, Badge } = ui;
  const [runnerFilter, setRunnerFilter] = useState<'all' | 'passed' | 'failed'>('all');

  useEffect(() => {
    setRunnerFilter('all');
  }, [run.runId]);

  const passed = run.items.filter((i) => i.passed).length;
  const failed = run.items.length - passed;
  const failedEndpointIds = run.items.filter((i) => !i.passed).map((i) => i.endpointId);
  const filteredItems =
    runnerFilter === 'all'
      ? run.items
      : runnerFilter === 'passed'
        ? run.items.filter((i) => i.passed)
        : run.items.filter((i) => !i.passed);

  const buildCurrentSummary = () =>
    run.summary ?? {
      runId: run.runId,
      collectionId: run.collectionId,
      collectionName: run.collectionName,
      folderName: run.folderName,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: run.items.reduce((s, i) => s + i.durationMs, 0),
      total: run.total || run.items.length,
      passed,
      failed,
      items: run.items,
    };

  const handleSendFailuresToAi = async () => {
    const prompt = buildCollectionFailurePrompt(buildCurrentSummary());
    const res = await sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: 'replace',
      focus: true,
    });
    if (res.ok) {
      sdk.ui.toast({ message: 'Inserted failure report into chat composer', tone: 'success' });
    } else {
      sdk.ui.toast({ message: res.message || `Failed: ${res.reason}`, tone: 'error' });
    }
  };

  const handleDownloadRunReport = (format: 'markdown' | 'json') => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return;
    const summary = buildCurrentSummary();
    const content =
      format === 'markdown'
        ? exportCollectionRunAsMarkdown(summary)
        : exportCollectionRunAsJson(summary);
    const filename = buildRunReportDownloadFilename(run.collectionName, format);
    const mime =
      format === 'markdown' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const filterOptions: ReadonlyArray<{
    id: 'all' | 'passed' | 'failed';
    label: string;
    count: number;
  }> = [
    { id: 'all', label: t('runnerFilterAll'), count: run.items.length },
    { id: 'passed', label: t('runnerFilterPassed'), count: passed },
    { id: 'failed', label: t('runnerFilterFailed'), count: failed },
  ];

  const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % filterOptions.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + filterOptions.length) % filterOptions.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = filterOptions.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const opt = filterOptions[nextIdx];
      if (opt) {
        setRunnerFilter(opt.id);
        const tablist = e.currentTarget.parentElement;
        const btns = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        btns?.[nextIdx]?.focus();
      }
    }
  };

  return (
    <section className="as-pane" aria-label="Collection Runner Output">
      <div className="as-resp-meta">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {run.running && <Loader2 size={13} className="as-spin" aria-hidden="true" />}
          <strong>
            {run.collectionName}
            {run.folderName ? ` / ${run.folderName}` : ''}
          </strong>
          <Badge variant="secondary" className="as-tabular">
            {run.items.length}/{run.total || run.items.length}
          </Badge>
          <Badge variant={failed > 0 ? 'destructive' : 'default'} className="as-tabular">
            {passed} Pass / {failed} Fail
          </Badge>
          {run.datasetName && (
            <Badge variant="outline" className="as-tabular">
              {run.datasetName} ({run.iterationCount ?? 1})
            </Badge>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          {run.running ? (
            <Button
              type="button"
              variant="destructive"
              size="xs"
              onClick={actions.cancelCollectionRun}
            >
              <Square size={11} aria-hidden="true" />
              <span>{t('stopRun')}</span>
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void actions.runCollectionStream(run.collectionId, run.folderId)}
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>{t('runnerRerunAll')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  actions.openDatasetRunModal({
                    collectionId: run.collectionId,
                    folderId: run.folderId,
                    collectionName: run.collectionName,
                    folderName: run.folderName,
                  })
                }
              >
                <span>{t('runnerDatasetBtn')}</span>
              </Button>
              {failedEndpointIds.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    void actions.runCollectionStream(
                      run.collectionId,
                      run.folderId,
                      failedEndpointIds,
                    )
                  }
                >
                  <RotateCcw size={11} aria-hidden="true" />
                  <span>{t('runnerRerunFailed')}</span>
                </Button>
              )}
              {run.items.length > 0 && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => handleDownloadRunReport('markdown')}
                  >
                    <Download size={11} aria-hidden="true" />
                    <span>{t('runnerExportMd')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => handleDownloadRunReport('json')}
                  >
                    <Download size={11} aria-hidden="true" />
                    <span>{t('runnerExportJson')}</span>
                  </Button>
                </>
              )}
              {failed > 0 && (
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  onClick={() => void handleSendFailuresToAi()}
                >
                  <Sparkles size={11} aria-hidden="true" />
                  <span>{t('sendFailedToAi')}</span>
                </Button>
              )}
            </>
          )}
          <button
            type="button"
            className="as-icon-btn"
            onClick={actions.clearBatchRun}
            aria-label="Close Batch Run"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="as-runner-toolbar">
        <div className="as-export-tabs" role="tablist" aria-label="Filter run results">
          {filterOptions.map((opt, idx) => {
            const selected = runnerFilter === opt.id;
            return (
              <button
                key={opt.id}
                id={`as-runner-filter-${opt.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="as-runner-results-panel"
                tabIndex={selected ? 0 : -1}
                className="as-export-fmt-btn as-tabular"
                data-active={selected}
                onKeyDown={(e) => handleFilterKeyDown(e, idx)}
                onClick={() => setRunnerFilter(opt.id)}
              >
                {opt.label} ({opt.count})
              </button>
            );
          })}
        </div>
      </div>

      {run.error && <div className="as-diag-banner">{run.error}</div>}

      <div
        id="as-runner-results-panel"
        role="tabpanel"
        aria-labelledby={`as-runner-filter-${runnerFilter}`}
        className="as-pane-scroll"
      >
        {filteredItems.length === 0 && run.items.length > 0 ? (
          <div className="as-empty">
            <p>{t('runnerEmptyFilter')}</p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setRunnerFilter('all')}
            >
              {t('runnerFilterAll')}
            </Button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {filteredItems.map((item) => (
              <HostTooltip
                key={`${item.endpointId}-${item.index}`}
                content={t('runnerOpenEndpoint')}
              >
                <button
                  type="button"
                  className="as-runner-row"
                  data-passed={item.passed}
                  onClick={() => {
                    const col = store.collections.find((c) => c.id === run.collectionId);
                    const ep = col?.endpoints.find((e) => e.id === item.endpointId);
                    if (col && ep) actions.openEndpointTab(col.id, ep);
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    {item.passed ? (
                      <CheckCircle2 size={13} className="as-runner-icon-pass" aria-hidden="true" />
                    ) : (
                      <XCircle size={13} className="as-runner-icon-fail" aria-hidden="true" />
                    )}
                    <span className="as-method" data-method={item.method}>
                      {item.method}
                    </span>
                    {item.rowLabel && (
                      <Badge variant="secondary" className="as-tabular">
                        {item.rowLabel}
                      </Badge>
                    )}
                    <span className="as-tree-label" style={{ fontWeight: 500 }}>
                      {item.endpointName}
                    </span>
                    <span className="as-tree-label" style={{ color: 'var(--ui-muted-foreground)' }}>
                      {item.url}
                    </span>
                  </div>
                  <div className="as-runner-metrics">
                    <span>{item.status !== null ? `HTTP ${item.status}` : 'ERR'}</span>
                    <span>{item.durationMs}ms</span>
                    {item.assertionsTotal > 0 && (
                      <Badge
                        variant={
                          item.assertionsPassed === item.assertionsTotal
                            ? 'secondary'
                            : 'destructive'
                        }
                      >
                        {item.assertionsPassed}/{item.assertionsTotal}
                      </Badge>
                    )}
                    {item.schemaValid === false && (
                      <Badge variant="destructive">
                        Schema ({item.schemaViolations?.length ?? 0})
                      </Badge>
                    )}
                  </div>
                </button>
              </HostTooltip>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
