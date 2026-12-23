/**
 * @file 编辑器底部状态栏当前 Buffer 语言模式切换器（Level 0 会话级语言覆盖）。
 * @implementation 提供可搜索自定义 Popover 列表（零原生 select）、方向键导航与 Escape 焦点恢复，支持一键切回自动识别（Auto）。
 * @updated 2026-12-22T21:20:00-08:00
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { listAvailableLanguageIds, type DynamicLspLanguageRule } from '@atelier/plugin-sdk';
import { usePluginI18n } from './i18n';

export interface LanguagePickerPopoverProps {
  readonly currentLanguage: string;
  readonly isOverridden: boolean;
  readonly dynamicRules?: readonly DynamicLspLanguageRule[];
  readonly onSelect: (languageId: string | null) => void;
}

export function LanguagePickerPopover({
  currentLanguage,
  isOverridden,
  dynamicRules,
  onSelect,
}: LanguagePickerPopoverProps) {
  const { t } = usePluginI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allLanguages = useMemo(() => listAvailableLanguageIds(dynamicRules), [dynamicRules]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? allLanguages.filter((lang) => lang.includes(q)) : allLanguages;
    return list;
  }, [allLanguages, query]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onMouseDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (target && wrapRef.current && !wrapRef.current.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  const closeAndRestore = () => {
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const handleKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeAndRestore();
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setHighlight((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setHighlight((prev) =>
        filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length,
      );
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const target = filtered[highlight];
      if (target) {
        onSelect(target);
        closeAndRestore();
      }
    }
  };

  return (
    <div className="ce-lang-picker" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="ce-meta-trigger ce-lang-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t('editor.languageModeTitle')}
        onClick={() => {
          setOpen((prev) => !prev);
          setQuery('');
          setHighlight(0);
        }}
      >
        <span>{currentLanguage || 'plaintext'}</span>
        {isOverridden && <span className="ce-lang-picker-dot" aria-hidden="true" />}
      </button>

      {open && (
        <div
          className="ce-lang-picker-popover"
          role="dialog"
          aria-label={t('editor.languageModeTitle')}
        >
          <input
            ref={inputRef}
            type="text"
            className="ce-input ce-lang-picker-search"
            placeholder={t('editor.languageSearchPlaceholder')}
            aria-label={t('editor.languageSearchPlaceholder')}
            spellCheck={false}
            value={query}
            onChange={(ev) => {
              setQuery(ev.target.value);
              setHighlight(0);
            }}
            onKeyDown={handleKeyDown}
          />
          {isOverridden && (
            <button
              type="button"
              className="ce-lang-picker-auto"
              onClick={() => {
                onSelect(null);
                closeAndRestore();
              }}
            >
              {t('editor.languageAutoDetect')}
            </button>
          )}
          <div className="ce-lang-picker-list" role="listbox">
            {filtered.length === 0 ? (
              <div className="ce-preset-empty">{t('customLsp.presetNoMatch')}</div>
            ) : (
              filtered.map((lang, idx) => {
                const selected = lang === currentLanguage;
                return (
                  <button
                    key={lang}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="ce-lang-picker-option"
                    data-active={idx === highlight}
                    data-selected={selected}
                    onMouseEnter={() => setHighlight(idx)}
                    onClick={() => {
                      onSelect(lang);
                      closeAndRestore();
                    }}
                  >
                    <span>{lang}</span>
                    {selected && <span aria-hidden="true">✓</span>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
