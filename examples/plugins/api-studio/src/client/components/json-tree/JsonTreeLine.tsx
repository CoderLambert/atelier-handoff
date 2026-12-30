/**
 * @file JSON 树形查看器单行渲染与搜索高亮子组件。
 * @implementation 负责行号列、折叠按钮、缩进及带关键词高亮的键值文本渲染。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { RenderedLine } from './model.js';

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

interface JsonTreeLineProps {
  line: RenderedLine;
  isMatch: boolean;
  trimmedQuery: string;
  onToggleCollapse: (path: string) => void;
  lineRef: (el: HTMLDivElement | null) => void;
}

export function JsonTreeLine({
  line,
  isMatch,
  trimmedQuery,
  onToggleCollapse,
  lineRef,
}: JsonTreeLineProps): React.ReactElement {
  return (
    <div ref={lineRef} className="as-jtv-line" data-active-match={isMatch ? 'true' : undefined}>
      <span className="as-jtv-lineno as-tabular" aria-hidden="true">
        {line.lineNo}
      </span>
      <span className="as-jtv-fold-col">
        {line.collapsible && line.nodePath ? (
          <button
            type="button"
            className="as-jtv-fold-btn"
            onClick={() => {
              if (line.nodePath) onToggleCollapse(line.nodePath);
            }}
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
}
