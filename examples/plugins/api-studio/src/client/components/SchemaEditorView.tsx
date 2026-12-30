/**
 * @file 渲染独立数据模型（Data Model / OpenAPI components.schemas）可视化编辑器标签页（P5-03 / P5-04）。
 * @implementation 支持可视化字段树编辑（含 $ref 引用与跳转/解除关联）、JSON Schema 源码双模、实时 Mock 预览、JSONC 注释提取+智能合并生成、TypeScript/Zod/JSON Schema 代码生成，以及 Where-Used 引用追踪与一键跳转。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Box, Braces, Code2, Copy, Eye, PenTool, RefreshCw, Save, Sparkles } from 'lucide-react';
import { buildSchemaRootDoc } from '../../shared/data-models.js';
import { generateExampleFromSchema } from '../../shared/schema-engine.js';
import type { SchemaUsageRef } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, SchemaTabState } from '../store.js';
import { SchemaFieldEditor } from './DesignView.js';
import { SchemaCodegenModal } from './schema-editor/SchemaCodegenModal.js';
import { SchemaGenerateModal } from './schema-editor/SchemaGenerateModal.js';
import { SchemaUsagePopover } from './schema-editor/SchemaUsagePopover.js';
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
  const [codegenOpen, setCodegenOpen] = useState(false);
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
          <SchemaUsagePopover
            usages={usages}
            open={usagesOpen}
            wrapRef={usagesWrapRef}
            onToggle={() => {
              setUsagesOpen((o) => !o);
              void refreshUsages();
            }}
            onSelectUsage={handleUsageClick}
            t={t}
          />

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
              const nextMode = order[nextIdx];
              if (!nextMode) return;
              e.preventDefault();
              setMode(nextMode);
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
          <Button type="button" variant="outline" size="xs" onClick={() => setGenOpen(true)}>
            <Sparkles size={12} aria-hidden="true" />
            <span>{t('schemaGenerateBtn')}</span>
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => setCodegenOpen(true)}>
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

      {genOpen && (
        <SchemaGenerateModal
          currentSchema={model.schema}
          onApply={(nextSchema) =>
            actions.updateActiveSchema((cur) => ({ ...cur, schema: nextSchema }))
          }
          onClose={() => setGenOpen(false)}
          ui={ui}
          t={t}
        />
      )}

      {codegenOpen && (
        <SchemaCodegenModal
          modelName={model.name}
          schema={model.schema}
          schemaRootDoc={schemaRootDoc}
          onClose={() => setCodegenOpen(false)}
          sdk={sdk}
          ui={ui}
          t={t}
        />
      )}
    </div>
  );
}
