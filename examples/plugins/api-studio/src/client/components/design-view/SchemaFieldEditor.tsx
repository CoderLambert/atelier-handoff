/**
 * @file 渲染 API Studio 可视化 JSON Schema 嵌套字段树与原始 JSON 双模式编辑器。
 * @implementation 支持字段增删改、$ref 模型引用/解引用、约束校验规则配置与双向 JSON 同步，供 DesignView 与 SchemaEditorView 复用。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Braces, Check, ExternalLink, Plus, Trash2, Unlink } from 'lucide-react';
import {
  makeSchemaRef,
  dereferenceSchemaOnce,
  extractRefSchemaName,
} from '../../../shared/data-models.js';
import type { DataModelIndexItem } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import { InlineMarkdown } from '../MarkdownText.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import {
  FIELD_TYPES,
  STRING_FORMATS,
  fieldNodesToSchema,
  makeNodeId,
  schemaToFieldNodes,
  type FieldType,
  type SchemaFieldNode,
} from './schema-tree.js';
import { HostTooltip } from '../../host-tooltip.js';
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
  const updateNodeByPath = (
    list: SchemaFieldNode[],
    targetId: string,
    updater: (n: SchemaFieldNode) => SchemaFieldNode,
  ): SchemaFieldNode[] =>
    list.map((node) => {
      if (node.id === targetId) return updater(node);
      if (node.children.length > 0) {
        return { ...node, children: updateNodeByPath(node.children, targetId, updater) };
      }
      return node;
    });
  const deleteNodeById = (list: SchemaFieldNode[], targetId: string): SchemaFieldNode[] =>
    list
      .filter((node) => node.id !== targetId)
      .map((node) =>
        node.children.length > 0
          ? { ...node, children: deleteNodeById(node.children, targetId) }
          : node,
      );
  const addChildToNode = (list: SchemaFieldNode[], parentId: string): SchemaFieldNode[] =>
    list.map((node) => {
      if (node.id === parentId) {
        const blank: SchemaFieldNode = {
          id: makeNodeId(),
          name: '',
          type: 'string',
          required: false,
          nullable: false,
          format: '',
          description: '',
          enumText: '',
          children: [],
        };
        return { ...node, children: [...node.children, blank] };
      }
      if (node.children.length > 0) {
        return { ...node, children: addChildToNode(node.children, parentId) };
      }
      return node;
    });

  const handleAddRootField = () => {
    const blank: SchemaFieldNode = {
      id: makeNodeId(),
      name: '',
      type: 'string',
      required: false,
      nullable: false,
      format: '',
      description: '',
      enumText: '',
      children: [],
    };
    commitNodes([...nodes, blank]);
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
            onChange={(e) =>
              commitNodes(
                updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, name: e.target.value })),
              )
            }
          />
          <StudioSelect
            size="xs"
            className="font-mono"
            ariaLabel={t('designFieldType')}
            value={node.type}
            options={FIELD_TYPES.map((ft) => ({ value: ft, label: ft }))}
            onChange={(val) =>
              commitNodes(
                updateNodeByPath(nodes, node.id, (cur) => ({
                  ...cur,
                  type: val as FieldType,
                })),
              )
            }
          />
          <HostTooltip content={t('designFieldReq')}>
            <label className="as-design-chk-cell">
              <ui.Checkbox
                checked={node.required}
                onCheckedChange={(checked) =>
                  commitNodes(
                    updateNodeByPath(nodes, node.id, (cur) => ({
                      ...cur,
                      required: checked,
                    })),
                  )
                }
              />
            </label>
          </HostTooltip>
          <HostTooltip content={t('designFieldNull')}>
            <label className="as-design-chk-cell">
              <ui.Checkbox
                checked={node.nullable}
                onCheckedChange={(checked) =>
                  commitNodes(
                    updateNodeByPath(nodes, node.id, (cur) => ({
                      ...cur,
                      nullable: checked,
                    })),
                  )
                }
              />
            </label>
          </HostTooltip>
          <div className="as-design-rules-cell">
            {node.type === '$ref' && (
              <>
                <StudioSelect
                  size="xs"
                  className="font-mono"
                  style={{ minWidth: 110 }}
                  ariaLabel={t('schemaRefPickPlaceholder')}
                  value={node.refName ?? ''}
                  options={[
                    { value: '', label: t('schemaRefPickPlaceholder') },
                    ...availableModels.map((m) => ({ value: m.name, label: m.name })),
                  ]}
                  onChange={(val) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, refName: val })),
                    )
                  }
                />
                {node.refName && onJumpToSchema && (
                  <HostTooltip content={t('schemaJumpToModel')}>
                    <button
                      type="button"
                      className="as-icon-btn"
                      aria-label={t('schemaJumpToModel')}
                      onClick={() => onJumpToSchema(node.refName!)}
                    >
                      <ExternalLink size={11} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                )}
                {node.refName && schemaRootDoc && (
                  <HostTooltip content={t('schemaUnlinkRef')}>
                    <button
                      type="button"
                      className="as-icon-btn"
                      aria-label={t('schemaUnlinkRef')}
                      onClick={() => {
                        const unlinked = dereferenceSchemaOnce(
                          {
                            $ref: makeSchemaRef(node.refName!),
                            ...(node.nullable ? { nullable: true } : {}),
                            ...(node.description ? { description: node.description } : {}),
                          },
                          schemaRootDoc,
                        );
                        const wrapper: Record<string, unknown> = {
                          type: 'object',
                          properties: Object.defineProperty(
                            Object.create(null),
                            node.name || 'field',
                            {
                              value: unlinked,
                              enumerable: true,
                              writable: true,
                              configurable: true,
                            },
                          ),
                          ...(node.required ? { required: [node.name || 'field'] } : {}),
                        };
                        const converted = schemaToFieldNodes(wrapper)[0];
                        commitNodes(
                          updateNodeByPath(nodes, node.id, (cur) =>
                            converted
                              ? { ...converted, id: cur.id, name: cur.name, required: cur.required }
                              : { ...cur, type: 'object', refName: undefined, children: [] },
                          ),
                        );
                      }}
                    >
                      <Unlink size={11} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                )}
              </>
            )}
            {node.type === 'string' && (
              <>
                <StudioSelect
                  size="xs"
                  ariaLabel={t('designFieldFormat')}
                  value={node.format}
                  options={STRING_FORMATS.map((fmt) => ({ value: fmt, label: fmt || 'format' }))}
                  onChange={(val) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, format: val })),
                    )
                  }
                />
                <input
                  type="text"
                  className="as-design-mini-input font-mono"
                  value={node.minLength ?? ''}
                  placeholder="minLen"
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        minLength: e.target.value,
                      })),
                    )
                  }
                />
                <input
                  type="text"
                  className="as-design-mini-input font-mono"
                  value={node.maxLength ?? ''}
                  placeholder="maxLen"
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        maxLength: e.target.value,
                      })),
                    )
                  }
                />
                <input
                  type="text"
                  className="as-design-mini-input as-design-pattern-input font-mono"
                  value={node.pattern ?? ''}
                  placeholder="regex"
                  spellCheck={false}
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        pattern: e.target.value,
                      })),
                    )
                  }
                />
              </>
            )}
            {(node.type === 'integer' || node.type === 'number') && (
              <>
                <input
                  type="text"
                  className="as-design-mini-input font-mono"
                  value={node.minimum ?? ''}
                  placeholder="min"
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        minimum: e.target.value,
                      })),
                    )
                  }
                />
                <input
                  type="text"
                  className="as-design-mini-input font-mono"
                  value={node.maximum ?? ''}
                  placeholder="max"
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        maximum: e.target.value,
                      })),
                    )
                  }
                />
                <input
                  type="text"
                  className="as-design-mini-input font-mono"
                  value={node.multipleOf ?? ''}
                  placeholder="mult"
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        multipleOf: e.target.value,
                      })),
                    )
                  }
                />
              </>
            )}
            {node.type === 'array' && (
              <>
                <input
                  type="text"
                  className="as-design-mini-input font-mono"
                  value={node.minItems ?? ''}
                  placeholder="minItems"
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        minItems: e.target.value,
                      })),
                    )
                  }
                />
                <input
                  type="text"
                  className="as-design-mini-input font-mono"
                  value={node.maxItems ?? ''}
                  placeholder="maxItems"
                  onChange={(e) =>
                    commitNodes(
                      updateNodeByPath(nodes, node.id, (cur) => ({
                        ...cur,
                        maxItems: e.target.value,
                      })),
                    )
                  }
                />
              </>
            )}
            {node.type !== '$ref' && (
              <input
                type="text"
                className="as-design-mini-input font-mono"
                value={node.enumText}
                placeholder="enum (a,b)"
                spellCheck={false}
                onChange={(e) =>
                  commitNodes(
                    updateNodeByPath(nodes, node.id, (cur) => ({
                      ...cur,
                      enumText: e.target.value,
                    })),
                  )
                }
              />
            )}
          </div>
          <input
            type="text"
            className="as-design-cell-input"
            value={node.description}
            placeholder={t('designFieldDesc')}
            aria-label={t('designFieldDesc')}
            onChange={(e) =>
              commitNodes(
                updateNodeByPath(nodes, node.id, (cur) => ({
                  ...cur,
                  description: e.target.value,
                })),
              )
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
        (() => {
          const resolvedRef = dereferenceSchemaOnce(schema ?? {}, schemaRootDoc);
          const previewNodes = schemaToFieldNodes(resolvedRef, 0);
          const renderPreviewRows = (items: SchemaFieldNode[], depth: number): React.ReactNode =>
            items.map((node) => (
              <React.Fragment key={node.id}>
                <div className="as-schema-ref-preview-row">
                  <HostTooltip content={node.name}>
                    <span
                      className="as-schema-ref-preview-name font-mono"
                      style={{ paddingLeft: depth * 14 }}
                    >
                      {depth > 0 && (
                        <span className="as-schema-ref-branch" aria-hidden="true">
                          └
                        </span>
                      )}
                      <span>{node.name}</span>
                    </span>
                  </HostTooltip>
                  <span className="as-schema-ref-preview-type font-mono">
                    {node.type === '$ref' && node.refName ? (
                      <button
                        type="button"
                        className="as-ref-chip font-mono"
                        onClick={() => onJumpToSchema?.(node.refName!)}
                      >
                        <span>{node.refName}</span>
                      </button>
                    ) : (
                      <>
                        {node.type}
                        {node.format ? `<${node.format}>` : ''}
                        {node.nullable ? ' | null' : ''}
                      </>
                    )}
                  </span>
                  <span
                    className="as-doc-param-req"
                    data-required={node.required ? 'true' : 'false'}
                  >
                    {node.required ? t('docRequired') : t('docOptional')}
                  </span>
                  <span className="as-schema-ref-preview-desc">
                    {node.description ? <InlineMarkdown text={node.description} /> : '—'}
                  </span>
                </div>
                {node.children.length > 0 &&
                  depth < 2 &&
                  renderPreviewRows(node.children, depth + 1)}
              </React.Fragment>
            ));

          return (
            <div className="as-schema-ref-block">
              <div className="as-schema-ref-banner">
                <div className="as-schema-ref-banner-info">
                  <span className="as-muted-note" style={{ fontSize: 12 }}>
                    {t('schemaRootRefBanner')}:
                  </span>
                  <button
                    type="button"
                    className="as-ref-chip font-mono"
                    onClick={() => onJumpToSchema?.(rootRefName)}
                  >
                    <span>{rootRefName}</span>
                    <ExternalLink size={11} aria-hidden="true" />
                  </button>
                  {previewNodes.length > 0 && (
                    <span className="as-doc-chip-muted as-tabular">
                      {previewNodes.length} fields
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {onJumpToSchema && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onJumpToSchema(rootRefName)}
                    >
                      <ExternalLink size={11} aria-hidden="true" />
                      <span>{t('schemaJumpToModel')}</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      const unlinked = dereferenceSchemaOnce(schema ?? {}, schemaRootDoc);
                      lastCommittedSigRef.current = null;
                      onChangeSchema(unlinked);
                    }}
                  >
                    <Unlink size={11} aria-hidden="true" />
                    <span>{t('schemaUnlinkRef')}</span>
                  </Button>
                </div>
              </div>
              {previewNodes.length > 0 ? (
                <div className="as-schema-ref-preview">
                  <div className="as-schema-ref-preview-head">
                    <span>{t('designFieldName')}</span>
                    <span>{t('designFieldType')}</span>
                    <span>{t('designFieldReq')}</span>
                    <span>{t('designFieldDesc')}</span>
                  </div>
                  {renderPreviewRows(previewNodes, 0)}
                </div>
              ) : resolvedRef && typeof resolvedRef.type === 'string' ? (
                <div className="as-schema-ref-primitive">
                  <span className="as-doc-param-type font-mono">{String(resolvedRef.type)}</span>
                  {typeof resolvedRef.description === 'string' && resolvedRef.description && (
                    <span className="as-schema-ref-preview-desc">
                      <InlineMarkdown text={resolvedRef.description} />
                    </span>
                  )}
                </div>
              ) : null}
            </div>
          );
        })()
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
