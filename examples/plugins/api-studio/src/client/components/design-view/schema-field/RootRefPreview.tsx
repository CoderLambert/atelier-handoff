/**
 * @file 渲染根节点为 $ref 模型引用时的横幅操作栏与只读字段树预览。
 * @implementation 支持一键跳转到目标模型、解引用为内联 Schema，并递归展示最多 3 层字段结构。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React from 'react';
import { ExternalLink, Unlink } from 'lucide-react';
import { dereferenceSchemaOnce } from '../../../../shared/data-models.js';
import { HostTooltip } from '../../../host-tooltip.js';
import type { StudioMessageKey } from '../../../i18n.js';
import { InlineMarkdown } from '../../MarkdownText.js';
import type { HostUiKit } from '../../ui-types.js';
import { schemaToFieldNodes, type SchemaFieldNode } from '../schema-tree.js';

interface RootRefPreviewProps {
  schema: Record<string, unknown> | undefined;
  rootRefName: string;
  schemaRootDoc?: Record<string, unknown>;
  onJumpToSchema?: (name: string) => void;
  onUnlink: (unlinked: Record<string, unknown>) => void;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function RootRefPreview({
  schema,
  rootRefName,
  schemaRootDoc,
  onJumpToSchema,
  onUnlink,
  ui,
  t,
}: RootRefPreviewProps): React.ReactElement {
  const { Button } = ui;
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
                onClick={() => {
                  if (node.refName) onJumpToSchema?.(node.refName);
                }}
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
          <span className="as-doc-param-req" data-required={node.required ? 'true' : 'false'}>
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
            <span className="as-doc-chip-muted as-tabular">{previewNodes.length} fields</span>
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
              onUnlink(unlinked);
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
}
