/**
 * @file 渲染 cURL / OpenAPI / Swagger / Postman 导入与差异选择性合并弹窗。
 * @implementation 支持粘贴文本、远程 URL 拉取（经 SSRF 校验）、合并预览 diff 过滤与按项勾选导入。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CloudDownload, Globe, Library, Upload } from 'lucide-react';
import type { ImportPreviewResult } from '../../store.js';
import type { StudioModalSharedProps } from './types.js';
import { HostTooltip } from '../../host-tooltip.js';

export function ImportSpecModal({
  store,
  actions,
  sdk,
  ui,
  t,
  close,
  renderModalShell,
}: StudioModalSharedProps): React.ReactElement {
  const { Button } = ui;
  const [importText, setImportText] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importUrlBusy, setImportUrlBusy] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null);
  const [diffFilter, setDiffFilter] = useState<'all' | 'added' | 'updated' | 'unchanged'>('all');
  const [selectedDiffKeys, setSelectedDiffKeys] = useState<Set<string>>(() => new Set());
  const previewReqIdRef = useRef(0);

  useEffect(() => {
    previewReqIdRef.current += 1;
    setImportText('');
    setImportUrl('');
    setImportUrlBusy(false);
    setImportBusy(false);
    setImportPreview(null);
    setDiffFilter('all');
    setSelectedDiffKeys(new Set());
  }, [store.activeModal, store.projectId]);

  const isCurl = store.activeModal === 'import-curl';

  const openDiffPreview = (preview: ImportPreviewResult) => {
    const changedKeys = preview.diff.items
      .filter((it) => it.status !== 'unchanged')
      .map((it) => it.key);
    setImportPreview(preview);
    setDiffFilter('all');
    setSelectedDiffKeys(new Set(changedKeys));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportOrPreview = async () => {
    if (!importText.trim() || importBusy || importUrlBusy) return;
    const reqId = ++previewReqIdRef.current;
    setImportBusy(true);
    try {
      if (isCurl) {
        const res = await actions.importRawText(importText, 'curl');
        if (reqId !== previewReqIdRef.current) return;
        sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
        setImportText('');
        close();
        return;
      }
      const preview = await actions.previewImportRawText(importText, 'spec-import');
      if (reqId !== previewReqIdRef.current) return;
      openDiffPreview(preview);
    } catch (err) {
      if (reqId !== previewReqIdRef.current) return;
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      if (reqId === previewReqIdRef.current) {
        setImportBusy(false);
      }
    }
  };

  const handleFetchUrlPreview = async () => {
    const trimmed = importUrl.trim();
    if (!trimmed || importUrlBusy || importBusy) return;
    const reqId = ++previewReqIdRef.current;
    setImportUrlBusy(true);
    try {
      const preview = await actions.previewImportFromUrl(trimmed);
      if (reqId !== previewReqIdRef.current) return;
      openDiffPreview(preview);
    } catch (err) {
      if (reqId !== previewReqIdRef.current) return;
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      if (reqId === previewReqIdRef.current) {
        setImportUrlBusy(false);
      }
    }
  };

  const handleConfirmMerge = async () => {
    if (!importPreview || selectedDiffKeys.size === 0 || importBusy) return;
    const reqId = ++previewReqIdRef.current;
    setImportBusy(true);
    try {
      const res = await actions.importRawText(
        importPreview.content,
        importPreview.origin,
        Array.from(selectedDiffKeys),
      );
      if (reqId !== previewReqIdRef.current) return;
      sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
      setImportPreview(null);
      setImportUrl('');
      setImportText('');
      close();
    } catch (err) {
      if (reqId !== previewReqIdRef.current) return;
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      if (reqId === previewReqIdRef.current) {
        setImportBusy(false);
      }
    }
  };

  if (!isCurl && importPreview) {
    const { diff } = importPreview;
    const filterTabs: Array<{
      id: 'all' | 'added' | 'updated' | 'unchanged';
      label: string;
      count: number;
    }> = [
      { id: 'all', label: t('diffFilterAll'), count: diff.items.length },
      { id: 'added', label: t('diffFilterAdded'), count: diff.added },
      { id: 'updated', label: t('diffFilterUpdated'), count: diff.updated },
      { id: 'unchanged', label: t('diffFilterUnchanged'), count: diff.unchanged },
    ];

    const visibleItems =
      diffFilter === 'all' ? diff.items : diff.items.filter((item) => item.status === diffFilter);

    const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % filterTabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + filterTabs.length) % filterTabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = filterTabs.length - 1;
      if (nextIdx >= 0) {
        const nextTab = filterTabs[nextIdx];
        if (!nextTab) return;
        e.preventDefault();
        setDiffFilter(nextTab.id);
        const container = e.currentTarget.parentElement;
        const nextBtn = container?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIdx];
        nextBtn?.focus();
      }
    };

    const toggleDiffKey = (key: string) => {
      setSelectedDiffKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    };

    const selectVisible = () => {
      setSelectedDiffKeys((prev) => {
        const next = new Set(prev);
        for (const it of visibleItems) next.add(it.key);
        return next;
      });
    };

    const clearVisible = () => {
      setSelectedDiffKeys((prev) => {
        const next = new Set(prev);
        for (const it of visibleItems) next.delete(it.key);
        return next;
      });
    };

    const statusLabel = (status: 'added' | 'updated' | 'unchanged') => {
      if (status === 'added') return t('diffStatusAdded');
      if (status === 'updated') return t('diffStatusUpdated');
      return t('diffStatusUnchanged');
    };

    return renderModalShell(
      t('diffPreviewTitle'),
      <>
        <div className="as-diff-banner">
          <div className="as-diff-banner-target">
            <span className="as-diff-banner-label">
              {diff.existingCollectionId ? t('diffMergeInto') : t('diffNewCollection')}:
            </span>
            <strong className="as-diff-banner-name">
              {diff.existingCollectionName ?? diff.collectionName}
            </strong>
            {diff.preservedManual > 0 && (
              <span className="as-diff-preserved as-tabular">
                {t('diffPreservedManual')}: {diff.preservedManual}
              </span>
            )}
          </div>
          <div className="as-diff-counters as-tabular">
            <span className="as-diff-pill as-diff-pill--added">+{diff.added}</span>
            <span className="as-diff-pill as-diff-pill--updated">~{diff.updated}</span>
            <span className="as-diff-pill as-diff-pill--unchanged">={diff.unchanged}</span>
          </div>
        </div>

        {diff.existingCollectionId && diff.added === 0 && diff.updated === 0 && (
          <div className="as-diff-notice">{t('diffNoChangesNotice')}</div>
        )}

        <div className="as-diff-toolbar">
          <div className="as-diff-tabs" role="tablist" aria-label={t('diffPreviewTitle')}>
            {filterTabs.map((tab, idx) => {
              const active = diffFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`as-diff-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="as-diff-panel"
                  tabIndex={active ? 0 : -1}
                  className="as-diff-tab"
                  data-active={active ? 'true' : 'false'}
                  onClick={() => setDiffFilter(tab.id)}
                  onKeyDown={(e) => handleFilterKeyDown(e, idx)}
                >
                  <span>{tab.label}</span>
                  <span className="as-diff-tab-count as-tabular">{tab.count}</span>
                </button>
              );
            })}
          </div>
          <div className="as-diff-select-actions">
            <span className="as-diff-selected-count as-tabular">
              {diffFilter === 'all'
                ? `${selectedDiffKeys.size}/${diff.items.length}`
                : `${visibleItems.filter((it) => selectedDiffKeys.has(it.key)).length}/${visibleItems.length}`}
            </span>
            <Button type="button" variant="outline" size="xs" onClick={selectVisible}>
              {t('diffSelectAll')}
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={clearVisible}>
              {t('diffDeselectAll')}
            </Button>
          </div>
        </div>

        <div
          id="as-diff-panel"
          role="tabpanel"
          aria-labelledby={`as-diff-tab-${diffFilter}`}
          className="as-diff-list"
        >
          {visibleItems.length === 0 ? (
            <div className="as-diff-empty">{t('diffEmptyFilter')}</div>
          ) : (
            visibleItems.map((item) => {
              const checked = selectedDiffKeys.has(item.key);
              return (
                <label
                  key={`${item.key}::${item.incomingId}`}
                  className="as-diff-row"
                  data-status={item.status}
                  data-checked={checked ? 'true' : 'false'}
                >
                  <ui.Checkbox checked={checked} onCheckedChange={() => toggleDiffKey(item.key)} />
                  <div className="as-diff-row-body">
                    <div className="as-diff-row-top">
                      <span className="as-method" data-method={item.method}>
                        {item.method}
                      </span>
                      <span className="as-diff-row-name">{item.name}</span>
                      <span className={`as-diff-status as-diff-status--${item.status}`}>
                        {statusLabel(item.status)}
                      </span>
                    </div>
                    <div className="as-diff-row-url">{item.url}</div>
                    {item.changes.length > 0 && (
                      <div className="as-diff-changes">
                        {item.changes.map((chg, ci) => (
                          <HostTooltip
                            key={`${item.key}-${chg.field}-${ci}`}
                            content={
                              chg.before !== undefined || chg.after !== undefined
                                ? `${chg.field}: ${chg.before ?? ''} → ${chg.after ?? ''}`
                                : chg.field
                            }
                          >
                            <span className="as-diff-chip">
                              <strong>{chg.field}</strong>
                              {chg.before !== undefined && chg.after !== undefined && (
                                <span className="as-diff-chip-val">
                                  {chg.before.slice(0, 28)} → {chg.after.slice(0, 28)}
                                </span>
                              )}
                            </span>
                          </HostTooltip>
                        ))}
                      </div>
                    )}
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div className="as-diff-footer">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={importBusy}
            onClick={() => setImportPreview(null)}
          >
            <ArrowLeft size={12} aria-hidden="true" />
            <span>{t('diffBackToEdit')}</span>
          </Button>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button type="button" variant="outline" size="sm" disabled={importBusy} onClick={close}>
              {t('close')}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={importBusy || selectedDiffKeys.size === 0}
              onClick={() => void handleConfirmMerge()}
            >
              <Check size={12} aria-hidden="true" />
              <span>
                {t('diffConfirmMerge')} ({selectedDiffKeys.size})
              </span>
            </Button>
          </div>
        </div>
      </>,
      true,
    );
  }

  return renderModalShell(
    isCurl ? t('importCurl') : t('importModalTitle'),
    <>
      {!isCurl && (
        <>
          <div className="as-import-url-box">
            <label className="as-import-url-label" htmlFor="as-import-remote-url">
              <Globe size={12} aria-hidden="true" />
              <span>{t('importUrlLabel')}</span>
            </label>
            <div className="as-import-url-row">
              <input
                id="as-import-remote-url"
                type="url"
                className="as-import-url-input"
                spellCheck={false}
                autoComplete="off"
                value={importUrl}
                disabled={importUrlBusy || importBusy}
                placeholder={t('importUrlPlaceholder')}
                onChange={(e) => setImportUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleFetchUrlPreview();
                  }
                }}
              />
              <Button
                type="button"
                variant="default"
                size="xs"
                disabled={importUrlBusy || importBusy || !importUrl.trim()}
                onClick={() => void handleFetchUrlPreview()}
              >
                <CloudDownload size={12} aria-hidden="true" />
                <span>{importUrlBusy ? t('importUrlFetching') : t('importUrlPreviewBtn')}</span>
              </Button>
            </div>
          </div>
          <div className="as-import-divider">
            <span>{t('importOrDivider')}</span>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <label className="as-file-pick-btn">
              <Upload size={12} aria-hidden="true" />
              <span>{t('formDataPickFile')} (.json / .yaml / .yml)</span>
              <input
                type="file"
                accept=".json,.yaml,.yml"
                className="as-sr-only"
                onChange={handleFileUpload}
              />
            </label>
            <button
              type="button"
              className="as-hub-jump-btn"
              onClick={() => actions.setActiveModal('import-hub')}
            >
              <Library size={12} aria-hidden="true" />
              <span>{t('hubBrowseLink')}</span>
              <ArrowRight size={11} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
      <ui.Textarea
        className="as-textarea"
        style={{ minHeight: 190 }}
        value={importText}
        placeholder={
          isCurl
            ? `curl -X POST 'https://api.example.com/v1/login' \n  -H 'Content-Type: application/json' \n  --data-raw '{"email":"demo@example.com"}'`
            : 'Paste OpenAPI 3.0 / Swagger 2.0 (JSON or YAML) or Postman v2.1 Collection JSON…'
        }
        onChange={(e) => setImportText(e.target.value)}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
        <Button type="button" variant="outline" size="sm" onClick={close}>
          {t('close')}
        </Button>
        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={importBusy || importUrlBusy || !importText.trim()}
          onClick={() => void handleImportOrPreview()}
        >
          <span>{isCurl ? t('importBtn') : t('importPreviewBtn')}</span>
        </Button>
      </div>
    </>,
  );
}
