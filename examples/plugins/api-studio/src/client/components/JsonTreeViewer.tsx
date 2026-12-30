/**
 * @file 代码级响应体查看器（P2-05）：支持行号、JSON 节点折叠/展开、内联搜索高亮与 Pretty/Raw 切换。
 * @implementation 零外部依赖解析任意 JSON 为带行号与折叠路径的扁平渲染行；对非 JSON（XML/HTML/纯文本）提供行号与内联搜索高亮；全部配色通过语义变量兼容浅色/深色主题。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search, X } from 'lucide-react';
import type { StudioMessageKey } from '../i18n.js';
import { HostTooltip } from '../host-tooltip.js';

interface JsonTreeViewerProps {
  body: string;
  contentType: string;
  t: (key: StudioMessageKey) => string;
  extraToolbar?: React.ReactNode;
}
interface RenderedLine {
  lineNo: number;
  indent: number;
  nodePath?: string;
  collapsible?: boolean;
  collapsed?: boolean;
  keyName?: string;
  valueKind?: 'string' | 'number' | 'boolean' | 'null' | 'punct' | 'raw';
  valueText: string;
  trailingComma?: boolean;
  summaryText?: string;
  searchableText: string;
}
function collectCollapsiblePaths(
  val: unknown,
  path = '$',
  out: Set<string> = new Set(),
  depth = 0,
): Set<string> {
  if (depth > 20 || val === null || typeof val !== 'object') return out;
  if (Array.isArray(val)) {
    if (val.length > 0) {
      out.add(path);
      val.forEach((item, idx) => collectCollapsiblePaths(item, `${path}[${idx}]`, out, depth + 1));
    }
  } else {
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length > 0) {
      out.add(path);
      for (const [k, v] of entries) {
        collectCollapsiblePaths(v, `${path}.${k}`, out, depth + 1);
      }
    }
  }
  return out;
}
const MAX_JSON_TREE_DEPTH = 20;
const MAX_JSON_TREE_LINES = 2500;
interface BuildJsonLinesResult {
  lines: RenderedLine[];
  truncated: boolean;
}
function buildJsonLines(value: unknown, collapsedPaths: ReadonlySet<string>): BuildJsonLinesResult {
  const lines: RenderedLine[] = [];
  let lineNo = 1;
  let truncated = false;

  function pushLine(line: Omit<RenderedLine, 'lineNo'>): boolean {
    if (lines.length >= MAX_JSON_TREE_LINES) {
      truncated = true;
      return false;
    }
    lines.push({ lineNo: lineNo++, ...line });
    return true;
  }

  function visit(
    val: unknown,
    path: string,
    indent: number,
    keyName: string | undefined,
    trailingComma: boolean,
  ): void {
    if (truncated) return;
    const keyPrefix = keyName !== undefined ? `"${keyName}": ` : '';
    const comma = trailingComma ? ',' : '';

    if (indent >= MAX_JSON_TREE_DEPTH && val !== null && typeof val === 'object') {
      let compact = '';
      try {
        compact = JSON.stringify(val) ?? '';
      } catch {
        compact = '[Object]';
      }
      if (compact.length > 200) compact = `${compact.slice(0, 200)}…`;
      pushLine({
        indent,
        keyName,
        valueKind: 'raw',
        valueText: compact,
        trailingComma,
        searchableText: `${keyPrefix}${compact}${comma}`,
      });
      return;
    }

    if (val === null) {
      pushLine({
        indent,
        keyName,
        valueKind: 'null',
        valueText: 'null',
        trailingComma,
        searchableText: `${keyPrefix}null${comma}`,
      });
      return;
    }

    if (typeof val === 'string') {
      const encoded = JSON.stringify(val);
      pushLine({
        indent,
        keyName,
        valueKind: 'string',
        valueText: encoded,
        trailingComma,
        searchableText: `${keyPrefix}${encoded}${comma}`,
      });
      return;
    }

    if (typeof val === 'number') {
      const str = String(val);
      pushLine({
        indent,
        keyName,
        valueKind: 'number',
        valueText: str,
        trailingComma,
        searchableText: `${keyPrefix}${str}${comma}`,
      });
      return;
    }

    if (typeof val === 'boolean') {
      const str = val ? 'true' : 'false';
      pushLine({
        indent,
        keyName,
        valueKind: 'boolean',
        valueText: str,
        trailingComma,
        searchableText: `${keyPrefix}${str}${comma}`,
      });
      return;
    }

    if (Array.isArray(val)) {
      if (val.length === 0) {
        pushLine({
          indent,
          keyName,
          valueKind: 'punct',
          valueText: '[]',
          trailingComma,
          searchableText: `${keyPrefix}[]${comma}`,
        });
        return;
      }
      const isCollapsed = collapsedPaths.has(path);
      if (isCollapsed) {
        const summary = `[ ${val.length} items ]`;
        pushLine({
          indent,
          nodePath: path,
          collapsible: true,
          collapsed: true,
          keyName,
          valueKind: 'punct',
          valueText: summary,
          trailingComma,
          summaryText: summary,
          searchableText: `${keyPrefix}${summary}${comma}`,
        });
        return;
      }
      pushLine({
        indent,
        nodePath: path,
        collapsible: true,
        collapsed: false,
        keyName,
        valueKind: 'punct',
        valueText: '[',
        trailingComma: false,
        searchableText: `${keyPrefix}[`,
      });
      val.forEach((item, idx) => {
        visit(item, `${path}[${idx}]`, indent + 1, undefined, idx < val.length - 1);
      });
      pushLine({
        indent,
        valueKind: 'punct',
        valueText: ']',
        trailingComma,
        searchableText: `]${comma}`,
      });
      return;
    }

    if (typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      if (entries.length === 0) {
        pushLine({
          indent,
          keyName,
          valueKind: 'punct',
          valueText: '{}',
          trailingComma,
          searchableText: `${keyPrefix}{}${comma}`,
        });
        return;
      }
      const isCollapsed = collapsedPaths.has(path);
      if (isCollapsed) {
        const summary = `{ ${entries.length} keys }`;
        pushLine({
          indent,
          nodePath: path,
          collapsible: true,
          collapsed: true,
          keyName,
          valueKind: 'punct',
          valueText: summary,
          trailingComma,
          summaryText: summary,
          searchableText: `${keyPrefix}${summary}${comma}`,
        });
        return;
      }
      pushLine({
        indent,
        nodePath: path,
        collapsible: true,
        collapsed: false,
        keyName,
        valueKind: 'punct',
        valueText: '{',
        trailingComma: false,
        searchableText: `${keyPrefix}{`,
      });
      entries.forEach(([k, v], idx) => {
        visit(v, `${path}.${k}`, indent + 1, k, idx < entries.length - 1);
      });
      pushLine({
        indent,
        valueKind: 'punct',
        valueText: '}',
        trailingComma,
        searchableText: `}${comma}`,
      });
    }
  }

  visit(value, '$', 0, undefined, false);
  return { lines, truncated };
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  if (!query) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let idx = lowerText.indexOf(lowerQuery, cursor);
  let keyIdx = 0;
  while (idx >= 0) {
    if (idx > cursor) {
      nodes.push(text.slice(cursor, idx));
    }
    nodes.push(
      <mark key={keyIdx++} className="as-jtv-mark">
        {text.slice(idx, idx + query.length)}
      </mark>,
    );
    cursor = idx + query.length;
    idx = lowerText.indexOf(lowerQuery, cursor);
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

export function JsonTreeViewer({
  body,
  contentType,
  t,
  extraToolbar,
}: JsonTreeViewerProps): React.ReactElement {
  const [viewMode, setViewMode] = useState<'pretty' | 'raw'>('pretty');
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() => new Set());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    return () => {
      if (searchFocusTimerRef.current) clearTimeout(searchFocusTimerRef.current);
    };
  }, []);

  const parsedJson = useMemo<{ ok: true; value: unknown } | { ok: false }>(() => {
    const trimmed = body.trim();
    if (!trimmed) return { ok: false };
    const looksJson =
      contentType.toLowerCase().includes('json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[');
    if (!looksJson) return { ok: false };
    try {
      return { ok: true, value: JSON.parse(trimmed) };
    } catch {
      return { ok: false };
    }
  }, [body, contentType]);

  // Reset collapse state when body changes
  useEffect(() => {
    setCollapsedPaths(new Set());
    setActiveMatchIdx(0);
  }, [body]);

  const { lines, truncated: linesTruncated } = useMemo<BuildJsonLinesResult>(() => {
    if (viewMode === 'pretty' && parsedJson.ok) {
      return buildJsonLines(parsedJson.value, collapsedPaths);
    }
    const rawLines = body.split('\n');
    const isTrunc = rawLines.length > MAX_JSON_TREE_LINES;
    const sliced = isTrunc ? rawLines.slice(0, MAX_JSON_TREE_LINES) : rawLines;
    return {
      lines: sliced.map((text, idx) => ({
        lineNo: idx + 1,
        indent: 0,
        valueKind: 'raw',
        valueText: text,
        searchableText: text,
      })),
      truncated: isTrunc,
    };
  }, [viewMode, parsedJson, collapsedPaths, body]);

  const trimmedQuery = searchQuery.trim();
  const matchedLineNumbers = useMemo<number[]>(() => {
    if (!trimmedQuery) return [];
    const lower = trimmedQuery.toLowerCase();
    const out: number[] = [];
    for (const line of lines) {
      if (line.searchableText.toLowerCase().includes(lower)) {
        out.push(line.lineNo);
      }
    }
    return out;
  }, [lines, trimmedQuery]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [trimmedQuery, viewMode]);

  const activeLineNo =
    matchedLineNumbers.length > 0
      ? matchedLineNumbers[activeMatchIdx % matchedLineNumbers.length]
      : null;

  useEffect(() => {
    if (activeLineNo !== null && activeLineNo !== undefined) {
      lineRefs.current[activeLineNo]?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeLineNo, activeMatchIdx]);

  const toggleCollapse = useCallback((path: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const handleExpandAll = () => setCollapsedPaths(new Set());
  const handleCollapseAll = () => {
    if (!parsedJson.ok) return;
    const all = collectCollapsiblePaths(parsedJson.value);
    // Keep root '$' expanded so top-level keys remain visible
    all.delete('$');
    setCollapsedPaths(all);
  };

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    if (searchFocusTimerRef.current) clearTimeout(searchFocusTimerRef.current);
    searchFocusTimerRef.current = setTimeout(() => {
      searchFocusTimerRef.current = null;
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }, 0);
  }, []);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery('');
    searchBtnRef.current?.focus();
  }, []);

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      e.stopPropagation();
      openSearch();
    }
  };

  const stepMatch = (delta: number) => {
    if (matchedLineNumbers.length === 0) return;
    setActiveMatchIdx(
      (prev) => (prev + delta + matchedLineNumbers.length) % matchedLineNumbers.length,
    );
  };

  return (
    <div role="group" className="as-jtv-root" tabIndex={-1} onKeyDown={handleContainerKeyDown}>
      <div className="as-jtv-toolbar">
        <div className="as-jtv-toolbar-left">
          {parsedJson.ok && (
            <>
              <div className="as-jtv-mode-group" role="group" aria-label="View mode">
                <button
                  type="button"
                  className="as-jtv-btn"
                  data-active={viewMode === 'pretty'}
                  aria-pressed={viewMode === 'pretty'}
                  onClick={() => setViewMode('pretty')}
                >
                  {t('jsonPrettyToggle')}
                </button>
                <button
                  type="button"
                  className="as-jtv-btn"
                  data-active={viewMode === 'raw'}
                  aria-pressed={viewMode === 'raw'}
                  onClick={() => setViewMode('raw')}
                >
                  {t('jsonRawToggle')}
                </button>
              </div>
              {viewMode === 'pretty' && (
                <>
                  <HostTooltip content={t('jsonExpandAll')}>
                    <button
                      type="button"
                      className="as-jtv-icon-btn"
                      onClick={handleExpandAll}
                      aria-label={t('jsonExpandAll')}
                    >
                      <ChevronsUpDown size={12} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                  <HostTooltip content={t('jsonCollapseAll')}>
                    <button
                      type="button"
                      className="as-jtv-icon-btn"
                      onClick={handleCollapseAll}
                      aria-label={t('jsonCollapseAll')}
                    >
                      <ChevronsDownUp size={12} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                </>
              )}
            </>
          )}
          <HostTooltip content={`${t('jsonSearchPlaceholder')} (Ctrl+F)`}>
            <button
              ref={searchBtnRef}
              type="button"
              className="as-jtv-icon-btn"
              data-active={searchOpen}
              aria-expanded={searchOpen}
              onClick={() => (searchOpen ? closeSearch() : openSearch())}
              aria-label={t('jsonSearchPlaceholder')}
            >
              <Search size={12} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>

        <div className="as-jtv-toolbar-right">{extraToolbar}</div>
      </div>

      {searchOpen && (
        <div className="as-jtv-searchbar">
          <Search size={12} aria-hidden="true" className="as-jtv-search-icon" />
          <input
            ref={searchInputRef}
            type="text"
            className="as-jtv-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                closeSearch();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                stepMatch(e.shiftKey ? -1 : 1);
              }
            }}
            placeholder={t('jsonSearchPlaceholder')}
            spellCheck={false}
          />
          {trimmedQuery && (
            <span className="as-jtv-match-count as-tabular">
              {matchedLineNumbers.length > 0
                ? `${(activeMatchIdx % matchedLineNumbers.length) + 1}/${matchedLineNumbers.length}`
                : t('jsonNoMatches')}
            </span>
          )}
          <button
            type="button"
            className="as-jtv-icon-btn"
            disabled={matchedLineNumbers.length === 0}
            onClick={() => stepMatch(-1)}
            aria-label="Previous match"
          >
            ↑
          </button>
          <button
            type="button"
            className="as-jtv-icon-btn"
            disabled={matchedLineNumbers.length === 0}
            onClick={() => stepMatch(1)}
            aria-label="Next match"
          >
            ↓
          </button>
          <button
            type="button"
            className="as-jtv-icon-btn"
            onClick={closeSearch}
            aria-label="Close search"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="as-jtv-scroll" role="region" aria-label="Response body viewer">
        {lines.map((line) => {
          const isMatch = activeLineNo === line.lineNo;
          return (
            <div
              key={line.lineNo}
              ref={(el) => {
                lineRefs.current[line.lineNo] = el;
              }}
              className="as-jtv-line"
              data-active-match={isMatch ? 'true' : undefined}
            >
              <span className="as-jtv-lineno as-tabular" aria-hidden="true">
                {line.lineNo}
              </span>
              <span className="as-jtv-fold-col">
                {line.collapsible && line.nodePath ? (
                  <button
                    type="button"
                    className="as-jtv-fold-btn"
                    onClick={() => toggleCollapse(line.nodePath!)}
                    aria-label={line.collapsed ? 'Expand node' : 'Collapse node'}
                    aria-expanded={!line.collapsed}
                  >
                    {line.collapsed ? (
                      <ChevronRight size={11} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={11} aria-hidden="true" />
                    )}
                  </button>
                ) : null}
              </span>
              <span className="as-jtv-code" style={{ paddingLeft: line.indent * 16 }}>
                {line.keyName !== undefined && (
                  <>
                    <span className="as-jtv-key">
                      &quot;{renderHighlightedText(line.keyName, trimmedQuery)}&quot;
                    </span>
                    <span className="as-jtv-punct">: </span>
                  </>
                )}
                <span className={`as-jtv-val as-jtv-val-${line.valueKind ?? 'raw'}`}>
                  {renderHighlightedText(line.valueText, trimmedQuery)}
                </span>
                {line.trailingComma && <span className="as-jtv-punct">,</span>}
              </span>
            </div>
          );
        })}
        {linesTruncated && (
          <div className="as-muted-note" style={{ padding: '8px 12px', fontSize: 12 }}>
            {t('jsonTruncatedNotice')}
          </div>
        )}
      </div>
    </div>
  );
}
