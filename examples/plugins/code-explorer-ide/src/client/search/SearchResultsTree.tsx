/**
 * @file 搜索结果分组树与红绿行内/双行替换预览渲染组件。
 * @implementation 从 WorkspaceSearchSurface 拆离结果树呈现职责，支持脏标签页徽标、单文件/单条替换按钮、键盘焦点定位及 AST 双行堆叠 diff 预览。
 * @updated 2026-12-29T22:45:00-08:00
 */
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { ArrowUpDown, CornerDownRight } from 'lucide-react';
import { usePluginI18n } from '../i18n';
import { basename, type SearchMatch } from '../types';
import { HostTooltip } from '../host-ui-registry';

export function renderPreviewWithReplace(
  preview: string,
  matchText: string | undefined,
  showReplace: boolean,
  replaceQuery: string,
  caseSensitive: boolean,
  astReplacement?: string,
  isAstMode = false,
  deletePreviewLabel = '',
) {
  if (!matchText) {
    return <span className="ce-row-label">{preview}</span>;
  }
  const normalizedLines = matchText.replace(/\r\n?/gu, '\n').split('\n');
  const firstLineMatch = normalizedLines[0] ?? '';
  const extraLines = normalizedLines.length - 1;
  const effectiveReplacement = isAstMode ? (astReplacement ?? '') : replaceQuery;
  const replacePreview = effectiveReplacement.replace(/\r\n?/gu, '\n').split('\n')[0] ?? '';
  const hay = caseSensitive || isAstMode ? preview : preview.toLowerCase();
  const needle = caseSensitive || isAstMode ? firstLineMatch : firstLineMatch.toLowerCase();
  const idx = firstLineMatch ? hay.indexOf(needle) : -1;
  if (idx < 0) {
    return (
      <span className="ce-row-label">
        {preview}
        {extraLines > 0 ? <span className="ce-search-multiline-badge">+{extraLines}L</span> : null}
      </span>
    );
  }
  const before = preview.slice(0, idx);
  const actual = preview.slice(idx, idx + firstLineMatch.length);
  const after = preview.slice(idx + firstLineMatch.length);
  if (showReplace && isAstMode) {
    return (
      <span className="ce-row-label ce-search-diff-stack">
        <span className="ce-search-diff-line">
          {before}
          <mark className="ce-search-hit ce-search-hit--del">{actual}</mark>
          {after}
          {extraLines > 0 ? (
            <span className="ce-search-multiline-badge">+{extraLines}L</span>
          ) : null}
        </span>
        <span className="ce-search-diff-line">
          {before}
          <ins className="ce-search-hit ce-search-hit--ins">
            {replacePreview || deletePreviewLabel}
          </ins>
          {after}
        </span>
      </span>
    );
  }
  return (
    <span className="ce-row-label">
      {before}
      <mark className={showReplace ? 'ce-search-hit ce-search-hit--del' : 'ce-search-hit'}>
        {actual}
      </mark>
      {showReplace && effectiveReplacement !== '' ? (
        <ins className="ce-search-hit ce-search-hit--ins">{replacePreview}</ins>
      ) : null}
      {after}
      {extraLines > 0 ? <span className="ce-search-multiline-badge">+{extraLines}L</span> : null}
    </span>
  );
}

export interface SearchResultsTreeProps {
  readonly resultsRef: RefObject<HTMLDivElement | null>;
  readonly grouped: readonly (readonly [string, SearchMatch[]])[];
  readonly dirtyTabSet: ReadonlySet<string>;
  readonly flatMatchIndexByKey: ReadonlyMap<string, number>;
  readonly activeMatchIndex: number;
  readonly showReplace: boolean;
  readonly replaceQuery: string;
  readonly caseSensitive: boolean;
  readonly isAstEngine: boolean;
  readonly replacing: boolean;
  readonly isResultStale: boolean;
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  readonly onHoverMatch: (flatIdx: number) => void;
  readonly onOpenMatch: (match: SearchMatch, flatIdx: number) => void;
  readonly onReplaceFile: (filePath: string) => void;
  readonly onReplaceMatch: (match: SearchMatch) => void;
}

export function SearchResultsTree({
  resultsRef,
  grouped,
  dirtyTabSet,
  flatMatchIndexByKey,
  activeMatchIndex,
  showReplace,
  replaceQuery,
  caseSensitive,
  isAstEngine,
  replacing,
  isResultStale,
  onKeyDown,
  onHoverMatch,
  onOpenMatch,
  onReplaceFile,
  onReplaceMatch,
}: SearchResultsTreeProps) {
  const { t } = usePluginI18n();

  return (
    <div ref={resultsRef} role="group" className="ce-search-results" onKeyDown={onKeyDown}>
      {grouped.map(([filePath, list]) => {
        const isFileDirty = dirtyTabSet.has(filePath);
        return (
          <div key={filePath} className="ce-search-group">
            <HostTooltip content={filePath}>
              <div className="ce-search-group-hdr">
                <span className="ce-search-group-path">{filePath}</span>
                <span className="ce-search-group-right">
                  {isFileDirty && (
                    <HostTooltip content={t('search.unsavedFileTitle')}>
                      <span className="ce-pill ce-pill--dirty">{t('search.unsaved')}</span>
                    </HostTooltip>
                  )}
                  <span className="ce-pill ce-pill--muted">{list.length}</span>
                  {showReplace && (
                    <HostTooltip
                      content={
                        isFileDirty
                          ? t('search.saveBeforeReplaceTitle')
                          : t('search.replaceInFileTitle', { name: basename(filePath) })
                      }
                    >
                      <button
                        type="button"
                        className="ce-icon-btn ce-icon-btn--sm"
                        disabled={replacing || isFileDirty || isResultStale}
                        aria-label={t('search.replaceInFileAria', { path: filePath })}
                        onClick={() => onReplaceFile(filePath)}
                      >
                        <ArrowUpDown size={12} aria-hidden="true" />
                      </button>
                    </HostTooltip>
                  )}
                </span>
              </div>
            </HostTooltip>
            {list.map((m) => {
              const matchKey = `${m.path}:${m.line}:${m.column}`;
              const flatIdx = flatMatchIndexByKey.get(matchKey) ?? -1;
              const isActive = flatIdx >= 0 && flatIdx === activeMatchIndex;
              return (
                <div key={matchKey} className="ce-search-match-row">
                  <button
                    id={flatIdx >= 0 ? `ce-search-match-${flatIdx}` : undefined}
                    type="button"
                    className="ce-row ce-search-match"
                    data-active={isActive ? 'true' : undefined}
                    aria-current={isActive ? 'true' : undefined}
                    onMouseEnter={() => {
                      if (flatIdx >= 0) onHoverMatch(flatIdx);
                    }}
                    onClick={() => onOpenMatch(m, flatIdx)}
                  >
                    <span className="ce-search-line">{`:${m.line}`}</span>
                    {renderPreviewWithReplace(
                      m.preview,
                      m.matchText,
                      showReplace,
                      replaceQuery,
                      caseSensitive,
                      m.replacement,
                      isAstEngine,
                      t('search.astDeletePreview'),
                    )}
                  </button>
                  {showReplace && (
                    <HostTooltip
                      content={
                        isFileDirty
                          ? t('search.saveBeforeReplaceTitle')
                          : t('search.replaceMatchTitle', { line: m.line })
                      }
                    >
                      <button
                        type="button"
                        className="ce-icon-btn ce-icon-btn--sm ce-search-match-replace-btn"
                        disabled={replacing || isFileDirty || isResultStale}
                        aria-label={t('search.replaceMatchAria', { path: m.path, line: m.line })}
                        onClick={() => onReplaceMatch(m)}
                      >
                        <CornerDownRight size={12} aria-hidden="true" />
                      </button>
                    </HostTooltip>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
