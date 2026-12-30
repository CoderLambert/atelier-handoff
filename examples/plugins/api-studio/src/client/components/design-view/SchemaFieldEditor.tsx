/**
 * @file 渲染 API Studio 可视化 JSON Schema 嵌套字段树与原始 JSON 双模式编辑器。
 * @implementation 支持字段增删改、$ref 模型引用/解引用、约束校验规则配置与双向 JSON 同步，供 DesignView 与 SchemaEditorView 复用。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Braces, Check, Plus, Trash2 } from 'lucide-react';
import { extractRefSchemaName, makeSchemaRef } from '../../../shared/data-models.js';
import type { DataModelIndexItem } from '../../../shared/types.js';
import { HostTooltip } from '../../host-tooltip.js';
import type { StudioMessageKey } from '../../i18n.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import {
  FIELD_TYPES,
  fieldNodesToSchema,
  schemaToFieldNodes,
  type FieldType,
  type SchemaFieldNode,
} from './schema-tree.js';
import { RootRefPreview } from './schema-field/RootRefPreview.js';
import { SchemaFieldRulesCell } from './schema-field/SchemaFieldRulesCell.js';
import {
  addChildToNode,
  createBlankFieldNode,
  deleteNodeById,
  updateNodeByPath,
} from './schema-field/tree-ops.js';

export interface SchemaFieldEditorProps {
  schema: Record<string, unknown> | undefined;
  onChangeSchema: (next: Record<string, unknown>) => void;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  availableModels?: readonly DataModelIndexItem[];
  schemaRootDoc?: Record<string, unknown>;
  onJumpToSchema?: (name: string) => void;
  allowRootRef?: boolean;
  hideModeSwitch?: boolean;
  forcedMode?: 'visual' | 'json';
}

export function SchemaFieldEditor({
  schema,
  onChangeSchema,
  ui,
  t,
  availableModels = [],
  schemaRootDoc,
  onJumpToSchema,
  allowRootRef = true,
  hideModeSwitch = false,
  forcedMode,
}: SchemaFieldEditorProps): React.ReactElement {
  const { Button } = ui;
  const [internalMode, setInternalMode] = useState<'visual' | 'json'>('visual');
  const mode = forcedMode ?? internalMode;
  const setMode = setInternalMode;
  const rootRefName = typeof schema?.$ref === 'string' ? extractRefSchemaName(schema.$ref) : null;
  const [nodes, setNodes] = useState<SchemaFieldNode[]>(() => schemaToFieldNodes(schema));
  const [disallowAdditional, setDisallowAdditional] = useState<boolean>(
    () => schema?.additionalProperties === false,
  );
  const [rawJson, setRawJson] = useState<string>(() =>
    JSON.stringify(schema ?? { type: 'object', properties: {} }, null, 2),
  );
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [rawApplied, setRawApplied] = useState(false);
  const schemaSignature = useMemo(() => JSON.stringify(schema ?? null), [schema]);
  const lastCommittedSigRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastCommittedSigRef.current === schemaSignature) {
      return;
    }
    lastCommittedSigRef.current = schemaSignature;
    setNodes(schemaToFieldNodes(schema));
    setDisallowAdditional(schema?.additionalProperties === false);
    setRawJson(JSON.stringify(schema ?? { type: 'object', properties: {} }, null, 2));
    setJsonError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schemaSignature]);

  const commitNodes = (nextNodes: SchemaFieldNode[], nextStrict = disallowAdditional) => {
    setNodes(nextNodes);
    const built = fieldNodesToSchema(nextNodes, nextStrict);
    const nextSig = JSON.stringify(built);
    lastCommittedSigRef.current = nextSig;
    setRawJson(JSON.stringify(built, null, 2));
    onChangeSchema(built);
  };

  const handleUpdateNode = (nodeId: string, updater: (cur: SchemaFieldNode) => SchemaFieldNode) => {
    commitNodes(updateNodeByPath(nodes, nodeId, updater));
  };

  const handleAddRootField = () => {
    commitNodes([...nodes, createBlankFieldNode()]);
  };

  const handleApplyRawJson = () => {
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setJsonError(t('designInvalidJson'));
        return;
      }
      setJsonError(null);
      setRawApplied(true);
      onChangeSchema(parsed as Record<string, unknown>);
    } catch {
      setJsonError(t('designInvalidJson'));
    }
  };

  const renderRows = (list: SchemaFieldNode[], depth: number): React.ReactNode =>
    list.map((node) => (
      <React.Fragment key={node.id}>
        <div className="as-design-schema-row" style={{ paddingLeft: 8 + depth * 18 }}>
          <input
            type="text"
            className="as-design-cell-input font-mono"
            value={node.name}
            placeholder={t('designFieldName')}
            aria-label={t('designFieldName')}
            spellCheck={false}
            onChange={(e) => handleUpdateNode(node.id, (cur) => ({ ...cur, name: e.target.value }))}
          />
          <StudioSelect
            size="xs"
            className="font-mono"
            ariaLabel={t('designFieldType')}
            value={node.type}
            options={FIELD_TYPES.map((ft) => ({ value: ft, label: ft }))}
            onChange={(val) =>
              handleUpdateNode(node.id, (cur) => ({
                ...cur,
                type: val as FieldType,
              }))
            }
          />
          <HostTooltip content={t('designFieldReq')}>
            <label className="as-design-chk-cell">
              <ui.Checkbox
                checked={node.required}
                onCheckedChange={(checked) =>
                  handleUpdateNode(node.id, (cur) => ({
                    ...cur,
                    required: checked,
                  }))
                }
              />
            </label>
          </HostTooltip>
          <HostTooltip content={t('designFieldNull')}>
            <label className="as-design-chk-cell">
              <ui.Checkbox
                checked={node.nullable}
                onCheckedChange={(checked) =>
                  handleUpdateNode(node.id, (cur) => ({
                    ...cur,
                    nullable: checked,
                  }))
                }
              />
            </label>
          </HostTooltip>
          <SchemaFieldRulesCell
            node={node}
            availableModels={availableModels}
            schemaRootDoc={schemaRootDoc}
            onJumpToSchema={onJumpToSchema}
            onUpdateNode={handleUpdateNode}
            t={t}
          />
          <input
            type="text"
            className="as-design-cell-input"
            value={node.description}
            placeholder={t('designFieldDesc')}
            aria-label={t('designFieldDesc')}
            onChange={(e) =>
              handleUpdateNode(node.id, (cur) => ({
                ...cur,
                description: e.target.value,
              }))
            }
          />
          <div className="as-design-row-actions">
            {(node.type === 'object' || node.type === 'array') && depth < 5 && (
              <HostTooltip content={t('designAddChild')}>
                <button
                  type="button"
                  className="as-icon-btn"
                  aria-label={t('designAddChild')}
                  onClick={() => commitNodes(addChildToNode(nodes, node.id))}
                >
                  <Plus size={11} aria-hidden="true" />
                </button>
              </HostTooltip>
            )}
            <HostTooltip content={t('delete')}>
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('delete')}
                onClick={() => commitNodes(deleteNodeById(nodes, node.id))}
              >
                <Trash2 size={11} aria-hidden="true" />
              </button>
            </HostTooltip>
          </div>
        </div>
        {node.children.length > 0 && renderRows(node.children, depth + 1)}
      </React.Fragment>
    ));

  return (
    <div className="as-design-schema-box">
      <div className="as-design-schema-toolbar">
        {!hideModeSwitch ? (
          <div className="as-jtv-mode-group" role="group">
            <button
              type="button"
              className="as-jtv-btn"
              data-active={mode === 'visual'}
              aria-pressed={mode === 'visual'}
              onClick={() => setMode('visual')}
            >
              {t('designVisualMode')}
            </button>
            <button
              type="button"
              className="as-jtv-btn"
              data-active={mode === 'json'}
              aria-pressed={mode === 'json'}
              onClick={() => setMode('json')}
            >
              <Braces size={11} aria-hidden="true" style={{ marginRight: 3 }} />
              {t('designRawJsonMode')}
            </button>
          </div>
        ) : (
          <div />
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {mode === 'visual' && (
            <>
              <label className="as-cookie-flag-chk">
                <ui.Checkbox
                  checked={disallowAdditional}
                  onCheckedChange={(checked) => {
                    setDisallowAdditional(checked);
                    commitNodes(nodes, checked);
                  }}
                />
                <span>{t('designStrictProps')}</span>
              </label>
              {allowRootRef && availableModels.length > 0 && (
                <StudioSelect
                  size="xs"
                  className="font-mono"
                  style={{ maxWidth: 185 }}
                  ariaLabel={t('schemaRefPickPlaceholder')}
                  value={rootRefName ?? ''}
                  options={[
                    { value: '', label: `$ref: ${t('schemaRefPickPlaceholder')}` },
                    ...availableModels.map((m) => ({ value: m.name, label: `$ref → ${m.name}` })),
                  ]}
                  onChange={(picked) => {
                    if (!picked) return;
                    const nextSchema: Record<string, unknown> = { $ref: makeSchemaRef(picked) };
                    lastCommittedSigRef.current = JSON.stringify(nextSchema);
                    setRawJson(JSON.stringify(nextSchema, null, 2));
                    onChangeSchema(nextSchema);
                  }}
                />
              )}
              {!rootRefName && (
                <Button type="button" variant="outline" size="xs" onClick={handleAddRootField}>
                  <Plus size={11} aria-hidden="true" />
                  <span>{t('designAddField')}</span>
                </Button>
              )}
            </>
          )}
          {mode === 'json' && (
            <Button type="button" variant="default" size="xs" onClick={handleApplyRawJson}>
              <Check size={11} aria-hidden="true" />
              <span>{t('designApplyJson')}</span>
            </Button>
          )}
        </div>
      </div>

      {mode === 'visual' && rootRefName ? (
        <RootRefPreview
          schema={schema}
          rootRefName={rootRefName}
          schemaRootDoc={schemaRootDoc}
          onJumpToSchema={onJumpToSchema}
          onUnlink={(unlinked) => {
            lastCommittedSigRef.current = null;
            onChangeSchema(unlinked);
          }}
          ui={ui}
          t={t}
        />
      ) : mode === 'visual' ? (
        <div className="as-design-schema-table">
          <div className="as-design-schema-head">
            <span>{t('designFieldName')}</span>
            <span>{t('designFieldType')}</span>
            <span style={{ textAlign: 'center' }}>{t('designFieldReq')}</span>
            <span style={{ textAlign: 'center' }}>{t('designFieldNull')}</span>
            <span>{t('designFieldRules')}</span>
            <span>{t('designFieldDesc')}</span>
            <span />
          </div>
          {nodes.length === 0 ? (
            <div className="as-muted-note" style={{ padding: '12px 10px', fontSize: 12 }}>
              {t('designAddField')}
            </div>
          ) : (
            renderRows(nodes, 0)
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <ui.Textarea
            className="as-design-raw-textarea font-mono"
            aria-label={t('designRawJsonMode')}
            rows={10}
            value={rawJson}
            spellCheck={false}
            onChange={(e) => {
              setRawJson(e.target.value);
              if (rawApplied) setRawApplied(false);
            }}
          />
          {jsonError && <div className="as-design-error">{jsonError}</div>}
          {rawApplied && !jsonError && (
            <div className="as-muted-note" role="status">
              {t('designApplyJson')} ✓
            </div>
          )}
        </div>
      )}
    </div>
  );
}
