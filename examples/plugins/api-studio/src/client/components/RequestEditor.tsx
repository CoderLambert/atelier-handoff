/**
 * @file 渲染右侧单接口调试编排区（对标 Apifox 一体化胶囊地址栏与无边框 4 列参数表格）。
 * @implementation 顶部采用统一 `.as-url-capsule` 胶囊地址栏（彩色 Method 下拉 + 只读灰底 BaseURL 芯片及切换浮层 + 可编辑 Path 输入框防双拼 + 拆分发送 ▾ / 保存按钮），内嵌 {{var}} 变量芯片预览、ParamGrid（Path/Query/Headers）、Auth、Body（含 GraphQL Schema 浏览器）与提取断言区。
 * @updated 2026-12-19T06:46:00-08:00
 */
import { StudioSelect } from './StudioSelect.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Activity,
  BookOpen,
  AlertTriangle,
  ChevronDown,
  Copy,
  Link2,
  Loader2,
  Lock,
  Plus,
  FlaskConical,
  Gauge,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  resolveEffectiveAuth,
  resolveInheritedRows,
  type InheritedKeyValueRow,
} from '../../shared/inheritance.js';
import { buildRedactedCurl } from '../../shared/redaction.js';
import {
  detectEndpointSpecDrift,
  revertEndpointToSpec,
  syncEndpointToSpec,
} from '../../shared/spec-drift.js';
import { buildSchemaRootDoc } from '../../shared/data-models.js';
import { generateExampleFromSchema } from '../../shared/schema-engine.js';
import {
  extractTemplateTokens,
  mergeEndpointBaseUrl,
  splitEndpointBaseUrl,
  syncPathParams,
} from '../../shared/template.js';
import {
  HTTP_METHODS,
  MAX_UPLOAD_FILE_BYTES,
  type AssertionRule,
  type FormDataFieldRow,
  type AssertionType,
  type BodyMode,
  type ExtractionRule,
  type HttpMethod,
  type KeyValueRow,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { RequestBodyPanel } from './request-editor/RequestBodyPanel.js';
import { RequestRulesPanel } from './request-editor/RequestRulesPanel.js';
import { AuthConfigPanel } from './AuthConfigPanel.js';
import { ParamGrid } from './ParamGrid.js';
import {
  CookiesTabPanel,
  PreRequestTabPanel,
  RequestSettingsTabPanel,
} from './RequestSubPanels.js';
import type { HostUiKit } from './ui-types.js';

type RequestSubTab =
  'params' | 'body' | 'headers' | 'cookies' | 'auth' | 'prereq' | 'rules' | 'settings';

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
  const { Button, Input } = ui;
  const [subTab, setSubTab] = useState<RequestSubTab>('params');
  const [gqlExplorerOpen, setGqlExplorerOpen] = useState(false);
  const [basePopoverOpen, setBasePopoverOpen] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [saveCasePromptOpen, setSaveCasePromptOpen] = useState(false);
  const [caseNameDraft, setCaseNameDraft] = useState('');
  const saveWrapRef = useRef<HTMLDivElement | null>(null);
  const saveCaretRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!saveMenuOpen && !saveCasePromptOpen) return;
    const onDown = (e: MouseEvent) => {
      if (saveWrapRef.current && !saveWrapRef.current.contains(e.target as Node)) {
        setSaveMenuOpen(false);
        setSaveCasePromptOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSaveMenuOpen(false);
        setSaveCasePromptOpen(false);
        saveCaretRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [saveMenuOpen, saveCasePromptOpen]);
  const baseWrapRef = useRef<HTMLDivElement | null>(null);
  const baseTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sendWrapRef = useRef<HTMLDivElement | null>(null);
  const sendCaretRef = useRef<HTMLButtonElement | null>(null);
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ep = activeTab.endpoint;
  const specDrift = useMemo(
    () => detectEndpointSpecDrift(ep),
    [ep.params, ep.headers, ep.cookies, ep.docMeta],
  );

  const activeEnv = store.environments.find((e) => e.id === store.activeEnvId) ?? null;
  const activeCollection = activeTab.collectionId
    ? (store.collections.find((c) => c.id === activeTab.collectionId) ?? null)
    : null;

  useEffect(() => {
    if (!basePopoverOpen && !sendMenuOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (basePopoverOpen && baseWrapRef.current && !baseWrapRef.current.contains(target)) {
        setBasePopoverOpen(false);
      }
      if (sendMenuOpen && sendWrapRef.current && !sendWrapRef.current.contains(target)) {
        setSendMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (basePopoverOpen) {
          setBasePopoverOpen(false);
          baseTriggerRef.current?.focus();
        }
        if (sendMenuOpen) {
          setSendMenuOpen(false);
          sendCaretRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [basePopoverOpen, sendMenuOpen]);

  const activeEnvBaseUrl = useMemo(() => {
    const explicitRow = activeEnv?.variables.find(
      (v) => v.enabled && v.key.trim() === 'baseUrl' && !v.secret && v.value.trim(),
    );
    return (explicitRow?.value ?? activeEnv?.baseUrl ?? '').trim();
  }, [activeEnv]);

  const serverChoices = useMemo(() => {
    const list: Array<{ label: string; prefix: string; displayUrl: string }> = [];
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

  const renderInheritedStrip = (
    kind: 'headers' | 'params' | 'cookies',
    items: readonly InheritedKeyValueRow[],
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="as-inherited-strip">
        <div className="as-inherited-head">
          <ShieldCheck size={12} aria-hidden="true" />
          <span>
            {t('inheritedRowsHeading')} ({items.length})
          </span>
        </div>
        <div className="as-inherited-list">
          {items.map((item) => (
            <div
              key={`${item.sourceId}-${item.row.key}`}
              className="as-inherited-row"
              data-disabled={item.disabledByEndpoint || item.overriddenByEndpoint}
            >
              <input
                type="checkbox"
                checked={!item.disabledByEndpoint}
                disabled={item.overriddenByEndpoint}
                aria-label={`Toggle inherited ${item.row.key}`}
                onChange={(e) => toggleInheritedDisabled(kind, item.row.key, !e.target.checked)}
              />
              <span className="as-inherited-badge">
                {item.sourceKind === 'collection'
                  ? t('inheritedFromCollection')
                  : t('inheritedFromFolder')}
                : {item.sourceName}
              </span>
              <code className="as-inherited-key">{item.row.key}</code>
              <code className="as-inherited-val">{item.row.value}</code>
              {item.overriddenByEndpoint ? (
                <span className="as-inherited-tag">{t('inheritedOverridden')}</span>
              ) : (
                <button
                  type="button"
                  className="as-icon-btn"
                  onClick={() => overrideInheritedRow(kind, item)}
                >
                  {t('inheritedOverrideBtn')}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const readFileAsBase64 = (
    file: File,
    onLoaded: (meta: {
      fileName: string;
      mimeType: string;
      base64Data: string;
      sizeBytes: number;
    }) => void,
  ) => {
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      sdk.ui.toast({ message: t('formDataSizeLimitError'), tone: 'error', durationMs: 3000 });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      const base64Data = commaIdx >= 0 ? res.slice(commaIdx + 1) : res;
      onLoaded({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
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

  const handleCopyCurlFromSendMenu = async () => {
    setSendMenuOpen(false);
    const curl = buildRedactedCurl(ep, ep.url);
    try {
      await navigator.clipboard.writeText(curl);
      sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: curl, tone: 'info', durationMs: 3600 });
    }
  };

  const handleSelectBasePrefix = (prefix: string) => {
    setBasePopoverOpen(false);
    actions.updateActiveEndpoint((cur) => {
      const currentSplit = splitEndpointBaseUrl(cur.url, primaryBaseUrl);
      const nextPath = currentSplit.bound
        ? currentSplit.pathPart
        : cur.url.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+/u, '');
      return {
        ...cur,
        url: mergeEndpointBaseUrl(prefix, nextPath || '/'),
      };
    });
  };

  const handleDetachBaseUrl = () => {
    setBasePopoverOpen(false);
    actions.updateActiveEndpoint((cur) => {
      const currentSplit = splitEndpointBaseUrl(cur.url, primaryBaseUrl);
      if (!currentSplit.bound) return cur;
      const expandedBase =
        currentSplit.basePrefix === '{{baseUrl}}' ? activeEnvBaseUrl : currentSplit.basePrefix;
      return {
        ...cur,
        url: expandedBase
          ? mergeEndpointBaseUrl(expandedBase, currentSplit.pathPart)
          : currentSplit.pathPart || '/',
      };
    });
  };

  return (
    <section className="as-pane" aria-label="Request Editor">
      {/* Unified Capsule Address Bar (Method + BaseURL Chip + Path Input) + Split Send / Save */}
      <div className="as-url-bar">
        <div className="as-url-capsule">
          <StudioSelect
            size="sm"
            ariaLabel="HTTP Method"
            triggerClassName="as-capsule-method"
            dataMethod={ep.method}
            value={ep.method}
            options={HTTP_METHODS.map((m) => ({ value: m, label: m, dataMethod: m }))}
            onChange={(val) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                method: val as HttpMethod,
              }))
            }
          />

          <span className="as-capsule-sep" aria-hidden="true" />

          {urlSplit.bound ? (
            <div className="as-baseurl-wrap" ref={baseWrapRef}>
              <button
                ref={baseTriggerRef}
                type="button"
                className="as-baseurl-chip"
                onClick={() => setBasePopoverOpen((v) => !v)}
                aria-expanded={basePopoverOpen}
                title={t('baseUrlChipTooltip')}
              >
                <span className="as-baseurl-chip-text font-mono">{chipDisplayUrl}</span>
                <ChevronDown size={11} aria-hidden="true" />
              </button>

              {basePopoverOpen && (
                <div
                  className="as-baseurl-popover"
                  role="dialog"
                  aria-label={t('baseUrlPopoverTitle')}
                >
                  <div className="as-baseurl-popover-title">{t('baseUrlPopoverTitle')}</div>
                  {serverChoices.length === 0 ? (
                    <div className="as-wand-empty">{t('baseUrlNoServers')}</div>
                  ) : (
                    serverChoices.map((srv) => (
                      <button
                        key={srv.prefix}
                        type="button"
                        className="as-baseurl-option"
                        data-active={
                          urlSplit.basePrefix === srv.prefix || chipDisplayUrl === srv.displayUrl
                        }
                        onClick={() => handleSelectBasePrefix(srv.prefix)}
                      >
                        <span className="as-baseurl-option-label">{srv.label}</span>
                        <code className="as-baseurl-option-url">{srv.displayUrl}</code>
                      </button>
                    ))
                  )}
                  <div className="as-dropdown-sep" role="separator" />
                  <button type="button" className="as-baseurl-action" onClick={handleDetachBaseUrl}>
                    <Unlink2 size={12} aria-hidden="true" />
                    <span>{t('baseUrlDetach')}</span>
                  </button>
                </div>
              )}
            </div>
          ) : serverChoices.length > 0 ? (
            <div className="as-baseurl-wrap" ref={baseWrapRef}>
              <button
                ref={baseTriggerRef}
                type="button"
                className="as-baseurl-bind-btn"
                onClick={() => setBasePopoverOpen((v) => !v)}
                aria-expanded={basePopoverOpen}
                title={t('baseUrlBindEnv')}
                aria-label={t('baseUrlBindEnv')}
              >
                <Link2 size={12} aria-hidden="true" />
              </button>

              {basePopoverOpen && (
                <div
                  className="as-baseurl-popover"
                  role="dialog"
                  aria-label={t('baseUrlPopoverTitle')}
                >
                  <div className="as-baseurl-popover-title">{t('baseUrlPopoverTitle')}</div>
                  {serverChoices.map((srv) => (
                    <button
                      key={srv.prefix}
                      type="button"
                      className="as-baseurl-option"
                      onClick={() => handleSelectBasePrefix(srv.prefix)}
                    >
                      <span className="as-baseurl-option-label">{srv.label}</span>
                      <code className="as-baseurl-option-url">{srv.displayUrl}</code>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          <input
            type="text"
            value={urlSplit.bound ? urlSplit.pathPart : ep.url}
            spellCheck={false}
            placeholder={
              urlSplit.bound
                ? t('urlPathPlaceholder')
                : 'https://api.example.com/v1/users or {{baseUrl}}/items'
            }
            aria-label="Request URL"
            className="as-capsule-input font-mono"
            onChange={(e) => {
              const rawVal = e.target.value;
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                url: urlSplit.bound ? mergeEndpointBaseUrl(urlSplit.basePrefix, rawVal) : rawVal,
              }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !activeTab.sending && ep.url.trim()) {
                e.preventDefault();
                void actions.sendActiveRequest();
              }
            }}
          />
        </div>

        {/* Split Send Button (Primary Send + Dropdown for SSE / Copy cURL) */}
        <div className="as-split-send" ref={sendWrapRef}>
          <Button
            type="button"
            variant="default"
            size="sm"
            className="as-split-send-main"
            disabled={activeTab.sending || !ep.url.trim()}
            onClick={() => void actions.sendActiveRequest()}
          >
            {activeTab.sending ? (
              <Loader2 size={13} className="as-spin" aria-hidden="true" />
            ) : (
              <Send size={13} aria-hidden="true" />
            )}
            <span>{activeTab.sending ? t('sending') : t('send')}</span>
          </Button>
          <button
            ref={sendCaretRef}
            type="button"
            className="as-split-send-caret"
            disabled={!ep.url.trim()}
            aria-expanded={sendMenuOpen}
            aria-haspopup="menu"
            aria-label={t('sendMenuAria')}
            title={t('sendMenuAria')}
            onClick={() => setSendMenuOpen((v) => !v)}
          >
            <ChevronDown size={12} aria-hidden="true" />
          </button>

          {sendMenuOpen && (
            <div className="as-dropdown-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setSendMenuOpen(false);
                  actions.openSseFromEndpoint(ep);
                }}
              >
                <Activity size={13} aria-hidden="true" />
                <span>{t('sseStreamCurrent')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setSendMenuOpen(false);
                  actions.setActiveModal('load-test');
                }}
              >
                <Gauge size={13} aria-hidden="true" />
                <span>{t('loadTestAction')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => void handleCopyCurlFromSendMenu()}
              >
                <Copy size={13} aria-hidden="true" />
                <span>{t('copyCurl')}</span>
              </button>
            </div>
          )}
        </div>

        <div className="as-split-save" ref={saveWrapRef}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="as-split-save-main"
            onClick={() => void actions.saveActiveEndpoint()}
          >
            <Save size={13} aria-hidden="true" />
            <span>{activeTab.activeCaseId ? t('saveUpdateCaseAction') : t('save')}</span>
          </Button>
          <button
            ref={saveCaretRef}
            type="button"
            className="as-split-save-caret"
            aria-expanded={saveMenuOpen || saveCasePromptOpen}
            aria-haspopup="menu"
            aria-label={t('saveMenuAria')}
            title={t('saveMenuAria')}
            onClick={() => {
              setSaveCasePromptOpen(false);
              setSaveMenuOpen((v) => !v);
            }}
          >
            <ChevronDown size={12} aria-hidden="true" />
          </button>

          {saveMenuOpen && (
            <div className="as-dropdown-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setSaveMenuOpen(false);
                  void actions.saveActiveEndpoint();
                }}
              >
                <Save size={13} aria-hidden="true" />
                <span>
                  {activeTab.activeCaseId ? t('saveUpdateCaseAction') : t('saveEndpointAction')}
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="as-dropdown-item"
                onClick={() => {
                  setSaveMenuOpen(false);
                  setCaseNameDraft(
                    activeTab.activeCaseName ? `${activeTab.activeCaseName} Copy` : '',
                  );
                  setSaveCasePromptOpen(true);
                }}
              >
                <FlaskConical size={13} aria-hidden="true" />
                <span>{t('saveAsCaseAction')}</span>
              </button>
            </div>
          )}

          {saveCasePromptOpen && (
            <form
              className="as-save-case-popover"
              role="dialog"
              aria-label={t('saveAsCaseTitle')}
              onSubmit={(e) => {
                e.preventDefault();
                if (!caseNameDraft.trim()) return;
                const name = caseNameDraft.trim();
                setSaveCasePromptOpen(false);
                setCaseNameDraft('');
                void actions.saveActiveAsCase(name);
              }}
            >
              <div className="as-baseurl-popover-title">{t('saveAsCaseTitle')}</div>
              <input
                type="text"
                className="as-design-cell-input"
                aria-label={t('saveAsCasePlaceholder')}
                autoFocus
                value={caseNameDraft}
                placeholder={t('saveAsCasePlaceholder')}
                onChange={(e) => setCaseNameDraft(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 6 }}>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setSaveCasePromptOpen(false);
                    saveCaretRef.current?.focus();
                  }}
                >
                  {t('cancel')}
                </Button>
                <Button type="submit" variant="default" size="xs" disabled={!caseNameDraft.trim()}>
                  {t('saveAsCaseConfirm')}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Spec Drift Banner */}
      {specDrift.hasDrift && (
        <div className="as-drift-banner" role="status">
          <div className="as-drift-head">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{t('specDriftTitle')}</span>
            <div className="as-drift-items">
              {specDrift.items.slice(0, 6).map((item) => (
                <span
                  key={`${item.location}-${item.kind}-${item.name}`}
                  className="as-drift-chip"
                  data-kind={item.kind}
                >
                  {item.kind === 'added_in_debug' ? '+' : '-'}
                  {item.location}:{item.name}
                </span>
              ))}
              {specDrift.items.length > 6 && (
                <span className="as-drift-chip">+{specDrift.items.length - 6}</span>
              )}
            </div>
          </div>
          <div className="as-drift-actions">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => actions.updateActiveEndpoint((cur) => revertEndpointToSpec(cur))}
            >
              {t('specDriftRevertBtn')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => actions.updateActiveEndpoint((cur) => syncEndpointToSpec(cur))}
            >
              {t('specDriftSyncBtn')}
            </Button>
          </div>
        </div>
      )}

      {/* Active Case Banner */}
      {activeTab.activeCaseId && (
        <div className="as-case-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <FlaskConical size={12} aria-hidden="true" />
            <span>
              {t('caseBannerLabel')}: <strong>{activeTab.activeCaseName}</strong>
            </span>
          </div>
          <button type="button" className="as-link-btn" onClick={() => actions.exitActiveCase()}>
            {t('caseExitBtn')}
          </button>
        </div>
      )}

      {/* Highlighted {{var}} Chips with Hover Resolved Preview */}
      {templateTokens.length > 0 && (
        <div className="as-var-chips" aria-label="Template Variables">
          {templateTokens.map((tok) => (
            <span
              key={tok.name}
              className="as-var-chip"
              data-resolved={tok.resolved}
              title={`${tok.raw} → ${tok.preview}`}
            >
              {tok.isSecret && <Lock size={9} aria-hidden="true" />}
              <span>{tok.raw}</span>
              <span style={{ opacity: 0.75 }}>→ {tok.preview.slice(0, 32)}</span>
            </span>
          ))}
        </div>
      )}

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
              {renderInheritedStrip('params', inheritedParams)}
              <ParamGrid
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
            {renderInheritedStrip('headers', inheritedHeaders)}
            <ParamGrid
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
            {renderInheritedStrip('cookies', inheritedCookies)}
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
          <span style={{ fontSize: 10.5, color: 'var(--ui-primary, #2563eb)' }}>
            OpenAPI Schema Linked
          </span>
        )}
      </div>
    </section>
  );
}
