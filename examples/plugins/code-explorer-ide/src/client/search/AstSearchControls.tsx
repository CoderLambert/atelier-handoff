/**
 * @file AST 结构化搜索专属控制栏组件（双引擎切换、自定义语言下拉、快捷模板与正则误用提示）。
 * @implementation 严格遵循组件单一职责与无原生 select 规范，使用 --ce-* 主题令牌适配亮/暗双主题。
 * @updated 2026-12-27T20:28:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import type { AstSearchLanguage } from '@atelier/plugin-sdk';
import { ChevronDown, Code2, Sparkles } from 'lucide-react';
import { usePluginI18n } from '../i18n';
import type { SearchEngineMode } from '../types';
import {
  AST_SEARCH_LANGUAGE_OPTIONS,
  AST_SEARCH_PRESETS,
  type AstSearchPreset,
} from './ast-search-helpers';

export interface SearchEngineSwitchProps {
  readonly engine: SearchEngineMode;
  readonly onChange: (engine: SearchEngineMode) => void;
}

export function SearchEngineSwitch({ engine, onChange }: SearchEngineSwitchProps) {
  const { t } = usePluginI18n();
  return (
    <div className="ce-search-engine-bar">
      <div
        className="ce-search-engine-switch"
        role="tablist"
        aria-label={t('search.engineSwitchAria')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(engine === 'text' ? 'ast' : 'text');
          }
        }}
      >
        <button
          type="button"
          role="tab"
          className="ce-search-engine-tab"
          aria-selected={engine === 'text'}
          data-active={engine === 'text'}
          onClick={() => onChange('text')}
        >
          {t('search.engineText')}
        </button>
        <button
          type="button"
          role="tab"
          className="ce-search-engine-tab ce-search-engine-tab--ast"
          aria-selected={engine === 'ast'}
          data-active={engine === 'ast'}
          onClick={() => onChange('ast')}
        >
          <Code2 size={11} aria-hidden="true" />
          <span>{t('search.engineAst')}</span>
        </button>
      </div>
    </div>
  );
}

export interface AstLanguagePickerProps {
  readonly language: AstSearchLanguage;
  readonly isAuto: boolean;
  readonly onChange: (lang: AstSearchLanguage) => void;
}

export function AstLanguagePicker({ language, isAuto, onChange }: AstLanguagePickerProps) {
  const { t } = usePluginI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const activeOption =
    AST_SEARCH_LANGUAGE_OPTIONS.find((opt) => opt.value === language) ??
    AST_SEARCH_LANGUAGE_OPTIONS[0]!;

  return (
    <div className="ce-ast-lang-picker" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="ce-btn ce-btn-outline ce-ast-lang-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('search.astLanguageLabel')}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ce-ast-lang-label">{activeOption.label}</span>
        {isAuto && <span className="ce-ast-lang-auto">{t('search.astAutoBadge')}</span>}
        <ChevronDown size={11} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="ce-ast-lang-menu"
          role="listbox"
          aria-label={t('search.astLanguageLabel')}
        >
          {AST_SEARCH_LANGUAGE_OPTIONS.map((opt) => {
            const selected = opt.value === language;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                className="ce-ast-lang-option"
                data-active={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span>{opt.label}</span>
                <span className="ce-ast-lang-ext">{opt.extHint}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface AstSearchPresetsBarProps {
  readonly language: AstSearchLanguage;
  readonly currentQuery: string;
  readonly onApplyPreset: (preset: AstSearchPreset) => void;
}

export function AstSearchPresetsBar({
  language,
  currentQuery,
  onApplyPreset,
}: AstSearchPresetsBarProps) {
  const { t } = usePluginI18n();
  const presets = AST_SEARCH_PRESETS[language] ?? AST_SEARCH_PRESETS['ts-tsx'];
  return (
    <div className="ce-ast-presets-bar">
      <span className="ce-ast-presets-label">{t('search.astPresetsLabel')}</span>
      {presets.map((preset) => (
        <button
          key={preset.label}
          type="button"
          className="ce-ast-preset-chip"
          data-active={currentQuery.trim() === preset.pattern}
          onClick={() => onApplyPreset(preset)}
        >
          {preset.label}
        </button>
      ))}
    </div>
  );
}

export interface AstRegexMisuseHintProps {
  readonly onSwitchToRegex: () => void;
}

export function AstRegexMisuseHint({ onSwitchToRegex }: AstRegexMisuseHintProps) {
  const { t } = usePluginI18n();
  return (
    <div className="ce-ast-inline-hint" role="status">
      <span className="ce-ast-inline-hint-text">{t('search.astRegexHint')}</span>
      <button
        type="button"
        className="ce-ast-preset-chip"
        onClick={onSwitchToRegex}
      >
        {t('search.astSwitchToRegex')}
      </button>
    </div>
  );
}

export interface SaveAsAstRuleButtonProps {
  readonly disabled: boolean;
  readonly onClick: () => void;
}

export function SaveAsAstRuleButton({ disabled, onClick }: SaveAsAstRuleButtonProps) {
  const { t } = usePluginI18n();
  return (
    <button
      type="button"
      className="ce-btn ce-btn-outline ce-ast-save-rule-btn"
      disabled={disabled}
      onClick={onClick}
      title={t('search.astSaveAsRuleTitle')}
    >
      <Sparkles size={11} aria-hidden="true" />
      <span>{t('search.astSaveAsRule')}</span>
    </button>
  );
}
