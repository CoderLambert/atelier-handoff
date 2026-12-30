/**
 * @file 渲染右侧单接口调试编排区（对标 Apifox 一体化胶囊地址栏与无边框 4 列参数表格）。
 * @implementation 编排 RequestUrlBar、RequestBanners、InheritedRowsStrip、ParamGrid、AuthConfigPanel、RequestBodyPanel、RequestRulesPanel 与 RequestSubPanels。
 * @updated 2026-12-29T22:28:00-08:00
 */
import React, { useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Sparkles, Wand2 } from 'lucide-react';
import {
  resolveEffectiveAuth,
  resolveInheritedRows,
  type InheritedKeyValueRow,
} from '../../shared/inheritance.js';
import { detectEndpointSpecDrift } from '../../shared/spec-drift.js';
import { buildSchemaRootDoc } from '../../shared/data-models.js';
import { generateExampleFromSchema } from '../../shared/schema-engine.js';
import {
  extractTemplateTokens,
  splitEndpointBaseUrl,
  syncPathParams,
} from '../../shared/template.js';
import type { KeyValueRow } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { InheritedRowsStrip } from './request-editor/InheritedRowsStrip.js';
import { RequestBanners } from './request-editor/RequestBanners.js';
import { RequestBodyPanel } from './request-editor/RequestBodyPanel.js';
import { RequestRulesPanel } from './request-editor/RequestRulesPanel.js';
import { RequestUrlBar, type ServerChoice } from './request-editor/RequestUrlBar.js';
import { AuthConfigPanel } from './AuthConfigPanel.js';
import { ParamGrid } from './ParamGrid.js';
import {
  CookiesTabPanel,
  PreRequestTabPanel,
  RequestSettingsTabPanel,
} from './RequestSubPanels.js';
import type { HostUiKit } from './ui-types.js';

type RequestSubTab =
  | 'params'
  | 'body'
  | 'headers'
  | 'cookies'
  | 'auth'
  | 'prereq'
  | 'rules'
  | 'settings';

interface RequestEditorProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

function makeRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function RequestEditor({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: RequestEditorProps): React.ReactElement {
  const [subTab, setSubTab] = useState<RequestSubTab>('params');
  const [gqlExplorerOpen, setGqlExplorerOpen] = useState(false);
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ep = activeTab.endpoint;
  const specDrift = useMemo(
    () =>
      detectEndpointSpecDrift({
        params: ep.params,
        headers: ep.headers,
        cookies: ep.cookies,
        docMeta: ep.docMeta,
      }),
    [ep.params, ep.headers, ep.cookies, ep.docMeta],
  );

  const activeEnv = store.environments.find((e) => e.id === store.activeEnvId) ?? null;
  const activeCollection = activeTab.collectionId
    ? (store.collections.find((c) => c.id === activeTab.collectionId) ?? null)
    : null;

  const activeEnvBaseUrl = useMemo(() => {
    const explicitRow = activeEnv?.variables.find(
      (v) => v.enabled && v.key.trim() === 'baseUrl' && !v.secret && v.value.trim(),
    );
    return (explicitRow?.value ?? activeEnv?.baseUrl ?? '').trim();
  }, [activeEnv]);

  const serverChoices = useMemo(() => {
    const list: ServerChoice[] = [];
    if (activeEnvBaseUrl) {
      list.push({
        label: `${t('baseUrlEnvOption')} (${activeEnv?.name ?? 'Env'})`,
        prefix: '{{baseUrl}}',
        displayUrl: activeEnvBaseUrl,
      });
    }
    for (const srv of activeCollection?.servers ?? []) {
      const url = srv.url.trim().replace(/\/+$/u, '');
      if (!url || list.some((item) => item.displayUrl === url || item.prefix === url)) continue;
      list.push({
        label: srv.description || 'Server',
        prefix: url,
        displayUrl: url,
      });
    }
    return list;
  }, [activeEnvBaseUrl, activeEnv?.name, activeCollection?.servers, t]);

  const primaryBaseUrl = activeEnvBaseUrl || activeCollection?.servers?.[0]?.url?.trim() || '';
  const urlSplit = useMemo(
    () => splitEndpointBaseUrl(ep.url, primaryBaseUrl),
    [ep.url, primaryBaseUrl],
  );
  const chipDisplayUrl =
    urlSplit.basePrefix === '{{baseUrl}}' ? activeEnvBaseUrl || '{{baseUrl}}' : urlSplit.basePrefix;

  const templateTokens = useMemo(() => {
    const vars: Record<string, string> = {};
    const secretKeys = new Set<string>();
    if (activeEnv) {
      if (activeEnv.baseUrl) vars.baseUrl = activeEnv.baseUrl;
      for (const v of activeEnv.variables) {
        if (!v.enabled || !v.key.trim()) continue;
        if (v.secret) secretKeys.add(v.key.trim());
        else vars[v.key.trim()] = v.value;
      }
    }
    return extractTemplateTokens(ep.url, { variables: vars, secretKeys });
  }, [ep.url, activeEnv]);

  const effectivePathParams = useMemo(
    () => syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters),
    [ep.url, ep.pathParams, ep.docMeta?.parameters],
  );

  const updatePathParam = (
    key: string,
    patch: Partial<Pick<KeyValueRow, 'value' | 'type' | 'description'>>,
  ) => {
    actions.updateActiveEndpoint((cur) => {
      const synced = syncPathParams(cur.url, cur.pathParams, cur.docMeta?.parameters);
      return {
        ...cur,
        pathParams: synced.map((row) =>
          row.key === key ? { ...row, ...patch, enabled: true } : row,
        ),
      };
    });
  };

  const activeExtractionCount = ep.extractions.filter(
    (r) => r.enabled && r.targetVar.trim(),
  ).length;
  const activeAssertionCount = ep.assertions.filter((r) => r.enabled).length;
  const inheritedHeaders = useMemo(
    () => resolveInheritedRows(activeCollection, ep, 'headers'),
    [activeCollection, ep],
  );
  const inheritedParams = useMemo(
    () => resolveInheritedRows(activeCollection, ep, 'params'),
    [activeCollection, ep],
  );
  const inheritedCookies = useMemo(
    () => resolveInheritedRows(activeCollection, ep, 'cookies'),
    [activeCollection, ep],
  );
  const resolvedAuthInfo = useMemo(
    () => resolveEffectiveAuth(activeCollection, ep),
    [activeCollection, ep],
  );

  const toggleInheritedDisabled = (
    kind: 'headers' | 'params' | 'cookies',
    key: string,
    disable: boolean,
  ) => {
    const norm = kind === 'headers' ? key.trim().toLowerCase() : key.trim();
    actions.updateActiveEndpoint((cur) => {
      const field =
        kind === 'headers'
          ? 'disabledInheritedHeaders'
          : kind === 'params'
            ? 'disabledInheritedParams'
            : 'disabledInheritedCookies';
      const existing = cur[field] ?? [];
      const next = disable
        ? Array.from(new Set([...existing, norm]))
        : existing.filter((k) => (kind === 'headers' ? k.toLowerCase() : k) !== norm);
      return { ...cur, [field]: next };
    });
  };

  const overrideInheritedRow = (
    kind: 'headers' | 'params' | 'cookies',
    item: InheritedKeyValueRow,
  ) => {
    actions.updateActiveEndpoint((cur) => {
      const newRow: KeyValueRow = {
        id: makeRowId(kind),
        key: item.row.key,
        value: item.row.value,
        enabled: true,
        description: item.row.description,
      };
      if (kind === 'headers') return { ...cur, headers: [...cur.headers, newRow] };
      if (kind === 'params') return { ...cur, params: [...cur.params, newRow] };
      return { ...cur, cookies: [...(cur.cookies ?? []), newRow] };
    });
  };

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(ep.body.content);
      actions.updateActiveEndpoint((cur) => ({
        ...cur,
        body: { ...cur.body, content: JSON.stringify(parsed, null, 2) },
      }));
    } catch {
      /* Ignore invalid JSON during format */
    }
  };

  const handleGenerateExample = () => {
    const example = ep.requestSchema
      ? generateExampleFromSchema(
          ep.requestSchema,
          buildSchemaRootDoc(
            store.schemaMapByCollection?.[activeTab.collectionId ?? store.activeCollectionId ?? ''],
          ),
        )
      : { id: 1, name: 'example', active: true };
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      body: { ...cur.body, mode: 'json', content: JSON.stringify(example, null, 2) },
    }));
  };

  return (
    <section className="as-pane" aria-label="Request Editor">
      <RequestUrlBar
        activeTab={activeTab}
        actions={actions}
        sdk={sdk}
        ui={ui}
        t={t}
        primaryBaseUrl={primaryBaseUrl}
        activeEnvBaseUrl={activeEnvBaseUrl}
        serverChoices={serverChoices}
        urlSplit={urlSplit}
        chipDisplayUrl={chipDisplayUrl}
      />

      <RequestBanners
        activeTab={activeTab}
        specDrift={specDrift}
        templateTokens={templateTokens}
        actions={actions}
        ui={ui}
        t={t}
      />

      {/* Request Sub-Tabs */}
      <div className="as-subtabs">
        <div
          className="as-subtabs-left"
          role="tablist"
          onKeyDown={(e) => {
            const order: RequestSubTab[] = [
              'params',
              'body',
              'headers',
              'cookies',
              'auth',
              'prereq',
              'rules',
              'settings',
            ];
            const idx = order.indexOf(subTab);
            let next: RequestSubTab | null = null;
            if (e.key === 'ArrowRight') next = order[(idx + 1) % order.length] ?? null;
            else if (e.key === 'ArrowLeft')
              next = order[(idx - 1 + order.length) % order.length] ?? null;
            else if (e.key === 'Home') next = order[0] ?? null;
            else if (e.key === 'End') next = order[order.length - 1] ?? null;
            if (next) {
              e.preventDefault();
              setSubTab(next);
              subTabRefs.current[next]?.focus();
            }
          }}
        >
          {(
            [
              [
                'params',
                `${t('tabParams')} (${effectivePathParams.length + ep.params.filter((p) => p.enabled && p.key).length})`,
              ],
              ['body', t('tabBody')],
              [
                'headers',
                `${t('tabHeaders')} (${ep.headers.filter((h) => h.enabled && h.key).length})`,
              ],
              [
                'cookies',
                `${t('cookiesTab')}${(ep.cookies ?? []).filter((c) => c.enabled && c.key).length > 0 ? ` (${(ep.cookies ?? []).filter((c) => c.enabled && c.key).length})` : ''}`,
              ],
              ['auth', `${t('tabAuth')}${ep.auth.type !== 'none' ? ` · ${ep.auth.type}` : ''}`],
              [
                'prereq',
                `${t('preRequestTab')}${(ep.preProcessors ?? []).filter((s) => s.enabled).length > 0 ? ` (${(ep.preProcessors ?? []).filter((s) => s.enabled).length})` : ''}`,
              ],
              ['rules', `${t('tabRules')} (${activeExtractionCount + activeAssertionCount})`],
              ['settings', t('settingsTab')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              ref={(el) => {
                subTabRefs.current[id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              tabIndex={subTab === id ? 0 : -1}
              className="as-subtab-btn"
              data-active={subTab === id}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === 'body' && ep.body.mode !== 'graphql' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button type="button" className="as-icon-btn" onClick={handleFormatJson}>
              <Wand2 size={11} />
              <span>{t('format')}</span>
            </button>
            <button type="button" className="as-icon-btn" onClick={handleGenerateExample}>
              <Sparkles size={11} />
              <span>{t('generateExample')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Sub-Tab Content */}
      <div className="as-pane-scroll">
        {subTab === 'params' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {effectivePathParams.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="as-param-section-head">
                  <span>{t('docPathParams')}</span>
                  <span className="as-param-section-count">{effectivePathParams.length}</span>
                </div>
                <ParamGrid
                  ui={ui}
                  mode="path"
                  rows={effectivePathParams}
                  activeEnv={activeEnv}
                  t={t}
                  onUpdatePathParam={updatePathParam}
                  ariaLabel={t('docPathParams')}
                />
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {effectivePathParams.length > 0 && (
                <div className="as-param-section-head">
                  <span>{t('docQueryParams')}</span>
                  <span className="as-param-section-count">
                    {ep.params.filter((p) => p.enabled && p.key).length}
                  </span>
                </div>
              )}
              <InheritedRowsStrip
                ui={ui}
                kind="params"
                items={inheritedParams}
                t={t}
                onToggleDisabled={toggleInheritedDisabled}
                onOverride={overrideInheritedRow}
              />
              <ParamGrid
                ui={ui}
                mode="query"
                rows={ep.params}
                activeEnv={activeEnv}
                t={t}
                onChangeRows={(nextRows) =>
                  actions.updateActiveEndpoint((cur) => ({ ...cur, params: nextRows }))
                }
                ariaLabel={t('docQueryParams')}
              />
            </div>
          </div>
        )}

        {subTab === 'headers' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <InheritedRowsStrip
              ui={ui}
              kind="headers"
              items={inheritedHeaders}
              t={t}
              onToggleDisabled={toggleInheritedDisabled}
              onOverride={overrideInheritedRow}
            />
            <ParamGrid
              ui={ui}
              mode="header"
              rows={ep.headers}
              activeEnv={activeEnv}
              t={t}
              onChangeRows={(nextRows) =>
                actions.updateActiveEndpoint((cur) => ({ ...cur, headers: nextRows }))
              }
              ariaLabel={t('tabHeaders')}
            />
          </div>
        )}

        {subTab === 'cookies' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <InheritedRowsStrip
              ui={ui}
              kind="cookies"
              items={inheritedCookies}
              t={t}
              onToggleDisabled={toggleInheritedDisabled}
              onOverride={overrideInheritedRow}
            />
            <CookiesTabPanel
              ep={ep}
              activeEnv={activeEnv}
              cookieJar={store.cookies}
              actions={actions}
              ui={ui}
              t={t}
            />
          </div>
        )}

        {subTab === 'prereq' && (
          <PreRequestTabPanel
            ep={ep}
            collections={store.collections}
            actions={actions}
            ui={ui}
            t={t}
          />
        )}

        {subTab === 'settings' && (
          <RequestSettingsTabPanel ep={ep} actions={actions} ui={ui} t={t} />
        )}

        {subTab === 'auth' && (
          <AuthConfigPanel
            scopeKind="endpoint"
            scopeId={ep.id}
            auth={ep.auth}
            allowInherit={true}
            inheritedResolution={resolvedAuthInfo}
            onChange={(nextAuth) =>
              actions.updateActiveEndpoint((cur) => ({ ...cur, auth: nextAuth }))
            }
            actions={actions}
            sdk={sdk}
            ui={ui}
            t={t}
          />
        )}

        {subTab === 'body' && (
          <RequestBodyPanel
            store={store}
            activeTab={activeTab}
            ep={ep}
            actions={actions}
            sdk={sdk}
            ui={ui}
            t={t}
            gqlExplorerOpen={gqlExplorerOpen}
            setGqlExplorerOpen={setGqlExplorerOpen}
            makeRowId={makeRowId}
          />
        )}

        {subTab === 'rules' && (
          <RequestRulesPanel ep={ep} actions={actions} ui={ui} t={t} makeRowId={makeRowId} />
        )}
      </div>

      {/* Persistent 1-Line Summary Bar for Active Extractions & Assertions */}
      <div className="as-rules-bar">
        <span>
          {activeExtractionCount === 0 && activeAssertionCount === 0
            ? t('rulesSummaryEmpty')
            : `Extractions: ${activeExtractionCount} · Assertions: ${activeAssertionCount}${ep.extractions
                .filter((r) => r.enabled && r.targetVar)
                .slice(0, 2)
                .map((r) => ` | ${r.expression}→{{${r.targetVar}}}`)
                .join('')}`}
        </span>
        {ep.responseSchema && (
          <span style={{ fontSize: 10.5, color: 'var(--ui-primary)' }}>OpenAPI Schema Linked</span>
        )}
      </div>
    </section>
  );
}
