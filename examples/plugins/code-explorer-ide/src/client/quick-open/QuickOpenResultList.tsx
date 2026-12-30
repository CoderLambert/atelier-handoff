/**
 * @file QuickOpenPalette 的搜索结果列表视图组件（支持文件候选与 @ 符号模式）。
 * @implementation 从 QuickOpenPalette 拆离 listbox 条目渲染职责，保留全部键盘无障碍属性、高亮渲染与状态徽标。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { RefObject } from 'react';
import { FileCode, Pin } from 'lucide-react';
import type { EditorTabEntry } from '../editor-tabs-store';
import { usePluginI18n } from '../i18n';
import type {
  ParsedQuickOpenQuery,
  QuickOpenScoredItem,
  QuickOpenSymbolItem,
} from '../quick-open-utils';
import { renderHighlighted, SYMBOL_KIND_BADGE } from './quick-open-helpers';

export interface QuickOpenResultListProps {
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly isSymbolMode: boolean;
  readonly isLinePromptOnly: boolean;
  readonly activeTab: EditorTabEntry | null;
  readonly activePath: string | null;
  readonly symbolItems: readonly QuickOpenSymbolItem[];
  readonly items: readonly QuickOpenScoredItem[];
  readonly parsedQuery: ParsedQuickOpenQuery;
  readonly loading: boolean;
  readonly safeActiveIndex: number;
  readonly onHoverIndex: (index: number) => void;
  readonly onSelectItem: (item: QuickOpenScoredItem) => void;
  readonly onSelectSymbol: (item: QuickOpenSymbolItem) => void;
}

export function QuickOpenResultList({
  listRef,
  isSymbolMode,
  isLinePromptOnly,
  activeTab,
  activePath,
  symbolItems,
  items,
  parsedQuery,
  loading,
  safeActiveIndex,
  onHoverIndex,
  onSelectItem,
  onSelectSymbol,
}: QuickOpenResultListProps) {
  const { t } = usePluginI18n();

  return (
    <div
      ref={listRef}
      id="ce-qo-listbox"
      className="ce-qo-list"
      role="listbox"
      aria-label="Matching files"
    >
      {isSymbolMode ? (
        !activeTab ? (
          <div className="ce-qo-empty" role="status">
            {t('quickOpen.symbolsNoFile')}
          </div>
        ) : symbolItems.length === 0 ? (
          <div className="ce-qo-empty" role="status">
            {t('quickOpen.symbolsEmpty')}
          </div>
        ) : (
          symbolItems.map((symItem, idx) => {
            const selected = idx === safeActiveIndex;
            return (
              <button
                key={`${symItem.symbol.kind}:${symItem.symbol.name}:${symItem.symbol.line}`}
                id={`ce-qo-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={selected}
                data-selected={selected ? 'true' : undefined}
                className="ce-qo-item"
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelectSymbol(symItem)}
              >
                <span className="ce-qo-sym-kind" data-kind={symItem.symbol.kind}>
                  {SYMBOL_KIND_BADGE[symItem.symbol.kind]}
                </span>
                <span className="ce-qo-item-main">
                  <span className="ce-qo-item-name">
                    {renderHighlighted(symItem.symbol.name, symItem.matchedIndices)}
                  </span>
                </span>
                <span className="ce-qo-sym-line">:{symItem.symbol.line}</span>
              </button>
            );
          })
        )
      ) : isLinePromptOnly && activePath ? (
        <div className="ce-qo-empty" role="status">
          {t('quickOpen.goToLinePrompt', { path: activePath })}
        </div>
      ) : loading && items.length === 0 ? (
        <div className="ce-qo-empty" role="status">
          {t('quickOpen.indexing')}
        </div>
      ) : items.length === 0 ? (
        <div className="ce-qo-empty" role="status">
          {parsedQuery.line && !parsedQuery.fileQuery && activePath
            ? t('quickOpen.jumpActive', {
                line: parsedQuery.line,
                path: activePath,
              })
            : t('quickOpen.noMatches')}
        </div>
      ) : (
        items.map((item, idx) => {
          const selected = idx === safeActiveIndex;
          return (
            <button
              key={item.path}
              id={`ce-qo-opt-${idx}`}
              type="button"
              role="option"
              aria-selected={selected}
              data-selected={selected ? 'true' : undefined}
              className="ce-qo-item"
              onMouseEnter={() => onHoverIndex(idx)}
              onClick={() => onSelectItem(item)}
            >
              <FileCode size={13} className="ce-qo-item-icon" aria-hidden="true" />
              <span className="ce-qo-item-main">
                <span className="ce-qo-item-name">
                  {renderHighlighted(item.basename, item.basenameMatchedIndices)}
                </span>
                {item.dirPath && (
                  <span className="ce-qo-item-dir">
                    {renderHighlighted(item.dirPath, item.dirMatchedIndices)}
                  </span>
                )}
              </span>
              <span className="ce-qo-item-badges">
                {item.isDirty && (
                  <span className="ce-pill ce-pill--dirty">{t('quickOpen.unsaved')}</span>
                )}
                {item.isOpen && !item.isDirty && (
                  <span className="ce-pill ce-pill--muted">{t('quickOpen.open')}</span>
                )}
                {item.isPinned && <Pin size={11} className="ce-qo-pin-icon" aria-label="Pinned" />}
                {item.gitStatus && <span className="ce-qo-git-badge">{item.gitStatus}</span>}
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}
