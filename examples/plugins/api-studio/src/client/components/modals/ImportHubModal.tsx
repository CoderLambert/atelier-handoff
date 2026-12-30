/**
 * @file 渲染公共 API Hub 模板库检索与一键导入弹窗。
 * @implementation 支持按分类与关键词筛选内置模板，提供精选模板即时导入与官方完整 Spec 远程拉取回退。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, CloudDownload, Globe, Search, X } from 'lucide-react';
import {
  API_HUB_CATEGORIES,
  API_HUB_TEMPLATES,
  filterHubTemplates,
  serializeHubTemplateSpec,
  type ApiHubCategory,
  type ApiHubTemplate,
} from '../../../shared/hub-templates.js';
import type { StudioModalSharedProps } from './types.js';
import { HostTooltip } from '../../host-tooltip.js';

export function ImportHubModal({
  store,
  actions,
  sdk,
  ui,
  t,
  close,
  renderModalShell,
}: StudioModalSharedProps): React.ReactElement {
  const { Button } = ui;
  const [hubQuery, setHubQuery] = useState('');
  const [hubCategory, setHubCategory] = useState<ApiHubCategory>('all');
  const [hubImportingKey, setHubImportingKey] = useState<string | null>(null);
  const [hubOfficialError, setHubOfficialError] = useState<{
    template: ApiHubTemplate;
    message: string;
  } | null>(null);
  const hubReqIdRef = useRef(0);

  useEffect(() => {
    hubReqIdRef.current += 1;
    setHubQuery('');
    setHubCategory('all');
    setHubImportingKey(null);
    setHubOfficialError(null);
  }, [store.projectId]);

  const filteredTemplates = filterHubTemplates(API_HUB_TEMPLATES, hubQuery, hubCategory);
  const importedOrigins = new Set(
    store.collections.map((c) => c.source?.origin).filter((o): o is string => Boolean(o)),
  );

  const categoryLabel = (cat: ApiHubCategory): string => {
    switch (cat) {
      case 'ai':
        return t('hubCategoryAi');
      case 'devtools':
        return t('hubCategoryDevtools');
      case 'payments':
        return t('hubCategoryPayments');
      case 'demo':
        return t('hubCategoryDemo');
      default:
        return t('hubCategoryAll');
    }
  };

  const handleCategoryKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % API_HUB_CATEGORIES.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + API_HUB_CATEGORIES.length) % API_HUB_CATEGORIES.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = API_HUB_CATEGORIES.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const nextCat = API_HUB_CATEGORIES[nextIdx];
      if (nextCat) {
        setHubCategory(nextCat);
        const tablist = e.currentTarget.parentElement;
        const btns = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        btns?.[nextIdx]?.focus();
      }
    }
  };

  const handleImportTemplate = async (tpl: ApiHubTemplate) => {
    const reqId = ++hubReqIdRef.current;
    setHubOfficialError(null);
    setHubImportingKey(`${tpl.id}:sample`);
    try {
      const res = await actions.importRawText(serializeHubTemplateSpec(tpl), `api-hub:${tpl.id}`);
      if (reqId !== hubReqIdRef.current) return;
      sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3000 });
      close();
    } catch (err) {
      if (reqId !== hubReqIdRef.current) return;
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      if (reqId === hubReqIdRef.current) {
        setHubImportingKey(null);
      }
    }
  };

  const handleImportOfficialSpec = async (tpl: ApiHubTemplate) => {
    const reqId = ++hubReqIdRef.current;
    setHubOfficialError(null);
    setHubImportingKey(`${tpl.id}:official`);
    try {
      const res = await actions.importHubOfficialSpec(tpl.id);
      if (reqId !== hubReqIdRef.current) return;
      sdk.ui.toast({ message: res.message, tone: 'success', durationMs: 3500 });
      close();
    } catch (err) {
      if (reqId !== hubReqIdRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      setHubOfficialError({ template: tpl, message: msg });
      sdk.ui.toast({ message: msg, tone: 'error' });
    } finally {
      if (reqId === hubReqIdRef.current) {
        setHubImportingKey(null);
      }
    }
  };

  return renderModalShell(
    t('hubModalTitle'),
    <>
      <p className="as-hub-hint">{t('hubOfficialHint')}</p>

      {hubOfficialError && (
        <div className="as-hub-error-banner" role="alert">
          <div className="as-hub-error-copy">
            <strong>
              {t('hubOfficialFailedTitle')} ({hubOfficialError.template.name})
            </strong>
            <span>{hubOfficialError.message}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={hubImportingKey !== null}
            onClick={() => void handleImportTemplate(hubOfficialError.template)}
          >
            <CloudDownload size={11} aria-hidden="true" />
            <span>{t('hubFallbackToSample')}</span>
          </Button>
        </div>
      )}

      <div className="as-hub-toolbar">
        <div className="as-hub-search">
          <Search size={12} aria-hidden="true" />
          <input
            type="text"
            value={hubQuery}
            spellCheck={false}
            placeholder={t('hubSearchPlaceholder')}
            aria-label={t('hubSearchPlaceholder')}
            onChange={(e) => setHubQuery(e.target.value)}
          />
          {hubQuery && (
            <HostTooltip content={t('clearSearch')}>
              <button
                type="button"
                className="as-search-clear-btn"
                aria-label={t('clearSearch')}
                onClick={() => setHubQuery('')}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </HostTooltip>
          )}
        </div>

        <div className="as-hub-cats" role="tablist" aria-label={t('hubCategoryLabel')}>
          {API_HUB_CATEGORIES.map((cat, idx) => {
            const selected = hubCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className="as-hub-cat-btn"
                data-active={selected}
                onKeyDown={(e) => handleCategoryKeyDown(e, idx)}
                onClick={() => setHubCategory(cat)}
              >
                {categoryLabel(cat)}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" aria-label={categoryLabel(hubCategory)}>
        {filteredTemplates.length === 0 ? (
          <div className="as-empty as-hub-empty">
            <div>{t('hubNoMatch')}</div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                setHubQuery('');
                setHubCategory('all');
              }}
            >
              {t('clearSearch')}
            </Button>
          </div>
        ) : (
          <div className="as-hub-grid">
            {filteredTemplates.map((tpl) => {
              const officialImported = importedOrigins.has(`api-hub-official:${tpl.id}`);
              const sampleImported = importedOrigins.has(`api-hub:${tpl.id}`);
              const anyImported = officialImported || sampleImported;
              const isOfficialBusy = hubImportingKey === `${tpl.id}:official`;
              const isSampleBusy = hubImportingKey === `${tpl.id}:sample`;
              const hasOfficial = Boolean(tpl.officialSpecUrl);
              return (
                <article key={tpl.id} className="as-hub-card">
                  <div className="as-hub-card-head">
                    <div className="as-hub-card-title-wrap">
                      <span className="as-hub-provider">{tpl.provider}</span>
                      <strong className="as-hub-title">{tpl.name}</strong>
                    </div>
                    <div className="as-hub-badges">
                      {anyImported && (
                        <span className="as-hub-imported">
                          <Check size={10} aria-hidden="true" />
                          <span>
                            {officialImported ? t('hubOfficialBadge') : t('hubImportedBadge')}
                          </span>
                        </span>
                      )}
                      <span className="as-hub-version">{tpl.version}</span>
                    </div>
                  </div>

                  <p className="as-hub-desc">
                    {store.locale === 'zh' ? tpl.description.zh : tpl.description.en}
                  </p>

                  <div className="as-hub-meta">
                    <HostTooltip content={tpl.baseUrl}>
                      <code className="as-hub-baseurl">{tpl.baseUrl}</code>
                    </HostTooltip>
                    {hasOfficial && tpl.officialEndpointEstimate && (
                      <span className="as-hub-official-meta">
                        {tpl.officialEndpointEstimate} {t('hubEndpointsUnit')}
                        {tpl.officialSpecSizeHint ? ` · ${tpl.officialSpecSizeHint}` : ''}
                      </span>
                    )}
                  </div>

                  <div className="as-hub-foot">
                    <div className="as-hub-stats">
                      <span className="as-hub-stat-count">
                        {tpl.endpointCount} {t('hubEndpointsUnit')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{tpl.authSummary}</span>
                    </div>
                    <div className="as-hub-actions">
                      {hasOfficial && (
                        <Button
                          type="button"
                          variant={officialImported ? 'outline' : 'default'}
                          size="xs"
                          disabled={hubImportingKey !== null}
                          onClick={() => void handleImportOfficialSpec(tpl)}
                        >
                          <Globe size={11} aria-hidden="true" />
                          <span>
                            {isOfficialBusy ? t('hubImportingOfficial') : t('hubImportOfficial')}
                          </span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant={hasOfficial ? 'outline' : sampleImported ? 'outline' : 'default'}
                        size="xs"
                        disabled={hubImportingKey !== null}
                        onClick={() => void handleImportTemplate(tpl)}
                      >
                        <CloudDownload size={11} aria-hidden="true" />
                        <span>
                          {isSampleBusy
                            ? t('hubImporting')
                            : hasOfficial
                              ? t('hubImportSample')
                              : sampleImported
                                ? t('hubReimport')
                                : t('hubImportOneClick')}
                        </span>
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </>,
    true,
  );
}
