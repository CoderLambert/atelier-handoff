/**
 * @file 渲染单接口「设计」（Design View）可视化契约与 JSON Schema 编辑器（P3-01）。
 * @implementation 支持编辑接口基础信息（Method/URL/名称/说明/标签/Deprecated）、请求参数定义、以及可视化嵌套字段树与原始 JSON Schema 双模式编辑；变更实时同步至 docMeta、requestSchema 与 responseSchema，驱动文档预览与响应校验器。
 * @updated 2026-12-19T07:55:00-08:00
 */
import { MarkdownText, InlineMarkdown } from './MarkdownText.js';
import { StudioSelect } from './StudioSelect.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Braces,
  Check,
  Eye,
  ExternalLink,
  Unlink,
  PenTool,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildSchemaRootDoc,
  dereferenceSchemaOnce,
  extractRefSchemaName,
  makeSchemaRef,
} from '../../shared/data-models.js';
import { syncPathParams } from '../../shared/template.js';
import {
  HTTP_METHODS,
  type ApiEndpoint,
  type DataModelIndexItem,
  type EndpointParameterDoc,
  type EndpointParameterLocation,
  type EndpointResponseDoc,
  type HttpMethod,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import type { HostUiKit } from './ui-types.js';

interface DesignViewProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

type FieldType = 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array' | '$ref';

interface SchemaFieldNode {
  id: string;
  name: string;
  type: FieldType;
  required: boolean;
  nullable: boolean;
  format: string;
  refName?: string;
  description: string;
  enumText: string;
  minLength?: string;
  maxLength?: string;
  pattern?: string;
  minimum?: string;
  maximum?: string;
  multipleOf?: string;
  minItems?: string;
  maxItems?: string;
  children: SchemaFieldNode[];
}

const FIELD_TYPES: readonly FieldType[] = ['string', 'integer', 'number', 'boolean', 'object', 'array', '$ref'];
const STRING_FORMATS = ['', 'email', 'uuid', 'date-time', 'date', 'uri', 'ipv4'] as const;
const PARAM_LOCATIONS: readonly EndpointParameterLocation[] = ['path', 'query', 'header', 'cookie'];

function makeNodeId(): string {
  return `sf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeFieldType(raw: unknown): FieldType {
  const t = Array.isArray(raw) ? raw.find((x) => x !== 'null') : raw;
  if (
    t === 'string' ||
    t === 'integer' ||
    t === 'number' ||
    t === 'boolean' ||
    t === 'object' ||
    t === 'array'
  ) {
    return t;
  }
  return 'string';
}

function schemaToFieldNodes(
  schema: Record<string, unknown> | undefined,
  depth = 0,
): SchemaFieldNode[] {
  if (!schema || typeof schema !== 'object' || depth > 6) return [];
  const props = schema.properties;
  if (!props || typeof props !== 'object' || Array.isArray(props)) return [];
  const reqSet = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((x): x is string => typeof x === 'string')
      : [],
  );
  const nodes: SchemaFieldNode[] = [];
  for (const [name, rawProp] of Object.entries(props as Record<string, unknown>)) {
    const p = rawProp && typeof rawProp === 'object' && !Array.isArray(rawProp)
      ? (rawProp as Record<string, unknown>)
      : {};
    const refName = typeof p.$ref === 'string' ? extractRefSchemaName(p.$ref) ?? '' : '';
    const type: FieldType = refName
      ? '$ref'
      : normalizeFieldType(p.type ?? (p.properties ? 'object' : p.items ? 'array' : 'string'));
    const nullable =
      p.nullable === true || (Array.isArray(p.type) && p.type.includes('null'));
    const enumText = Array.isArray(p.enum) ? p.enum.map((v) => String(v)).join(', ') : '';
    let children: SchemaFieldNode[] = [];
    if (type === 'object') {
      children = schemaToFieldNodes(p, depth + 1);
    } else if (type === 'array' && p.items && typeof p.items === 'object' && !Array.isArray(p.items)) {
      const itemsObj = p.items as Record<string, unknown>;
      if (itemsObj.properties) {
        children = schemaToFieldNodes(itemsObj, depth + 1);
      }
    }
    nodes.push({
      id: makeNodeId(),
      name,
      type,
      required: reqSet.has(name),
      nullable,
      format: typeof p.format === 'string' ? p.format : '',
      ...(refName ? { refName } : {}),
      description: typeof p.description === 'string' ? p.description : '',
      enumText,
      minLength: typeof p.minLength === 'number' ? String(p.minLength) : '',
      maxLength: typeof p.maxLength === 'number' ? String(p.maxLength) : '',
      pattern: typeof p.pattern === 'string' ? p.pattern : '',
      minimum: typeof p.minimum === 'number' ? String(p.minimum) : '',
      maximum: typeof p.maximum === 'number' ? String(p.maximum) : '',
      multipleOf: typeof p.multipleOf === 'number' ? String(p.multipleOf) : '',
      minItems: typeof p.minItems === 'number' ? String(p.minItems) : '',
      maxItems: typeof p.maxItems === 'number' ? String(p.maxItems) : '',
      children,
    });
  }
  return nodes;
}

function parseOptionalNumber(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : undefined;
}

function fieldNodesToSchema(
  nodes: readonly SchemaFieldNode[],
  disallowAdditionalProperties: boolean,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  for (const node of nodes) {
    const cleanName = node.name.trim();
    if (!cleanName) continue;
    if (node.required) required.push(cleanName);

    if (node.type === '$ref' && node.refName?.trim()) {
      const refObj: Record<string, unknown> = { $ref: makeSchemaRef(node.refName.trim()) };
      if (node.nullable) refObj.nullable = true;
      if (node.description.trim()) refObj.description = node.description.trim();
      Object.defineProperty(properties, cleanName, {
        value: refObj,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      continue;
    }

    const fieldSchema: Record<string, unknown> = { type: node.type === '$ref' ? 'object' : node.type };
    if (node.nullable) fieldSchema.nullable = true;
    if (node.description.trim()) fieldSchema.description = node.description.trim();

    if (node.enumText.trim()) {
      const parsedEnum = node.enumText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((token) => {
          if (node.type === 'integer' || node.type === 'number') {
            const n = Number(token);
            return Number.isFinite(n) ? n : token;
          }
          if (node.type === 'boolean') {
            if (token === 'true') return true;
            if (token === 'false') return false;
          }
          return token;
        });
      if (parsedEnum.length > 0) fieldSchema.enum = parsedEnum;
    }

    if (node.type === 'string') {
      if (node.format) fieldSchema.format = node.format;
      const minLen = parseOptionalNumber(node.minLength);
      const maxLen = parseOptionalNumber(node.maxLength);
      if (minLen !== undefined && minLen >= 0) fieldSchema.minLength = Math.trunc(minLen);
      if (maxLen !== undefined && maxLen >= 0) fieldSchema.maxLength = Math.trunc(maxLen);
      if (node.pattern?.trim()) fieldSchema.pattern = node.pattern.trim();
    } else if (node.type === 'integer' || node.type === 'number') {
      const min = parseOptionalNumber(node.minimum);
      const max = parseOptionalNumber(node.maximum);
      const mult = parseOptionalNumber(node.multipleOf);
      if (min !== undefined) fieldSchema.minimum = min;
      if (max !== undefined) fieldSchema.maximum = max;
      if (mult !== undefined && mult > 0) fieldSchema.multipleOf = mult;
    } else if (node.type === 'array') {
      const minItems = parseOptionalNumber(node.minItems);
      const maxItems = parseOptionalNumber(node.maxItems);
      if (minItems !== undefined && minItems >= 0) fieldSchema.minItems = Math.trunc(minItems);
      if (maxItems !== undefined && maxItems >= 0) fieldSchema.maxItems = Math.trunc(maxItems);
      fieldSchema.items =
        node.children.length > 0
          ? fieldNodesToSchema(node.children, disallowAdditionalProperties)
          : { type: 'string' };
    } else if (node.type === 'object') {
      const childObj = fieldNodesToSchema(node.children, disallowAdditionalProperties);
      fieldSchema.properties = childObj.properties;
      if (Array.isArray(childObj.required) && childObj.required.length > 0) {
        fieldSchema.required = childObj.required;
      }
      if (disallowAdditionalProperties) {
        fieldSchema.additionalProperties = false;
      }
    }

    Object.defineProperty(properties, cleanName, {
      value: fieldSchema,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    ...(disallowAdditionalProperties ? { additionalProperties: false } : {}),
  };
}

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
              commitNodes(updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, name: e.target.value })))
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
          <label className="as-design-chk-cell" title={t('designFieldReq')}>
            <input
              type="checkbox"
              checked={node.required}
              onChange={(e) =>
                commitNodes(
                  updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, required: e.target.checked })),
                )
              }
            />
          </label>
          <label className="as-design-chk-cell" title={t('designFieldNull')}>
            <input
              type="checkbox"
              checked={node.nullable}
              onChange={(e) =>
                commitNodes(
                  updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, nullable: e.target.checked })),
                )
              }
            />
          </label>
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
                  <button
                    type="button"
                    className="as-icon-btn"
                    title={t('schemaJumpToModel')}
                    aria-label={t('schemaJumpToModel')}
                    onClick={() => onJumpToSchema(node.refName!)}
                  >
                    <ExternalLink size={11} aria-hidden="true" />
                  </button>
                )}
                {node.refName && schemaRootDoc && (
                  <button
                    type="button"
                    className="as-icon-btn"
                    title={t('schemaUnlinkRef')}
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
                        properties: Object.defineProperty(Object.create(null), node.name || 'field', {
                          value: unlinked,
                          enumerable: true,
                          writable: true,
                          configurable: true,
                        }),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, minLength: e.target.value })),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, maxLength: e.target.value })),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, pattern: e.target.value })),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, minimum: e.target.value })),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, maximum: e.target.value })),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, multipleOf: e.target.value })),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, minItems: e.target.value })),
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
                      updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, maxItems: e.target.value })),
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
                  updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, enumText: e.target.value })),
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
                updateNodeByPath(nodes, node.id, (cur) => ({ ...cur, description: e.target.value })),
              )
            }
          />
          <div className="as-design-row-actions">
            {(node.type === 'object' || node.type === 'array') && depth < 5 && (
              <button
                type="button"
                className="as-icon-btn"
                title={t('designAddChild')}
                aria-label={t('designAddChild')}
                onClick={() => commitNodes(addChildToNode(nodes, node.id))}
              >
                <Plus size={11} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="as-icon-btn"
              title={t('delete')}
              aria-label={t('delete')}
              onClick={() => commitNodes(deleteNodeById(nodes, node.id))}
            >
              <Trash2 size={11} aria-hidden="true" />
            </button>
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
        ) : <div />}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {mode === 'visual' && (
            <>
              <label className="as-cookie-flag-chk">
                <input
                  type="checkbox"
                  checked={disallowAdditional}
                  onChange={(e) => {
                    setDisallowAdditional(e.target.checked);
                    commitNodes(nodes, e.target.checked);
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

      {mode === 'visual' && rootRefName ? (() => {
        const resolvedRef = dereferenceSchemaOnce(schema ?? {}, schemaRootDoc);
        const previewNodes = schemaToFieldNodes(resolvedRef, 0);
        const renderPreviewRows = (items: SchemaFieldNode[], depth: number): React.ReactNode =>
          items.map((node) => (
            <React.Fragment key={node.id}>
              <div className="as-schema-ref-preview-row">
                <span
                  className="as-schema-ref-preview-name font-mono"
                  style={{ paddingLeft: depth * 14 }}
                  title={node.name}
                >
                  {depth > 0 && <span className="as-schema-ref-branch" aria-hidden="true">└</span>}
                  <span>{node.name}</span>
                </span>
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
              {node.children.length > 0 && depth < 2 && renderPreviewRows(node.children, depth + 1)}
            </React.Fragment>
          ));

        return (
          <div className="as-schema-ref-block">
            <div className="as-schema-ref-banner">
              <div className="as-schema-ref-banner-info">
                <span className="as-muted-note" style={{ fontSize: 12 }}>{t('schemaRootRefBanner')}:</span>
                <button
                  type="button"
                  className="as-ref-chip font-mono"
                  onClick={() => onJumpToSchema?.(rootRefName)}
                >
                  <span>{rootRefName}</span>
                  <ExternalLink size={11} aria-hidden="true" />
                </button>
                {previewNodes.length > 0 && (
                  <span className="as-doc-chip-muted as-tabular">{previewNodes.length} fields</span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {onJumpToSchema && (
                  <Button type="button" variant="outline" size="xs" onClick={() => onJumpToSchema(rootRefName)}>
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
      })() : mode === 'visual' ? (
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
          <textarea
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

export function DesignView({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: DesignViewProps): React.ReactElement {
  const { Button, Input, Switch } = ui;
  const ep = activeTab.endpoint;
  const activeColId = activeTab.collectionId ?? store.activeCollectionId ?? '';
  const availableModels = useMemo(
    () => (activeColId ? store.schemasByCollection?.[activeColId] ?? [] : []),
    [activeColId, store.schemasByCollection],
  );
  const schemaRootDoc = useMemo(
    () => (activeColId ? buildSchemaRootDoc(store.schemaMapByCollection?.[activeColId]) : undefined),
    [activeColId, store.schemaMapByCollection],
  );
  const handleJumpToSchema = (name: string) => {
    if (activeColId) void actions.jumpToSchemaByName(activeColId, name);
  };
  const docMeta = ep.docMeta ?? {};
  const parameters = docMeta.parameters ?? [];
  const tags = docMeta.tags ?? [];

  const responses: EndpointResponseDoc[] = useMemo(() => {
    if (docMeta.responses && docMeta.responses.length > 0) return docMeta.responses;
    return [
      {
        statusCode: '200',
        description: 'OK',
        contentType: 'application/json',
        ...(ep.responseSchema ? { schema: ep.responseSchema } : {}),
      },
    ];
  }, [docMeta.responses, ep.responseSchema]);

  const [selectedStatus, setSelectedStatus] = useState<string>(responses[0]?.statusCode ?? '200');
  const [tagDraft, setTagDraft] = useState('');
  const [newStatusDraft, setNewStatusDraft] = useState('');
  const [addingStatus, setAddingStatus] = useState(false);
  const [descEditing, setDescEditing] = useState(!ep.description?.trim());

  useEffect(() => {
    setDescEditing(!ep.description?.trim());
  }, [ep.id]);

  useEffect(() => {
    if (!responses.some((r) => r.statusCode === selectedStatus)) {
      setSelectedStatus(responses[0]?.statusCode ?? '200');
    }
  }, [ep.id, responses, selectedStatus]);

  const activeResp = responses.find((r) => r.statusCode === selectedStatus) ?? responses[0]!;

  const updateDocMeta = (patch: Partial<NonNullable<ApiEndpoint['docMeta']>>) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      docMeta: { ...(cur.docMeta ?? {}), ...patch },
    }));
  };

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const clean = tagDraft.trim();
    if (!clean || tags.includes(clean)) {
      setTagDraft('');
      return;
    }
    updateDocMeta({ tags: [...tags, clean] });
    setTagDraft('');
  };

  const handleSyncParamsFromDebug = () => {
    const syncedPath = syncPathParams(ep.url, ep.pathParams, docMeta.parameters);
    const nextParams: EndpointParameterDoc[] = [
      ...syncedPath.map((r) => ({
        name: r.key,
        in: 'path' as const,
        required: true,
        type: r.type || 'string',
        example: r.value || undefined,
        description: r.description,
      })),
      ...ep.params
        .filter((r) => r.key.trim())
        .map((r) => ({
          name: r.key.trim(),
          in: 'query' as const,
          required: Boolean(r.required),
          type: r.type || 'string',
          example: r.value || undefined,
          description: r.description,
        })),
      ...ep.headers
        .filter((r) => r.key.trim())
        .map((r) => ({
          name: r.key.trim(),
          in: 'header' as const,
          required: Boolean(r.required),
          type: r.type || 'string',
          example: r.value || undefined,
          description: r.description,
        })),
      ...(ep.cookies ?? [])
        .filter((r) => r.key.trim())
        .map((r) => ({
          name: r.key.trim(),
          in: 'cookie' as const,
          required: Boolean(r.required),
          type: r.type || 'string',
          example: r.value || undefined,
          description: r.description,
        })),
    ];
    updateDocMeta({ parameters: nextParams });
  };

  const updateResponseEntry = (
    statusCode: string,
    updater: (r: EndpointResponseDoc) => EndpointResponseDoc,
  ) => {
    actions.updateActiveEndpoint((cur) => {
      const existingList =
        cur.docMeta?.responses && cur.docMeta.responses.length > 0
          ? cur.docMeta.responses
          : responses;
      const nextList = existingList.map((r) => (r.statusCode === statusCode ? updater(r) : r));
      const updatedTarget = nextList.find((r) => r.statusCode === statusCode);
      const is2xx = /^2\d\d$/u.test(statusCode);
      const has200 = nextList.some((r) => r.statusCode === '200');
      const shouldSyncPrimary = is2xx && (statusCode === '200' || !has200);
      return {
        ...cur,
        ...(shouldSyncPrimary && updatedTarget?.schema ? { responseSchema: updatedTarget.schema } : {}),
        docMeta: {
          ...(cur.docMeta ?? {}),
          responses: nextList,
        },
      };
    });
  };

  const handleAddStatusCode = () => {
    const code = newStatusDraft.trim();
    if (!/^[1-5]\d\d$/u.test(code)) return;
    if (responses.some((r) => r.statusCode === code)) {
      setSelectedStatus(code);
      setAddingStatus(false);
      setNewStatusDraft('');
      return;
    }
    const nextList: EndpointResponseDoc[] = [
      ...responses,
      {
        statusCode: code,
        description: code.startsWith('2') ? 'Success' : code.startsWith('4') ? 'Client Error' : 'Error',
        contentType: 'application/json',
        schema: { type: 'object', properties: {} },
      },
    ];
    updateDocMeta({ responses: nextList });
    setSelectedStatus(code);
    setAddingStatus(false);
    setNewStatusDraft('');
  };

  const handleDeleteStatusCode = (code: string) => {
    if (responses.length <= 1) return;
    const nextList = responses.filter((r) => r.statusCode !== code);
    const fallback = nextList[0];
    if (!fallback) return;
    actions.updateActiveEndpoint((cur) => {
      const curMeta = cur.docMeta ?? {};
      const nextPrimary2xx =
        nextList.find((r) => r.statusCode === '200') ??
        nextList.find((r) => /^2\d\d$/u.test(r.statusCode));
      return {
        ...cur,
        docMeta: { ...curMeta, responses: nextList },
        ...(nextPrimary2xx ? { responseSchema: nextPrimary2xx.schema } : {}),
      };
    });
    if (selectedStatus === code) {
      setSelectedStatus(fallback.statusCode);
    }
  };

  const handleSaveDesign = async () => {
    await actions.saveActiveEndpoint();
    sdk.ui.toast({ message: t('designSavedToast'), tone: 'success', durationMs: 2000 });
  };

  return (
    <div className="as-design-root">
      <div className="as-design-inner">
        {/* Top Action Bar */}
        <div className="as-design-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <PenTool size={14} aria-hidden="true" />
            <h2 className="as-design-title">{t('designBasicInfo')}</h2>
          </div>
          <Button type="button" variant="default" size="sm" onClick={() => void handleSaveDesign()}>
            <Save size={13} aria-hidden="true" />
            <span>{t('designSaveBtn')}</span>
          </Button>
        </div>

        {activeTab.activeCaseId && (
          <div className="as-case-banner" role="status">
            <span>
              <strong>{t('caseBannerLabel')}:</strong> {activeTab.activeCaseName}
            </span>
            <button
              type="button"
              className="as-link-btn"
              onClick={() => actions.exitActiveCase()}
            >
              {t('caseExitBtn')}
            </button>
          </div>
        )}

        {/* 1. Basic Info Section */}
        <section className="as-design-card" aria-label={t('designBasicInfo')}>
          <div className="as-design-url-row">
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
            <Input
              value={ep.url}
              onChange={(e) =>
                actions.updateActiveEndpoint((cur) => ({ ...cur, url: e.target.value }))
              }
              placeholder="{{baseUrl}}/v1/resource/{id}"
              className="flex-1 font-mono"
              spellCheck={false}
            />
          </div>

          <div className="as-design-meta-grid">
            <label className="as-design-field-label">
              <span>{t('designEndpointName')}</span>
              <Input
                value={ep.name}
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({ ...cur, name: e.target.value }))
                }
              />
            </label>

            <div className="as-design-field-label">
              <span>{t('designDeprecated')}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 32 }}>
                <Switch
                  checked={Boolean(docMeta.deprecated)}
                  onCheckedChange={(checked) => updateDocMeta({ deprecated: checked })}
                  aria-label={t('designDeprecated')}
                />
                <span className="as-muted-note" style={{ fontSize: 12 }}>
                  {docMeta.deprecated ? t('deprecatedBadge') : 'Active'}
                </span>
              </div>
            </div>
          </div>

          <div className="as-design-field-label">
            <div className="as-design-desc-head">
              <span>{t('designEndpointDesc')}</span>
              <div className="as-body-mode-group" role="tablist" aria-label={t('designEndpointDesc')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!descEditing}
                  className="as-body-mode-btn"
                  data-active={!descEditing ? 'true' : 'false'}
                  onClick={() => setDescEditing(false)}
                >
                  <Eye size={11} aria-hidden="true" style={{ marginRight: 4, verticalAlign: '-1px' }} />
                  Preview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={descEditing}
                  className="as-body-mode-btn"
                  data-active={descEditing ? 'true' : 'false'}
                  onClick={() => setDescEditing(true)}
                >
                  <PenTool size={11} aria-hidden="true" style={{ marginRight: 4, verticalAlign: '-1px' }} />
                  Markdown
                </button>
              </div>
            </div>
            {descEditing ? (
              <textarea
                className="as-design-desc-input"
                rows={5}
                value={ep.description ?? ''}
                placeholder="Supports Markdown: `code`, **bold**, lists, and > [!NOTE] callouts"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({ ...cur, description: e.target.value }))
                }
              />
            ) : ep.description?.trim() ? (
              <div
                className="as-design-desc-preview"
                onDoubleClick={() => setDescEditing(true)}
                title="Double-click to edit"
              >
                <MarkdownText text={ep.description} />
              </div>
            ) : (
              <button
                type="button"
                className="as-design-desc-empty"
                onClick={() => setDescEditing(true)}
              >
                + {t('designEndpointDesc')}
              </button>
            )}
          </div>

          <div className="as-design-field-label">
            <span>{t('designTags')}</span>
            <div className="as-design-tags-wrap">
              {tags.map((tag) => (
                <span key={tag} className="as-design-tag-pill">
                  <span>{tag}</span>
                  <button
                    type="button"
                    className="as-design-tag-rm"
                    aria-label={`${t('delete')} ${tag}`}
                    onClick={() => updateDocMeta({ tags: tags.filter((x) => x !== tag) })}
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                </span>
              ))}
              <input
                type="text"
                className="as-design-tag-input"
                value={tagDraft}
                placeholder={t('designTagsPlaceholder')}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={handleAddTag}
              />
            </div>
          </div>
        </section>

        {/* 2. Request Parameters Contract */}
        <section className="as-design-card" aria-label={t('designParamsTitle')}>
          <div className="as-design-sec-head">
            <h3 className="as-design-h3">{t('designParamsTitle')}</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Button type="button" variant="outline" size="xs" onClick={handleSyncParamsFromDebug}>
                <RefreshCw size={11} aria-hidden="true" />
                <span>{t('designSyncFromDebug')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  updateDocMeta({
                    parameters: [
                      ...parameters,
                      { name: '', in: 'query', required: false, type: 'string' },
                    ],
                  })
                }
              >
                <Plus size={11} aria-hidden="true" />
                <span>{t('designAddParam')}</span>
              </Button>
            </div>
          </div>

          {parameters.length > 0 && (
            <div className="as-design-param-table">
              <div className="as-design-param-head">
                <span>{t('designFieldName')}</span>
                <span>In</span>
                <span>{t('designFieldType')}</span>
                <span style={{ textAlign: 'center' }}>{t('designFieldReq')}</span>
                <span>{t('docExample')}</span>
                <span>{t('designFieldDesc')}</span>
                <span />
              </div>
              {parameters.map((param, idx) => (
                <div key={`${param.in}-${idx}`} className="as-design-param-row">
                  <input
                    type="text"
                    className="as-design-cell-input font-mono"
                    value={param.name}
                    placeholder={t('designFieldName')}
                    spellCheck={false}
                    onChange={(e) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, name: e.target.value } : p,
                        ),
                      })
                    }
                  />
                  <StudioSelect
                    size="xs"
                    ariaLabel="Parameter location"
                    value={param.in}
                    options={PARAM_LOCATIONS.map((loc) => ({ value: loc, label: loc }))}
                    onChange={(val) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx
                            ? { ...p, in: val as EndpointParameterLocation }
                            : p,
                        ),
                      })
                    }
                  />
                  <StudioSelect
                    size="xs"
                    className="font-mono"
                    ariaLabel="Parameter type"
                    value={param.type || 'string'}
                    options={FIELD_TYPES.map((ft) => ({ value: ft, label: ft }))}
                    onChange={(val) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, type: val } : p,
                        ),
                      })
                    }
                  />
                  <label className="as-design-chk-cell" title={t('designFieldReq')}>
                    <input
                      type="checkbox"
                      checked={param.required}
                      onChange={(e) =>
                        updateDocMeta({
                          parameters: parameters.map((p, i) =>
                            i === idx ? { ...p, required: e.target.checked } : p,
                          ),
                        })
                      }
                    />
                  </label>
                  <input
                    type="text"
                    className="as-design-cell-input font-mono"
                    value={param.example ?? ''}
                    placeholder="example"
                    spellCheck={false}
                    onChange={(e) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, example: e.target.value } : p,
                        ),
                      })
                    }
                  />
                  <input
                    type="text"
                    className="as-design-cell-input"
                    value={param.description ?? ''}
                    placeholder={t('designFieldDesc')}
                    onChange={(e) =>
                      updateDocMeta({
                        parameters: parameters.map((p, i) =>
                          i === idx ? { ...p, description: e.target.value } : p,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="as-icon-btn"
                    aria-label={t('delete')}
                    onClick={() =>
                      updateDocMeta({
                        parameters: parameters.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Request Body Schema */}
        {ep.method !== 'GET' && ep.method !== 'HEAD' && (
          <section className="as-design-card" aria-label={t('designRequestSchema')}>
            <div className="as-design-sec-head">
              <h3 className="as-design-h3">{t('designRequestSchema')}</h3>
            </div>
            <SchemaFieldEditor
              schema={ep.requestSchema}
              onChangeSchema={(next) =>
                actions.updateActiveEndpoint((cur) => ({ ...cur, requestSchema: next }))
              }
              ui={ui}
              t={t}
              availableModels={availableModels}
              schemaRootDoc={schemaRootDoc}
              onJumpToSchema={handleJumpToSchema}
            />
          </section>
        )}

        {/* 4. Multi-Status Responses Contract */}
        <section className="as-design-card" aria-label={t('designResponsesTitle')}>
          <div className="as-design-sec-head">
            <h3 className="as-design-h3">{t('designResponsesTitle')}</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {responses.map((resp) => (
                <span key={resp.statusCode} className="as-doc-resp-pill-wrap">
                  <button
                    type="button"
                    className="as-doc-resp-pill"
                    data-active={resp.statusCode === activeResp.statusCode}
                    aria-pressed={resp.statusCode === activeResp.statusCode}
                    onClick={() => setSelectedStatus(resp.statusCode)}
                  >
                    <span className="as-tabular">{resp.statusCode}</span>
                  </button>
                  {responses.length > 1 && (
                    <button
                      type="button"
                      className="as-doc-resp-del"
                      aria-label={`${t('delete')} ${resp.statusCode}`}
                      title={`${t('delete')} ${resp.statusCode}`}
                      onClick={() => handleDeleteStatusCode(resp.statusCode)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  )}
                </span>
              ))}
              {addingStatus ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="text"
                    className="as-design-mini-input font-mono"
                    style={{ width: 64 }}
                    aria-label={t('designAddStatus')}
                    value={newStatusDraft}
                    placeholder="201"
                    spellCheck={false}
                    autoFocus
                    onChange={(e) => setNewStatusDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddStatusCode();
                      else if (e.key === 'Escape') setAddingStatus(false);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-label={t('designAddStatus')}
                    onClick={handleAddStatusCode}
                  >
                    <Check size={11} aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="xs" onClick={() => setAddingStatus(true)}>
                  <Plus size={11} aria-hidden="true" />
                  <span>{t('designAddStatus')}</span>
                </Button>
              )}
            </div>
          </div>

          <div className="as-design-resp-meta">
            <Input
              aria-label={t('designStatusDescPlaceholder')}
              value={activeResp.description ?? ''}
              placeholder={t('designStatusDescPlaceholder')}
              onChange={(e) =>
                updateResponseEntry(activeResp.statusCode, (r) => ({
                  ...r,
                  description: e.target.value,
                }))
              }
            />
            <StudioSelect
              size="sm"
              className="as-cselect--block font-mono"
              ariaLabel="Content-Type"
              value={activeResp.contentType || 'application/json'}
              options={Array.from(
                new Set([
                  'application/json',
                  'text/plain',
                  'application/xml',
                  'text/html',
                  'text/event-stream',
                  'application/octet-stream',
                  ...(activeResp.contentType ? [activeResp.contentType] : []),
                ]),
              ).map((ct) => ({ value: ct, label: ct }))}
              onChange={(val) =>
                updateResponseEntry(activeResp.statusCode, (r) => ({
                  ...r,
                  contentType: val,
                }))
              }
            />
          </div>

          <SchemaFieldEditor
            schema={activeResp.schema}
            onChangeSchema={(next) =>
              updateResponseEntry(activeResp.statusCode, (r) => ({ ...r, schema: next }))
            }
            ui={ui}
            t={t}
            availableModels={availableModels}
            schemaRootDoc={schemaRootDoc}
            onJumpToSchema={handleJumpToSchema}
          />
        </section>
      </div>
    </div>
  );
}
