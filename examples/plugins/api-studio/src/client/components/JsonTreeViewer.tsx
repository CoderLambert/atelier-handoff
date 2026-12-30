/**
 * @file 代码级响应体查看器（P2-05）：支持行号、JSON 节点折叠/展开、内联搜索高亮与 Pretty/Raw 切换。
 * @implementation 编排 json-tree 子模块（model、JsonTreeToolbar、JsonTreeSearchBar、JsonTreeLine），管理视图模式、折叠状态与搜索快捷键。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioMessageKey } from '../i18n.js';
import { JsonTreeLine } from './json-tree/JsonTreeLine.js';
import { JsonTreeSearchBar, JsonTreeToolbar } from './json-tree/JsonTreeToolbar.js';
import {
  buildJsonLines,
  buildRawLines,
  collectCollapsiblePaths,
  parseJsonBody,
  type BuildJsonLinesResult,
} from './json-tree/model.js';

interface JsonTreeViewerProps {
  body: string;
  contentType: string;
  t: (key: StudioMessageKey) => string;
  extraToolbar?: React.ReactNode;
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

  const parsedJson = useMemo(() => parseJsonBody(body, contentType), [body, contentType]);

  // Reset collapse state when body changes
  useEffect(() => {
    setCollapsedPaths(new Set());
    setActiveMatchIdx(0);
  }, [body]);

  const { lines, truncated: linesTruncated } = useMemo<BuildJsonLinesResult>(() => {
    if (viewMode === 'pretty' && parsedJson.ok) {
      return buildJsonLines(parsedJson.value, collapsedPaths);
    }
    return buildRawLines(body);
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
      <JsonTreeToolbar
        t={t}
        isJson={parsedJson.ok}
        viewMode={viewMode}
        searchOpen={searchOpen}
        searchBtnRef={searchBtnRef}
        extraToolbar={extraToolbar}
        onViewModeChange={setViewMode}
        onExpandAll={handleExpandAll}
        onCollapseAll={handleCollapseAll}
        onToggleSearch={() => (searchOpen ? closeSearch() : openSearch())}
      />

      {searchOpen && (
        <JsonTreeSearchBar
          t={t}
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          trimmedQuery={trimmedQuery}
          matchCount={matchedLineNumbers.length}
          activeMatchIdx={activeMatchIdx}
          onSearchQueryChange={setSearchQuery}
          onStepMatch={stepMatch}
          onClose={closeSearch}
        />
      )}

      <div className="as-jtv-scroll" role="region" aria-label="Response body viewer">
        {lines.map((line) => (
          <JsonTreeLine
            key={line.lineNo}
            line={line}
            isMatch={activeLineNo === line.lineNo}
            trimmedQuery={trimmedQuery}
            onToggleCollapse={toggleCollapse}
            lineRef={(el) => {
              lineRefs.current[line.lineNo] = el;
            }}
          />
        ))}
        {linesTruncated && (
          <div className="as-muted-note" style={{ padding: '8px 12px', fontSize: 12 }}>
            {t('jsonTruncatedNotice')}
          </div>
        )}
      </div>
    </div>
  );
}
