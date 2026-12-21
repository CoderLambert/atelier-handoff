/**
 * @file Code Explorer IDE 侧栏底部可折叠代码大纲（Outline）面板。
 * @implementation 消费当前激活标签页的实时内容，调用 extractDocumentSymbols 提取函数/类/接口/标题等符号，支持轻量筛选与一键跳转到定义行。
 * @updated 2026-12-21T01:40:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { ChevronDown, ChevronRight, ListTree } from 'lucide-react';
import { usePluginI18n } from './i18n';
import {
  extractDocumentSymbols,
  mapLspDocumentSymbolsToOutline,
  type OutlineSymbol,
  type OutlineSymbolKind,
} from './outline-utils';

export interface OutlinePanelProps {
  readonly activePath: string | null;
  readonly activeContent: string;
  readonly activeLanguage?: string;
  readonly sdk?: AtelierHostSDK;
  readonly projectId?: string | null;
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
  sdk,
  projectId,
  onSelectSymbol,
}: OutlinePanelProps) {
  const { t } = usePluginI18n();
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('');
  const [lspSymbols, setLspSymbols] = useState<readonly OutlineSymbol[] | null>(null);
  const reqGenRef = useRef(0);

  useEffect(() => {
    setFilter('');
    setLspSymbols(null);
  }, [activePath, projectId]);

  useEffect(() => {
    const getDocumentSymbols = sdk?.workbench?.diagnostics?.getDocumentSymbols;
    if (!expanded || !activePath || !projectId || !getDocumentSymbols) {
      setLspSymbols(null);
      return;
    }
    const gen = ++reqGenRef.current;
    let alive = true;
    const timer = setTimeout(() => {
      void getDocumentSymbols({ path: activePath, projectId })
        .then((res) => {
          if (!alive || reqGenRef.current !== gen) return;
          if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
            setLspSymbols(mapLspDocumentSymbolsToOutline(res.data));
          } else {
            setLspSymbols(null);
          }
        })
        .catch(() => {
          if (alive && reqGenRef.current === gen) {
            setLspSymbols(null);
          }
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [activeContent, activePath, expanded, projectId, sdk]);

  const fallbackSymbols = useMemo(() => {
    if (!activePath || !activeContent) return [];
    return extractDocumentSymbols(activeContent, activePath, activeLanguage);
  }, [activeContent, activeLanguage, activePath]);

  const allSymbols = lspSymbols && lspSymbols.length > 0 ? lspSymbols : fallbackSymbols;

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
