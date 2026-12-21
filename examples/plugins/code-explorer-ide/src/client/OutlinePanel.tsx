/**
 * @file Code Explorer IDE 侧栏底部可折叠代码大纲（Outline）面板。
 * @implementation 消费当前激活标签页的实时内容，调用 extractDocumentSymbols 提取函数/类/接口/标题等符号，支持轻量筛选与一键跳转到定义行。
 * @updated 2026-12-21T01:28:00-08:00
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ListTree } from 'lucide-react';
import { usePluginI18n } from './i18n';
import {
  extractDocumentSymbols,
  type OutlineSymbol,
  type OutlineSymbolKind,
} from './outline-utils';

export interface OutlinePanelProps {
  readonly activePath: string | null;
  readonly activeContent: string;
  readonly activeLanguage?: string;
  readonly onSelectSymbol: (symbol: OutlineSymbol) => void;
}

const KIND_BADGE: Record<OutlineSymbolKind, { readonly label: string; readonly cls: string }> = {
  function: { label: 'fn', cls: 'ce-outline-kind--fn' },
  method: { label: 'm', cls: 'ce-outline-kind--fn' },
  class: { label: 'C', cls: 'ce-outline-kind--cls' },
  interface: { label: 'I', cls: 'ce-outline-kind--iface' },
  type: { label: 'T', cls: 'ce-outline-kind--iface' },
  enum: { label: 'E', cls: 'ce-outline-kind--cls' },
  const: { label: 'v', cls: 'ce-outline-kind--const' },
  heading: { label: '#', cls: 'ce-outline-kind--heading' },
  property: { label: 'p', cls: 'ce-outline-kind--const' },
};

export function OutlinePanel({
  activePath,
  activeContent,
  activeLanguage,
  onSelectSymbol,
}: OutlinePanelProps) {
  const { t } = usePluginI18n();
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    setFilter('');
  }, [activePath]);

  const allSymbols = useMemo(() => {
    if (!activePath || !activeContent) return [];
    return extractDocumentSymbols(activeContent, activePath, activeLanguage);
  }, [activeContent, activeLanguage, activePath]);

  const filteredSymbols = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return allSymbols;
    return allSymbols.filter((sym) => sym.name.toLowerCase().includes(q));
  }, [allSymbols, filter]);

  return (
    <section className="ce-outline-section" data-expanded={expanded ? 'true' : 'false'}>
      <button
        type="button"
        className="ce-outline-header"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="ce-outline-header-left">
          {expanded ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          <ListTree size={12} aria-hidden="true" />
          <span>{t('outline.title')}</span>
        </span>
        {allSymbols.length > 0 && (
          <span className="ce-outline-count">
            {t('outline.count', { count: allSymbols.length })}
          </span>
        )}
      </button>

      {expanded && (
        <div className="ce-outline-body">
          {!activePath ? (
            <div className="ce-outline-empty">{t('outline.noActiveFile')}</div>
          ) : (
            <>
              {(allSymbols.length > 6 || filter.trim().length > 0) && (
                <div className="ce-outline-filter-wrap">
                  <input
                    type="text"
                    className="ce-outline-filter"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder={t('outline.filterPlaceholder')}
                    aria-label={t('outline.filterAria')}
                    spellCheck={false}
                  />
                </div>
              )}
              {filteredSymbols.length === 0 ? (
                <div className="ce-outline-empty">{t('outline.empty')}</div>
              ) : (
                <div className="ce-outline-list" role="list">
                  {filteredSymbols.map((sym, idx) => {
                    const badge = KIND_BADGE[sym.kind];
                    return (
                      <button
                        key={`${sym.line}:${sym.name}:${idx}`}
                        type="button"
                        role="listitem"
                        className="ce-outline-item"
                        style={{ paddingLeft: `${8 + sym.depth * 12}px` }}
                        onClick={() => onSelectSymbol(sym)}
                        title={t('outline.symbolTitle', { name: sym.name, line: sym.line })}
                      >
                        <span className={`ce-outline-kind ${badge.cls}`} aria-hidden="true">
                          {badge.label}
                        </span>
                        <span className="ce-outline-name">{sym.name}</span>
                        <span className="ce-outline-line">{sym.line}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
