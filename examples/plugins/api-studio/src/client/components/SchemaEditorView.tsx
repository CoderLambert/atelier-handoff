/**
 * @file 渲染独立数据模型（Data Model / OpenAPI components.schemas）可视化编辑器标签页（P5-03 / P5-04）。
 * @implementation 支持可视化字段树编辑（含 $ref 引用与跳转/解除关联）、JSON Schema 源码双模、实时 Mock 预览、JSONC 注释提取+智能合并生成、TypeScript/Zod/JSON Schema 代码生成，以及 Where-Used 引用追踪与一键跳转。
 * @updated 2026-12-19T21:26:00-08:00
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Box,
  Braces,
  Check,
  Code2,
  Copy,
  Eye,
  Link2,
  PenTool,
  RefreshCw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildSchemaRootDoc,
  generateTypeScriptFromSchema,
  generateZodFromSchema,
  inferSchemaFromJsonc,
  smartMergeSchemas,
} from '../../shared/data-models.js';
import { generateExampleFromSchema } from '../../shared/schema-engine.js';
import type { SchemaUsageRef } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, SchemaTabState } from '../store.js';
import { SchemaFieldEditor } from './DesignView.js';
import type { HostUiKit } from './ui-types.js';

interface SchemaEditorViewProps {
  store: ApiStudioStoreState;
  activeSchemaTab: SchemaTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

type SchemaEditorMode = 'visual' | 'source' | 'mock';
type CodegenLang = 'typescript' | 'zod' | 'json-schema';

export function SchemaEditorView({
  store,
  activeSchemaTab,
  actions,
  sdk,
  ui,
  t,
}: SchemaEditorViewProps): React.ReactElement {
  const { Button, CodeViewer } = ui;
  const { model, collectionId, dirty, saving } = activeSchemaTab;

  const [mode, setMode] = useState<SchemaEditorMode>('visual');
  const [usages, setUsages] = useState<SchemaUsageRef[]>([]);
  const [usagesOpen, setUsagesOpen] = useState(false);
  const [genOpen, setGenOpen] = useState(false);
  const [genText, setGenText] = useState('');
  const [genSmartMerge, setGenSmartMerge] = useState(true);
  const [genError, setGenError] = useState<string | null>(null);
  const [codegenOpen, setCodegenOpen] = useState(false);
  const [codegenLang, setCodegenLang] = useState<CodegenLang>('typescript');
  const [copiedCode, setCopiedCode] = useState(false);
  const [mockNonce, setMockNonce] = useState(0);
  const usagesWrapRef = useRef<HTMLDivElement | null>(null);

  const availableModels = useMemo(
    () => (store.schemasByCollection?.[collectionId] ?? []).filter((m) => m.id !== model.id),
    [collectionId, model.id, store.schemasByCollection],
  );

  const schemaRootDoc = useMemo(() => {
    const baseMap = Object.create(null) as Record<string, Record<string, unknown>>;
    const existing = store.schemaMapByCollection?.[collectionId];
    if (existing) {
      for (const [k, v] of Object.entries(existing)) {
        Object.defineProperty(baseMap, k, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    if (model.name.trim()) {
      Object.defineProperty(baseMap, model.name.trim(), {
        value: model.schema,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return buildSchemaRootDoc(baseMap);
  }, [collectionId, model.name, model.schema, store.schemaMapByCollection]);

  const refreshUsages = useCallback(async () => {
    if (!model.name.trim()) {
      setUsages([]);
      return;
    }
    const list = await actions.loadSchemaUsages(collectionId, model.name.trim());
    setUsages(list);
  }, [actions, collectionId, model.name]);

  useEffect(() => {
    void refreshUsages();
  }, [refreshUsages, model.updatedAt]);

  useEffect(() => {
    if (!usagesOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (usagesWrapRef.current && !usagesWrapRef.current.contains(ev.target as Node)) {
        setUsagesOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setUsagesOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [usagesOpen]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void actions.saveActiveSchema();
      }
    },
    [actions],
  );

  const mockJson = useMemo(() => {
    void mockNonce;
    try {
      const sample = generateExampleFromSchema(model.schema, schemaRootDoc);
      return JSON.stringify(sample, null, 2);
    } catch {
      return '{}';
    }
  }, [model.schema, schemaRootDoc, mockNonce]);

  const generatedCode = useMemo(() => {
    const cleanName = model.name.trim() || 'Model';
    if (codegenLang === 'typescript') {
      return generateTypeScriptFromSchema(cleanName, model.schema, schemaRootDoc);
    }
    if (codegenLang === 'zod') {
      return generateZodFromSchema(cleanName, model.schema, schemaRootDoc);
    }
    return JSON.stringify(model.schema, null, 2);
  }, [codegenLang, model.name, model.schema, schemaRootDoc]);

  const handleApplyGenerate = () => {
    const trimmed = genText.trim();
    if (!trimmed) {
      setGenError(t('schemaInvalidJson'));
      return;
    }
    try {
      let incoming: Record<string, unknown>;
      // Detect if user pasted a JSON Schema directly (has `$schema`, `properties`, or `type` string + schema keywords)
      let parsedDirect: unknown = null;
      try {
        parsedDirect = JSON.parse(trimmed);
      } catch {
        parsedDirect = null;
      }
      const isDirectSchema =
        parsedDirect &&
        typeof parsedDirect === 'object' &&
        !Array.isArray(parsedDirect) &&
        (typeof (parsedDirect as Record<string, unknown>).$schema === 'string' ||
          (typeof (parsedDirect as Record<string, unknown>).properties === 'object' &&
            (parsedDirect as Record<string, unknown>).type === 'object') ||
          Array.isArray((parsedDirect as Record<string, unknown>).allOf) ||
          Array.isArray((parsedDirect as Record<string, unknown>).oneOf) ||
          Array.isArray((parsedDirect as Record<string, unknown>).anyOf));

      if (isDirectSchema) {
        incoming = parsedDirect as Record<string, unknown>;
      } else {
        incoming = inferSchemaFromJsonc(trimmed);
      }

      const nextSchema = genSmartMerge ? smartMergeSchemas(model.schema, incoming) : incoming;
      actions.updateActiveSchema((cur) => ({ ...cur, schema: nextSchema }));
      setGenError(null);
      setGenOpen(false);
      setGenText('');
    } catch {
      setGenError(t('schemaInvalidJson'));
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      sdk.ui.toast({ message: 'Copy failed', tone: 'error' });
    }
  };

  const handleUsageClick = (usage: SchemaUsageRef) => {
    setUsagesOpen(false);
    if (usage.kind === 'schema') {
      void actions.openSchemaTab(collectionId, usage.id);
      return;
    }
    const col = store.collections.find((c) => c.id === collectionId);
    const ep = col?.endpoints.find((e) => e.id === usage.id);
    if (ep) {
      actions.openEndpointTab(collectionId, ep);
    }
  };

  return (
    <div role="group" className="as-schema-editor-root" onKeyDown={handleKeyDown}>
      {/* Top Identity & Actions Bar */}
      <div className="as-schema-editor-header">
        <div className="as-schema-editor-title-row">
          <span className="as-schema-icon-badge" aria-hidden="true">
            <Box size={14} />
          </span>
          <input
            type="text"
            className="as-schema-name-input font-mono"
            value={model.name}
            placeholder={t('schemaNamePlaceholder')}
            aria-label={t('schemaNamePlaceholder')}
            spellCheck={false}
            onChange={(e) =>
              actions.updateActiveSchema((cur) => ({ ...cur, name: e.target.value }))
            }
          />
          <input
            type="text"
            className="as-schema-folder-input"
            value={model.folderPath ?? ''}
            placeholder={t('schemaFolderPlaceholder')}
            aria-label={t('schemaFolderPlaceholder')}
            onChange={(e) =>
              actions.updateActiveSchema((cur) => ({
                ...cur,
                folderPath: e.target.value.trim() || undefined,
              }))
            }
          />
        </div>

        <div className="as-schema-editor-actions">
          {/* Where-Used Reference Counter */}
          <div className="as-schema-usage-anchor" ref={usagesWrapRef}>
            <button
              type="button"
              className="as-schema-usage-pill"
              aria-expanded={usagesOpen}
              onClick={() => {
                setUsagesOpen((o) => !o);
                void refreshUsages();
              }}
            >
              <Link2 size={12} aria-hidden="true" />
              <span>
                {t('schemaUsagesLabel')} ({usages.length})
              </span>
            </button>
            {usagesOpen && (
              <div
                className="as-schema-usage-popover"
                role="dialog"
                aria-label={t('schemaUsagesLabel')}
              >
                {usages.length === 0 ? (
                  <div className="as-muted-note" style={{ padding: '8px 10px', fontSize: 12 }}>
                    {t('schemaNoUsages')}
                  </div>
                ) : (
                  usages.map((u) => (
                    <button
                      key={`${u.kind}-${u.id}`}
                      type="button"
                      className="as-schema-usage-item"
                      onClick={() => handleUsageClick(u)}
                    >
                      <span className="as-schema-usage-badge font-mono">
                        {u.kind === 'endpoint' ? (u.method ?? 'API') : 'MODEL'}
                      </span>
                      <span className="as-schema-usage-name">{u.name}</span>
                      {u.location && <span className="as-schema-usage-loc">{u.location}</span>}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void actions.duplicateSchema(collectionId, model.id)}
          >
            <Copy size={12} aria-hidden="true" />
            <span>{t('schemaDuplicateBtn')}</span>
          </Button>
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={saving}
            onClick={() => void actions.saveActiveSchema()}
          >
            <Save size={12} aria-hidden="true" />
            <span>{dirty ? `${t('save')} *` : t('save')}</span>
          </Button>
        </div>
      </div>

      {/* Description Line */}
      <div className="as-schema-desc-row">
        <input
          type="text"
          className="as-schema-desc-input"
          value={model.description ?? ''}
          placeholder={t('schemaDescPlaceholder')}
          aria-label={t('schemaDescPlaceholder')}
          onChange={(e) =>
            actions.updateActiveSchema((cur) => ({
              ...cur,
              description: e.target.value || undefined,
            }))
          }
        />
      </div>

      {/* Sub-Toolbar: Mode Switch + Generate + Codegen */}
      <div className="as-schema-subtoolbar">
        <div
          className="as-jtv-mode-group"
          role="tablist"
          aria-label={t('schemaModeVisual')}
          onKeyDown={(e) => {
            const order = ['visual', 'source', 'mock'] as const;
            const idx = order.indexOf(mode);
            let nextIdx = -1;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = order.length - 1;
            if (nextIdx >= 0) {
              e.preventDefault();
              setMode(order[nextIdx]!);
              e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIdx]?.focus();
            }
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'visual'}
            tabIndex={mode === 'visual' ? 0 : -1}
            className="as-jtv-btn"
            data-active={mode === 'visual'}
            onClick={() => setMode('visual')}
          >
            <PenTool size={11} aria-hidden="true" style={{ marginRight: 4 }} />
            {t('schemaModeVisual')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'source'}
            className="as-jtv-btn"
            data-active={mode === 'source'}
            onClick={() => setMode('source')}
          >
            <Braces size={11} aria-hidden="true" style={{ marginRight: 4 }} />
            {t('schemaModeSource')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'mock'}
            className="as-jtv-btn"
            data-active={mode === 'mock'}
            onClick={() => setMode('mock')}
          >
            <Eye size={11} aria-hidden="true" style={{ marginRight: 4 }} />
            {t('schemaModeMock')}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setGenError(null);
              setGenOpen(true);
            }}
          >
            <Sparkles size={12} aria-hidden="true" />
            <span>{t('schemaGenerateBtn')}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setCopiedCode(false);
              setCodegenOpen(true);
            }}
          >
            <Code2 size={12} aria-hidden="true" />
            <span>{t('schemaCodegenBtn')}</span>
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="as-schema-editor-body">
        {mode === 'mock' ? (
          <div className="as-schema-mock-pane">
            <div className="as-schema-mock-bar">
              <span className="as-muted-note" style={{ fontSize: 12 }}>
                {t('schemaModeMock')} — <code className="font-mono">{model.name}</code>
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setMockNonce((n) => n + 1)}
              >
                <RefreshCw size={11} aria-hidden="true" />
                <span>{t('schemaMockRefresh')}</span>
              </Button>
            </div>
            <div style={{ maxHeight: 'calc(100vh - 280px)', overflow: 'auto' }}>
              <CodeViewer code={mockJson} language="json" />
            </div>
          </div>
        ) : (
          <SchemaFieldEditor
            schema={model.schema}
            onChangeSchema={(nextSchema) =>
              actions.updateActiveSchema((cur) => ({ ...cur, schema: nextSchema }))
            }
            ui={ui}
            t={t}
            availableModels={availableModels}
            schemaRootDoc={schemaRootDoc}
            onJumpToSchema={(name) => void actions.jumpToSchemaByName(collectionId, name)}
            allowRootRef={true}
            hideModeSwitch={true}
            forcedMode={mode === 'source' ? 'json' : 'visual'}
          />
        )}
      </div>

      {/* Generate from JSON / JSON Schema Modal */}
      {genOpen && (
        <div
          className="as-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('schemaGenerateTitle')}
        >
          <div className="as-modal" style={{ width: 'min(640px, 92vw)' }}>
            <div className="as-modal-header">
              <h3 className="as-schema-modal-title">{t('schemaGenerateTitle')}</h3>
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('cancel')}
                onClick={() => setGenOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
            <div
              className="as-modal-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <p className="as-muted-note" style={{ margin: 0, fontSize: 12 }}>
                {t('schemaGenerateHint')}
              </p>
              <textarea
                className="as-textarea font-mono"
                rows={12}
                value={genText}
                spellCheck={false}
                placeholder={
                  '{\n  // 用户唯一 ID\n  "id": 1001,\n  "email": "dev@example.com",\n  "roles": ["admin"]\n}'
                }
                onChange={(e) => {
                  setGenText(e.target.value);
                  setGenError(null);
                }}
              />
              <label className="as-cookie-flag-chk">
                <input
                  type="checkbox"
                  checked={genSmartMerge}
                  onChange={(e) => setGenSmartMerge(e.target.checked)}
                />
                <span>{t('schemaSmartMergeLabel')}</span>
              </label>
              {genError && (
                <div className="as-diag-banner" role="alert">
                  {genError}
                </div>
              )}
            </div>
            <div className="as-schema-modal-footer">
              <Button type="button" variant="outline" size="sm" onClick={() => setGenOpen(false)}>
                {t('cancel')}
              </Button>
              <Button type="button" variant="default" size="sm" onClick={handleApplyGenerate}>
                <Sparkles size={12} aria-hidden="true" />
                <span>{t('schemaGenerateApply')}</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Codegen Modal */}
      {codegenOpen && (
        <div
          className="as-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('schemaCodegenTitle')}
        >
          <div className="as-modal" style={{ width: 'min(720px, 94vw)' }}>
            <div className="as-modal-header">
              <h3 className="as-schema-modal-title">
                {t('schemaCodegenTitle')} — <span className="font-mono">{model.name}</span>
              </h3>
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('cancel')}
                onClick={() => setCodegenOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
            <div
              className="as-modal-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div
                  className="as-jtv-mode-group"
                  role="tablist"
                  aria-label={t('schemaCodegenTitle')}
                  onKeyDown={(e) => {
                    const order = ['typescript', 'zod', 'json-schema'] as const;
                    const idx = order.indexOf(codegenLang);
                    let nextIdx = -1;
                    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
                    else if (e.key === 'ArrowLeft')
                      nextIdx = (idx - 1 + order.length) % order.length;
                    else if (e.key === 'Home') nextIdx = 0;
                    else if (e.key === 'End') nextIdx = order.length - 1;
                    if (nextIdx >= 0) {
                      e.preventDefault();
                      setCodegenLang(order[nextIdx]!);
                      setCopiedCode(false);
                      e.currentTarget
                        .querySelectorAll<HTMLButtonElement>('[role="tab"]')
                        [nextIdx]?.focus();
                    }
                  }}
                >
                  {(['typescript', 'zod', 'json-schema'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      role="tab"
                      aria-selected={codegenLang === lang}
                      tabIndex={codegenLang === lang ? 0 : -1}
                      className="as-jtv-btn"
                      data-active={codegenLang === lang}
                      onClick={() => {
                        setCodegenLang(lang);
                        setCopiedCode(false);
                      }}
                    >
                      {lang === 'typescript'
                        ? 'TypeScript'
                        : lang === 'zod'
                          ? 'Zod'
                          : 'JSON Schema'}
                    </button>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => void handleCopyCode()}
                >
                  {copiedCode ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  <span>{copiedCode ? 'Copied' : t('schemaCopyCode')}</span>
                </Button>
              </div>
              <div style={{ maxHeight: '420px', overflow: 'auto' }}>
                <CodeViewer
                  code={generatedCode}
                  language={codegenLang === 'json-schema' ? 'json' : 'typescript'}
                />
              </div>
            </div>
            <div className="as-schema-modal-footer">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCodegenOpen(false)}
              >
                {t('cancel')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
