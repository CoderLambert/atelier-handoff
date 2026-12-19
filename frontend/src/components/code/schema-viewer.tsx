/**
 * @file 提供宿主与插件共享的结构化 JSON Schema / OpenAPI 字段文档视图（SchemaViewer）原语组件。
 * @implementation 位于 frontend/src/components/code/，对齐 Apifox API Hub 文档排版：蓝色字段名芯片、类型与 <format>、右对齐橙色必需标签、枚举/默认值/示例与约束提示、递归可折叠子树与全部展开/收起，并支持一键切换至宿主 CodeViewer 原始 JSON 视图。
 * @updated 2026-12-18T23:09:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Code2, ListTree } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import { cn } from '../ui/utils';
import { CodeViewer } from './code-viewer';
import { normalizeSchemaToTree, type SchemaFieldNode } from './schema-model';

export interface SchemaViewerProps {
  readonly schema: unknown;
  readonly title?: string;
  readonly contentType?: string;
  readonly defaultExpandDepth?: number;
  readonly maxHeightClassName?: string;
  readonly className?: string;
  readonly emptyText?: string;
}

interface ExpandCommand {
  readonly seq: number;
  readonly expand: boolean;
}

interface SchemaRowProps {
  readonly node: SchemaFieldNode;
  readonly depth: number;
  readonly defaultExpandDepth: number;
  readonly expandCommand?: ExpandCommand;
}

function SchemaFieldRow({
  node,
  depth,
  defaultExpandDepth,
  expandCommand,
}: SchemaRowProps) {
  const { t } = useUiTranslation('plugins');
  const expandable = node.children.length > 0;
  const [expanded, setExpanded] = useState(() =>
    expandCommand !== undefined ? expandCommand.expand : depth < defaultExpandDepth,
  );
  const lastExpandSeqRef = useRef<number | undefined>(expandCommand?.seq);

  useEffect(() => {
    if (expandCommand !== undefined && expandCommand.seq !== lastExpandSeqRef.current) {
      lastExpandSeqRef.current = expandCommand.seq;
      setExpanded(expandCommand.expand);
    }
  }, [expandCommand]);

  const displayName = node.isMapKey ? t('schema.additionalProps') : node.name;

  const hasSecondaryDetails =
    Boolean(node.description) ||
    Boolean(node.enumValues?.length) ||
    node.defaultValue !== undefined ||
    node.exampleValue !== undefined ||
    Boolean(node.constraints?.length);

  return (
    <div
      className={cn(
        depth > 0 && 'ml-3.5 border-l border-border/60 pl-3',
      )}
    >
      <div
        className={cn(
          'group rounded-md px-2 py-2 transition-colors hover:bg-accent/45',
          depth === 0 && 'border-b border-border/45 last:border-b-0',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            {expandable ? (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={expanded}
                aria-label={
                  expanded
                    ? t('schema.collapseNode', { name: displayName })
                    : t('schema.expandNode', { name: displayName })
                }
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <ChevronRight
                  size={13}
                  className={cn('transition-transform duration-150', expanded && 'rotate-90')}
                  aria-hidden="true"
                />
              </button>
            ) : (
              <span className="inline-block w-5 shrink-0" aria-hidden="true" />
            )}

            <span
              className={cn(
                'inline-flex max-w-full items-center rounded px-1.5 py-0.5 font-mono text-[11.5px] font-medium leading-4 break-all',
                node.isMapKey
                  ? 'bg-accent text-accent-foreground'
                  : node.isBranch
                    ? 'bg-muted text-foreground'
                    : 'bg-info-soft text-info',
                node.deprecated && 'line-through opacity-65',
              )}
              title={displayName}
            >
              {displayName}
            </span>

            <span className="font-mono text-[11.5px] text-muted-foreground">
              {node.typeLabel}
              {node.format ? ` <${node.format}>` : ''}
            </span>

            {node.nullable && (
              <span className="rounded border border-border/70 px-1 py-0 text-[10px] text-muted-foreground">
                {t('schema.nullable')}
              </span>
            )}
            {node.deprecated && (
              <span className="rounded bg-destructive/10 px-1.5 py-0 text-[10px] font-medium text-destructive">
                {t('schema.deprecated')}
              </span>
            )}
            {node.readOnly && (
              <span className="rounded border border-border/70 px-1 py-0 text-[10px] text-muted-foreground">
                {t('schema.readOnly')}
              </span>
            )}
            {node.writeOnly && (
              <span className="rounded border border-border/70 px-1 py-0 text-[10px] text-muted-foreground">
                {t('schema.writeOnly')}
              </span>
            )}
            {expandable && !expanded && (
              <span className="text-[11px] text-muted-foreground/75">
                {t('schema.fields', { count: node.children.length })}
              </span>
            )}
          </div>

          {node.required && (
            <span className="shrink-0 pt-0.5 text-[11px] font-medium text-warning">
              {t('schema.required')}
            </span>
          )}
        </div>

        {hasSecondaryDetails && (
          <div className="mt-1.5 flex flex-col gap-1 pl-7 text-[11.5px] leading-relaxed">
            {node.description && (
              <p className="m-0 text-muted-foreground">{node.description}</p>
            )}

            {(node.enumValues?.length ||
              node.defaultValue !== undefined ||
              node.exampleValue !== undefined ||
              node.constraints?.length) && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
                {node.enumValues && node.enumValues.length > 0 && (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <span className="text-muted-foreground/80">{t('schema.enum')}:</span>
                    {node.enumValues.map((val, idx) => (
                      <code
                        key={`${val}-${idx}`}
                        className="rounded bg-muted px-1 py-0 font-mono text-[10.5px] text-foreground"
                      >
                        {val}
                      </code>
                    ))}
                  </span>
                )}
                {node.defaultValue !== undefined && (
                  <span>
                    <span className="text-muted-foreground/80">{t('schema.default')}: </span>
                    <code className="rounded bg-muted px-1 py-0 font-mono text-[10.5px] text-foreground">
                      {node.defaultValue}
                    </code>
                  </span>
                )}
                {node.exampleValue !== undefined && (
                  <span>
                    <span className="text-muted-foreground/80">{t('schema.example')}: </span>
                    <code className="rounded bg-muted px-1 py-0 font-mono text-[10.5px] text-foreground">
                      {node.exampleValue}
                    </code>
                  </span>
                )}
                {node.constraints &&
                  node.constraints.map((rule, idx) => (
                    <code
                      key={`${rule}-${idx}`}
                      className="rounded border border-border/60 px-1 py-0 font-mono text-[10px] text-muted-foreground"
                    >
                      {rule}
                    </code>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>

      {expandable && expanded && (
        <div className="pb-1">
          {node.children.map((child) => (
            <SchemaFieldRow
              key={child.id}
              node={child}
              depth={depth + 1}
              defaultExpandDepth={defaultExpandDepth}
              expandCommand={expandCommand}
            />
          ))}
          {node.truncatedChildrenCount && node.truncatedChildrenCount > 0 ? (
            <div className="ml-3.5 border-l border-border/60 py-1 pl-8 text-[11px] italic text-muted-foreground">
              {t('schema.moreFields', { count: node.truncatedChildrenCount })}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function SchemaViewer({
  schema,
  title,
  contentType,
  defaultExpandDepth = 2,
  maxHeightClassName = 'max-h-[32rem]',
  className,
  emptyText,
}: SchemaViewerProps) {
  const { t } = useUiTranslation('plugins');
  const [viewMode, setViewMode] = useState<'doc' | 'raw'>('doc');
  const [expandCommand, setExpandCommand] = useState<ExpandCommand>();
  const [schemaResetSeq, setSchemaResetSeq] = useState(0);
  const prevSchemaRef = useRef<{ schema: unknown; depth: number }>({
    schema,
    depth: defaultExpandDepth,
  });

  useEffect(() => {
    if (
      prevSchemaRef.current.schema !== schema ||
      prevSchemaRef.current.depth !== defaultExpandDepth
    ) {
      prevSchemaRef.current = { schema, depth: defaultExpandDepth };
      setExpandCommand(undefined);
      setSchemaResetSeq((seq) => seq + 1);
    }
  }, [schema, defaultExpandDepth]);

  const doc = useMemo(() => normalizeSchemaToTree(schema), [schema]);

  if (!doc) {
    return (
      <div
        className={cn(
          'rounded-lg border border-border/80 bg-muted/20 px-3 py-4 text-xs text-muted-foreground',
          className,
        )}
      >
        {emptyText ?? t('schema.empty')}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-border/80 bg-background text-foreground',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-muted/40 px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {title && <span className="truncate font-medium text-foreground">{title}</span>}
          {contentType && (
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
              {contentType}
            </span>
          )}
          <span className="font-mono text-[11px] text-muted-foreground">
            {doc.rootTypeLabel}
            {doc.rootFormat ? ` <${doc.rootFormat}>` : ''}
          </span>
          {doc.totalTopLevelCount > 0 && (
            <span className="text-[11px] text-muted-foreground/80">
              · {t('schema.fields', { count: doc.totalTopLevelCount })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {viewMode === 'doc' && doc.hasExpandable && (
            <div className="inline-flex items-center rounded-md border border-border/70 bg-background/70 p-0.5">
              <button
                type="button"
                onClick={() =>
                  setExpandCommand((prev) => ({ seq: (prev?.seq ?? 0) + 1, expand: true }))
                }
                className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {t('code.expandAll')}
              </button>
              <button
                type="button"
                onClick={() =>
                  setExpandCommand((prev) => ({ seq: (prev?.seq ?? 0) + 1, expand: false }))
                }
                className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {t('code.collapseAll')}
              </button>
            </div>
          )}

          <div
            className="inline-flex items-center rounded-md border border-border/70 bg-background/70 p-0.5"
            role="group"
            aria-label={t('schema.viewMode')}
          >
            <button
              type="button"
              onClick={() => setViewMode('doc')}
              aria-pressed={viewMode === 'doc'}
              className={cn(
                'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors',
                viewMode === 'doc'
                  ? 'bg-accent font-medium text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ListTree size={11} aria-hidden="true" />
              <span>{t('schema.doc')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              aria-pressed={viewMode === 'raw'}
              className={cn(
                'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors',
                viewMode === 'raw'
                  ? 'bg-accent font-medium text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Code2 size={11} aria-hidden="true" />
              <span>{t('schema.raw')}</span>
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'raw' ? (
        <CodeViewer
          code={doc.rawJson}
          language="json"
          showLineNumbers
          maxHeightClassName={maxHeightClassName}
          className="rounded-none border-0"
        />
      ) : (
        <div className={cn('overflow-auto px-2 py-1.5', maxHeightClassName)}>
          {doc.rootDescription && (
            <p className="m-0 border-b border-border/45 px-2 pb-2 pt-1 text-xs text-muted-foreground">
              {doc.rootDescription}
            </p>
          )}
          {doc.nodes.length === 0 ? (
            <div className="px-2 py-2 font-mono text-xs text-muted-foreground">
              {doc.rootTypeLabel}
              {doc.rootFormat ? ` <${doc.rootFormat}>` : ''}
            </div>
          ) : (
            <div key={schemaResetSeq}>
              {doc.nodes.map((node) => (
                <SchemaFieldRow
                  key={node.id}
                  node={node}
                  depth={0}
                  defaultExpandDepth={defaultExpandDepth}
                  expandCommand={expandCommand}
                />
              ))}
              {doc.truncatedCount && doc.truncatedCount > 0 ? (
                <div className="py-1.5 pl-7 text-[11px] italic text-muted-foreground">
                  {t('schema.moreFields', { count: doc.truncatedCount })}
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
