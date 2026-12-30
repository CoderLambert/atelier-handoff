/**
 * @file 编辑器底部状态栏当前 Buffer 语言模式切换器（Level 0 会话级语言覆盖）。
 * @implementation 提供可搜索自定义 Popover 列表（零原生 select）、方向键导航与 Escape 焦点恢复，支持一键切回自动识别（Auto）。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { listAvailableLanguageIds, type DynamicLspLanguageRule } from '@atelier/plugin-sdk';
import { usePluginI18n } from './i18n';
import { HostTooltip } from './host-ui-registry';

export interface LanguagePickerPopoverProps {
  readonly currentLanguage: string;
  readonly isOverridden: boolean;
  readonly filePath?: string;
  readonly fileAssociations?: Readonly<Record<string, string>>;
  readonly dynamicRules?: readonly DynamicLspLanguageRule[];
  readonly onSelect: (languageId: string | null) => void;
  readonly onSetFileAssociation?: (
    pattern: string,
    languageId: string | null,
  ) => Promise<void> | void;
}

function deriveAssociationPattern(filePath?: string): string | null {
  if (!filePath) return null;
  const normalized = filePath.replace(/\\/gu, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1).trim();
  if (!base) return null;
  const dot = base.lastIndexOf('.');
  if (dot > 0 && dot < base.length - 1) {
    return `*${base.slice(dot).toLowerCase()}`;
  }
  return base.toLowerCase();
}

export function LanguagePickerPopover({
  currentLanguage,
  isOverridden,
  filePath,
  fileAssociations,
  dynamicRules,
  onSelect,
  onSetFileAssociation,
}: LanguagePickerPopoverProps) {
  const { t } = usePluginI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [savingAssoc, setSavingAssoc] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allLanguages = useMemo(() => listAvailableLanguageIds(dynamicRules), [dynamicRules]);
  const associationPattern = useMemo(() => deriveAssociationPattern(filePath), [filePath]);
  const currentAssociatedLang = useMemo(() => {
    if (!associationPattern || !fileAssociations) return null;
    return fileAssociations[associationPattern] ?? null;
  }, [associationPattern, fileAssociations]);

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
      <HostTooltip content={t('editor.languageModeTitle')}>
        <button
          ref={triggerRef}
          type="button"
          className="ce-meta-trigger ce-lang-picker-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => {
            setOpen((prev) => !prev);
            setQuery('');
            setHighlight(0);
          }}
        >
          <span>{currentLanguage || 'plaintext'}</span>
          {isOverridden && <span className="ce-lang-picker-dot" aria-hidden="true" />}
        </button>
      </HostTooltip>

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
          {associationPattern && onSetFileAssociation && (
            <div className="ce-lang-picker-footer">
              {currentLanguage && currentLanguage !== currentAssociatedLang && (
                <button
                  type="button"
                  className="ce-lang-picker-assoc"
                  disabled={savingAssoc}
                  onClick={() => {
                    void (async () => {
                      setSavingAssoc(true);
                      try {
                        await onSetFileAssociation(associationPattern, currentLanguage);
                        closeAndRestore();
                      } finally {
                        setSavingAssoc(false);
                      }
                    })();
                  }}
                >
                  {t('editor.languageAssociatePattern', {
                    pattern: associationPattern,
                    lang: currentLanguage,
                  })}
                </button>
              )}
              {currentAssociatedLang && (
                <button
                  type="button"
                  className="ce-lang-picker-assoc"
                  disabled={savingAssoc}
                  onClick={() => {
                    void (async () => {
                      setSavingAssoc(true);
                      try {
                        await onSetFileAssociation(associationPattern, null);
                        closeAndRestore();
                      } finally {
                        setSavingAssoc(false);
                      }
                    })();
                  }}
                >
                  {t('editor.languageClearAssociation', {
                    pattern: associationPattern,
                    lang: currentAssociatedLang,
                  })}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
