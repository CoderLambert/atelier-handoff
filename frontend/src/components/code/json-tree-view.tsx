/**
 * @file 提供宿主通用 CodeViewer 的可折叠 JSON 结构树视图组件。
 * @implementation 复用与代码高亮一致的语义 Token 色彩，支持按层折叠/展开、一键全展/全收与大数组安全截断，供宿主与所有 Tier 2 插件共享使用。
 * @updated 2026-12-18T20:42:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import { CODE_TOKEN_CLASS } from './code-highlighter';

const MAX_RENDERED_CHILDREN = 200;
const MAX_NESTING_DEPTH = 16;

export interface JsonTreeViewProps {
  readonly value: unknown;
  readonly defaultExpandedDepth?: number;
  readonly expandCommand?: { readonly seq: number; readonly expand: boolean };
}

interface JsonNodeProps {
  readonly label?: string;
  readonly value: unknown;
  readonly depth: number;
  readonly defaultExpandedDepth: number;
  readonly expandCommand?: { readonly seq: number; readonly expand: boolean };
  readonly isLast: boolean;
}

function formatScalar(value: unknown): {
  readonly kind: 'string' | 'number' | 'boolean' | 'null';
  readonly text: string;
} {
  if (value === null) return { kind: 'null', text: 'null' };
  if (typeof value === 'boolean') return { kind: 'boolean', text: String(value) };
  if (typeof value === 'number') return { kind: 'number', text: String(value) };
  return { kind: 'string', text: JSON.stringify(String(value)) };
}

function JsonNode({
  label,
  value,
  depth,
  defaultExpandedDepth,
  expandCommand,
  isLast,
}: JsonNodeProps) {
  const { t } = useUiTranslation('plugins');
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === 'object' && !isArray;
  const isExpandable = (isArray || isObject) && depth < MAX_NESTING_DEPTH;

  const [expanded, setExpanded] = useState(depth < defaultExpandedDepth);
  const lastExpandSeqRef = useRef<number | undefined>(expandCommand?.seq);

  const expandSeq = expandCommand?.seq;
  const shouldExpand = expandCommand?.expand;

  useEffect(() => {
    if (
      expandSeq === undefined ||
      shouldExpand === undefined ||
      expandSeq === lastExpandSeqRef.current
    ) {
      return;
    }
    lastExpandSeqRef.current = expandSeq;
    setExpanded(shouldExpand);
  }, [expandSeq, shouldExpand]);

  const comma = isLast ? null : <span className={CODE_TOKEN_CLASS.punctuation}>,</span>;

  if (!isExpandable) {
    const scalar =
      isArray || isObject
        ? { kind: 'null' as const, text: isArray ? '[...]' : '{...}' }
        : formatScalar(value);
    return (
      <div className="flex items-start leading-5" style={{ paddingLeft: depth * 14 }}>
        <span className="inline-block w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-all">
          {label !== undefined ? (
            <>
              <span className={CODE_TOKEN_CLASS.key}>{JSON.stringify(label)}</span>
              <span className={CODE_TOKEN_CLASS.punctuation}>: </span>
            </>
          ) : null}
          <span className={CODE_TOKEN_CLASS[scalar.kind]}>{scalar.text}</span>
          {comma}
        </span>
      </div>
    );
  }

  const entries: readonly [string | undefined, unknown][] = isArray
    ? value.map((item) => [undefined, item])
    : Object.entries(value as Record<string, unknown>);
  const totalCount = entries.length;
  const openBracket = isArray ? '[' : '{';
  const closeBracket = isArray ? ']' : '}';

  if (totalCount === 0) {
    return (
      <div className="flex items-start leading-5" style={{ paddingLeft: depth * 14 }}>
        <span className="inline-block w-4 shrink-0" aria-hidden="true" />
        <span>
          {label !== undefined ? (
            <>
              <span className={CODE_TOKEN_CLASS.key}>{JSON.stringify(label)}</span>
              <span className={CODE_TOKEN_CLASS.punctuation}>: </span>
            </>
          ) : null}
          <span className={CODE_TOKEN_CLASS.punctuation}>
            {openBracket}
            {closeBracket}
          </span>
          {comma}
        </span>
      </div>
    );
  }

  const visibleEntries = entries.slice(0, MAX_RENDERED_CHILDREN);
  const hiddenCount = totalCount - visibleEntries.length;

  return (
    <div>
      <div className="flex items-start leading-5" style={{ paddingLeft: depth * 14 }}>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? t('code.collapseNode') : t('code.expandNode')}
          className="mt-0.5 mr-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {expanded ? (
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
          )}
        </button>
        <span className="min-w-0">
          {label !== undefined ? (
            <>
              <span className={CODE_TOKEN_CLASS.key}>{JSON.stringify(label)}</span>
              <span className={CODE_TOKEN_CLASS.punctuation}>: </span>
            </>
          ) : null}
          <span className={CODE_TOKEN_CLASS.punctuation}>{openBracket}</span>
          {!expanded ? (
            <>
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="mx-1 rounded bg-muted/80 px-1 py-0 text-2xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {isArray
                  ? t('code.treeItems', { count: totalCount })
                  : t('code.treeKeys', { count: totalCount })}
              </button>
              <span className={CODE_TOKEN_CLASS.punctuation}>{closeBracket}</span>
              {comma}
            </>
          ) : null}
        </span>
      </div>

      {expanded ? (
        <>
          {visibleEntries.map(([childKey, childVal], index) => (
            <JsonNode
              key={childKey !== undefined ? `${depth}-${childKey}` : `${depth}-${index}`}
              label={childKey}
              value={childVal}
              depth={depth + 1}
              defaultExpandedDepth={defaultExpandedDepth}
              expandCommand={expandCommand}
              isLast={index === visibleEntries.length - 1 && hiddenCount === 0}
            />
          ))}
          {hiddenCount > 0 ? (
            <div
              className="text-muted-foreground italic leading-5"
              style={{ paddingLeft: (depth + 1) * 14 + 16 }}
            >
              {t('code.treeMore', { count: hiddenCount })}
            </div>
          ) : null}
          <div className="leading-5" style={{ paddingLeft: depth * 14 + 16 }}>
            <span className={CODE_TOKEN_CLASS.punctuation}>{closeBracket}</span>
            {comma}
          </div>
        </>
      ) : null}
    </div>
  );
}

export function JsonTreeView({
  value,
  defaultExpandedDepth = 3,
  expandCommand,
}: JsonTreeViewProps) {
  return (
    <div className="p-3 font-mono text-xs select-text" data-code-viewer-tree="true">
      <JsonNode
        value={value}
        depth={0}
        defaultExpandedDepth={defaultExpandedDepth}
        expandCommand={expandCommand}
        isLast={true}
      />
    </div>
  );
}
