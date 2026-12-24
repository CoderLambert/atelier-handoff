/**
 * @file 展示当前已启用 Vim 扩展与核心键位的分类帮助速查弹窗。
 * @implementation 消费 EditorExtensionsSnapshot 动态生成按使用场景归类的快捷键表，支持实时关键词搜索、分类筛选、切换显示未启用项与 Esc 关闭。
 * @updated 2026-12-23T06:06:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Search, X } from 'lucide-react';
import type { EditorExtensionsSnapshot } from '@atelier/plugin-sdk';
import {
  buildActiveVimCheatsheet,
  filterVimCheatsheetEntries,
  type VimCheatsheetCategory,
} from '../../../../../shared/editor-extensions/vim-cheatsheet';
import { usePluginI18n } from './i18n';

export interface VimCheatsheetModalProps {
  readonly snapshot: EditorExtensionsSnapshot | null;
  readonly onClose: () => void;
  readonly onOpenVimExtensions?: () => void;
}

export function VimCheatsheetModal({
  snapshot,
  onClose,
  onOpenVimExtensions,
}: VimCheatsheetModalProps) {
  const { locale, t } = usePluginI18n();
  const lang: 'zh' | 'en' = locale === 'zh' ? 'zh' : 'en';
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<VimCheatsheetCategory | 'all'>('all');
  const [showDisabled, setShowDisabled] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    searchInputRef.current?.focus();
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const cheatsheet = useMemo(
    () => buildActiveVimCheatsheet(snapshot, { includeDisabled: showDisabled }),
    [snapshot, showDisabled],
  );

  const filtered = useMemo(
    () => filterVimCheatsheetEntries(cheatsheet.entries, { category, query, locale: lang }),
    [cheatsheet.entries, category, query, lang],
  );

  const grouped = useMemo(() => {
    return cheatsheet.categories
      .map((cat) => ({
        category: cat,
        items: filtered.filter((item) => item.category === cat.id),
      }))
      .filter((group) => group.items.length > 0);
  }, [cheatsheet.categories, filtered]);

  return (
    <div
      className="ce-vim-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('vimCheatsheet.title')}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="ce-vim-sheet-modal">
        <div className="ce-vim-sheet-header">
          <div className="ce-vim-sheet-title-wrap">
            <Keyboard size={15} aria-hidden="true" />
            <h3 className="ce-vim-sheet-title">{t('vimCheatsheet.title')}</h3>
            <span className="ce-vim-sheet-badge">
              {t('vimCheatsheet.activeCount', {
                enabled: cheatsheet.enabledExtensionCount,
                total: cheatsheet.totalExtensionCount,
              })}
            </span>
          </div>
          <div className="ce-vim-sheet-header-actions">
            {onOpenVimExtensions && (
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-vim-sheet-manage-btn"
                onClick={() => {
                  onClose();
                  onOpenVimExtensions();
                }}
              >
                {t('vimCheatsheet.manageExtensions')}
              </button>
            )}
            <button
              type="button"
              className="ce-icon-btn"
              aria-label={t('vimCheatsheet.close')}
              title={t('vimCheatsheet.close')}
              onClick={onClose}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="ce-vim-sheet-toolbar">
          <div className="ce-vim-sheet-search-wrap">
            <Search size={13} className="ce-vim-sheet-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className="ce-input ce-vim-sheet-search"
              value={query}
              onChange={(ev) => setQuery(ev.target.value)}
              placeholder={t('vimCheatsheet.searchPlaceholder')}
              aria-label={t('vimCheatsheet.searchPlaceholder')}
            />
          </div>
          <label className="ce-vim-sheet-toggle-disabled">
            <input
              type="checkbox"
              checked={showDisabled}
              onChange={(ev) => setShowDisabled(ev.target.checked)}
            />
            <span>{t('vimCheatsheet.showDisabled')}</span>
          </label>
        </div>

        <div className="ce-vim-sheet-tabs" role="tablist" aria-label={t('vimCheatsheet.categoriesAria')}>
          <button
            type="button"
            role="tab"
            aria-selected={category === 'all'}
            className="ce-ext-tab"
            data-active={category === 'all'}
            onClick={() => setCategory('all')}
          >
            {t('vimCheatsheet.categoryAll')}
          </button>
          {cheatsheet.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className="ce-ext-tab"
              data-active={category === cat.id}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label[lang]}
            </button>
          ))}
        </div>

        <div className="ce-vim-sheet-body">
          {grouped.length === 0 ? (
            <div className="ce-vim-sheet-empty">{t('vimCheatsheet.empty')}</div>
          ) : (
            grouped.map(({ category: cat, items }) => (
              <section key={cat.id} className="ce-vim-sheet-section">
                <h4 className="ce-vim-sheet-section-title">{cat.label[lang]}</h4>
                <div className="ce-vim-sheet-list">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="ce-vim-sheet-row"
                      data-disabled={!item.enabled}
                    >
                      <div className="ce-vim-sheet-keys">
                        {item.keys.map((k) => (
                          <kbd key={k} className="ce-vim-kbd">
                            {k}
                          </kbd>
                        ))}
                      </div>
                      <div className="ce-vim-sheet-info">
                        <div className="ce-vim-sheet-row-top">
                          <span className="ce-vim-sheet-row-title">{item.title[lang]}</span>
                          <span className="ce-vim-sheet-mode" data-mode={item.mode.toLowerCase()}>
                            {item.mode}
                          </span>
                          <span className="ce-vim-sheet-ext-tag">
                            {item.extensionName[lang]}
                            {!item.enabled ? ` · ${t('vimCheatsheet.disabledTag')}` : ''}
                          </span>
                        </div>
                        <p className="ce-vim-sheet-row-desc">{item.description[lang]}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
