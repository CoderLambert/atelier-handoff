/**
 * @file 渲染 SchemaFieldEditor 单个字段行的校验约束与 $ref 引用控件单元格。
 * @implementation 支持 $ref 模型选择/跳转/解引用、string 格式与长度正则、number 范围/倍数、array 条数与 enum 枚举值编辑。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React from 'react';
import { ExternalLink, Unlink } from 'lucide-react';
import { dereferenceSchemaOnce, makeSchemaRef } from '../../../../shared/data-models.js';
import type { DataModelIndexItem } from '../../../../shared/types.js';
import { HostTooltip } from '../../../host-tooltip.js';
import type { StudioMessageKey } from '../../../i18n.js';
import { StudioSelect } from '../../StudioSelect.js';
import { STRING_FORMATS, schemaToFieldNodes, type SchemaFieldNode } from '../schema-tree.js';

interface SchemaFieldRulesCellProps {
  node: SchemaFieldNode;
  availableModels: readonly DataModelIndexItem[];
  schemaRootDoc?: Record<string, unknown>;
  onJumpToSchema?: (name: string) => void;
  onUpdateNode: (nodeId: string, updater: (cur: SchemaFieldNode) => SchemaFieldNode) => void;
  t: (key: StudioMessageKey) => string;
}

export function SchemaFieldRulesCell({
  node,
  availableModels,
  schemaRootDoc,
  onJumpToSchema,
  onUpdateNode,
  t,
}: SchemaFieldRulesCellProps): React.ReactElement {
  return (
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
            onChange={(val) => onUpdateNode(node.id, (cur) => ({ ...cur, refName: val }))}
          />
          {node.refName && onJumpToSchema && (
            <HostTooltip content={t('schemaJumpToModel')}>
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('schemaJumpToModel')}
                onClick={() => {
                  if (node.refName) onJumpToSchema(node.refName);
                }}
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
                  if (!node.refName) return;
                  const unlinked = dereferenceSchemaOnce(
                    {
                      $ref: makeSchemaRef(node.refName),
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
                  onUpdateNode(node.id, (cur) =>
                    converted
                      ? { ...converted, id: cur.id, name: cur.name, required: cur.required }
                      : { ...cur, type: 'object', refName: undefined, children: [] },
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
            onChange={(val) => onUpdateNode(node.id, (cur) => ({ ...cur, format: val }))}
          />
          <input
            type="text"
            className="as-design-mini-input font-mono"
            value={node.minLength ?? ''}
            placeholder="minLen"
            onChange={(e) =>
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                minLength: e.target.value,
              }))
            }
          />
          <input
            type="text"
            className="as-design-mini-input font-mono"
            value={node.maxLength ?? ''}
            placeholder="maxLen"
            onChange={(e) =>
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                maxLength: e.target.value,
              }))
            }
          />
          <input
            type="text"
            className="as-design-mini-input as-design-pattern-input font-mono"
            value={node.pattern ?? ''}
            placeholder="regex"
            spellCheck={false}
            onChange={(e) =>
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                pattern: e.target.value,
              }))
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
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                minimum: e.target.value,
              }))
            }
          />
          <input
            type="text"
            className="as-design-mini-input font-mono"
            value={node.maximum ?? ''}
            placeholder="max"
            onChange={(e) =>
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                maximum: e.target.value,
              }))
            }
          />
          <input
            type="text"
            className="as-design-mini-input font-mono"
            value={node.multipleOf ?? ''}
            placeholder="mult"
            onChange={(e) =>
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                multipleOf: e.target.value,
              }))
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
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                minItems: e.target.value,
              }))
            }
          />
          <input
            type="text"
            className="as-design-mini-input font-mono"
            value={node.maxItems ?? ''}
            placeholder="maxItems"
            onChange={(e) =>
              onUpdateNode(node.id, (cur) => ({
                ...cur,
                maxItems: e.target.value,
              }))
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
            onUpdateNode(node.id, (cur) => ({
              ...cur,
              enumText: e.target.value,
            }))
          }
        />
      )}
    </div>
  );
}
