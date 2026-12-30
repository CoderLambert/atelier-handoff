/**
 * @file AST 结构化搜索专属控制栏组件（双引擎切换、Portal 分组语言选择器、按需模板浮层、空态模板卡片与规则沉淀按钮）。
 * @implementation 严格遵循组件单一职责与无原生 select 规范，使用 Portal + 自动翻转定位、完整键盘无障碍导航、语义 Lucide 图标与 --ce-* 主题令牌适配亮/暗双主题及窄侧栏断点。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AstSearchLanguage } from '@atelier/plugin-sdk';
import { Check, ChevronDown, LayoutTemplate, Network, ShieldPlus, TextSearch } from 'lucide-react';
import { usePluginI18n } from '../i18n';
import type { SearchEngineMode } from '../types';
import {
  AST_SEARCH_LANGUAGE_OPTIONS,
  AST_SEARCH_PRESETS,
  computePopoverPosition,
  getNextListboxIndex,
  type AstSearchPreset,
  type PopoverPositionResult,
} from './ast-search-helpers';
import { HostTooltip } from '../host-ui-registry';

const PLUGIN_ROOT_SELECTOR = "[data-plugin-id='community.code-explorer-ide']";

function resolvePortalContainer(anchor: HTMLElement | null): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const scoped = anchor?.closest(PLUGIN_ROOT_SELECTOR);
  return (scoped instanceof HTMLElement ? scoped : document.body) ?? null;
}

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
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange('text');
          } else if (e.key === 'End') {
            e.preventDefault();
            onChange('ast');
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
          <TextSearch size={12} aria-hidden="true" />
          <span>{t('search.engineText')}</span>
        </button>
        <button
          type="button"
          role="tab"
          className="ce-search-engine-tab ce-search-engine-tab--ast"
          aria-selected={engine === 'ast'}
          data-active={engine === 'ast'}
          onClick={() => onChange('ast')}
        >
          <Network size={12} aria-hidden="true" />
          <span className="ce-engine-ast-full">{t('search.engineAst')}</span>
          <span className="ce-engine-ast-short">{t('search.engineAstShort')}</span>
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
  const [focusedIndex, setFocusedIndex] = useState(0);
  const focusedIndexRef = useRef(0);
  const [pos, setPos] = useState<PopoverPositionResult | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const setFocused = useCallback((idx: number) => {
    focusedIndexRef.current = idx;
    setFocusedIndex(idx);
  }, []);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    setPos(
      computePopoverPosition(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        {
          minWidth: 236,
          preferredHeight: 280,
          align: 'left',
        },
      ),
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    const activeIdx = AST_SEARCH_LANGUAGE_OPTIONS.findIndex((o) => o.value === language);
    setFocused(activeIdx >= 0 ? activeIdx : 0);
  }, [open, language, setFocused]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (ev.key === 'Tab') {
        setOpen(false);
        return;
      }
      const next = getNextListboxIndex(
        focusedIndexRef.current,
        ev.key,
        AST_SEARCH_LANGUAGE_OPTIONS.length,
      );
      if (next !== null) {
        ev.preventDefault();
        setFocused(next);
        return;
      }
      if (ev.key === 'Enter' || ev.key === ' ') {
        const active = document.activeElement;
        const inControl = Boolean(
          active && (rootRef.current?.contains(active) || menuRef.current?.contains(active)),
        );
        const picked = AST_SEARCH_LANGUAGE_OPTIONS[focusedIndexRef.current];
        if (inControl && picked) {
          ev.preventDefault();
          onChange(picked.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, onChange, setFocused, updatePosition]);

  const activeOption = AST_SEARCH_LANGUAGE_OPTIONS.find((opt) => opt.value === language) ??
    AST_SEARCH_LANGUAGE_OPTIONS[0] ?? {
      value: language,
      label: language,
      shortLabel: language,
      extHint: '',
      group: 'single' as const,
    };
  const bundleOptions = AST_SEARCH_LANGUAGE_OPTIONS.filter((o) => o.group === 'bundle');
  const singleOptions = AST_SEARCH_LANGUAGE_OPTIONS.filter((o) => o.group === 'single');
  const portalContainer = open ? resolvePortalContainer(rootRef.current) : null;

  const renderOption = (opt: (typeof AST_SEARCH_LANGUAGE_OPTIONS)[number]) => {
    const idx = AST_SEARCH_LANGUAGE_OPTIONS.indexOf(opt);
    const selected = opt.value === language;
    const focused = idx === focusedIndex;
    return (
      <button
        key={opt.value}
        type="button"
        role="option"
        aria-selected={selected}
        className="ce-ast-lang-option"
        data-active={selected}
        data-focused={focused}
        onMouseEnter={() => setFocused(idx)}
        onClick={() => {
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }}
      >
        <span className="ce-ast-lang-option-main">
          <span className="ce-ast-lang-check" aria-hidden="true">
            {selected ? <Check size={12} /> : null}
          </span>
          <span className="ce-ast-lang-option-label">{opt.label}</span>
        </span>
        <span className="ce-ast-lang-ext">{opt.extHint}</span>
      </button>
    );
  };

  return (
    <div className="ce-ast-lang-picker" ref={rootRef}>
      <HostTooltip
        content={`${activeOption.label}${isAuto ? ` (${t('search.astAutoBadge')})` : ''}`}
      >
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
          <span className="ce-ast-lang-short">{activeOption.shortLabel}</span>
          {isAuto && (
            <>
              <span className="ce-ast-lang-auto">{t('search.astAutoBadge')}</span>
              <span className="ce-ast-lang-auto-dot" aria-hidden="true" />
            </>
          )}
          <ChevronDown size={11} aria-hidden="true" />
        </button>
      </HostTooltip>
      {open &&
        pos &&
        portalContainer &&
        createPortal(
          <div
            ref={menuRef}
            className="ce-ast-portal-menu"
            role="listbox"
            aria-label={t('search.astLanguageLabel')}
            style={{
              left: `${pos.left}px`,
              ...(pos.top !== undefined ? { top: `${pos.top}px` } : {}),
              ...(pos.bottom !== undefined ? { bottom: `${pos.bottom}px` } : {}),
              maxHeight: `${pos.maxHeight}px`,
            }}
          >
            <div className="ce-ast-portal-group-title">{t('search.astLangGroupBundle')}</div>
            {bundleOptions.map(renderOption)}
            <div className="ce-ast-portal-sep" role="separator" />
            <div className="ce-ast-portal-group-title">{t('search.astLangGroupSingle')}</div>
            {singleOptions.map(renderOption)}
          </div>,
          portalContainer,
        )}
    </div>
  );
}

export interface AstTemplatesPopoverButtonProps {
  readonly language: AstSearchLanguage;
  readonly currentQuery: string;
  readonly onApplyPreset: (preset: AstSearchPreset) => void;
}

export function AstTemplatesPopoverButton({
  language,
  currentQuery,
  onApplyPreset,
}: AstTemplatesPopoverButtonProps) {
  const { t } = usePluginI18n();
  const [open, setOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const focusedIndexRef = useRef(0);
  const [pos, setPos] = useState<PopoverPositionResult | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const presets = AST_SEARCH_PRESETS[language] ?? AST_SEARCH_PRESETS['ts-tsx'];

  const setFocused = useCallback((idx: number) => {
    focusedIndexRef.current = idx;
    setFocusedIndex(idx);
  }, []);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    setPos(
      computePopoverPosition(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        {
          minWidth: 244,
          preferredHeight: 240,
          align: 'right',
        },
      ),
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    const activeIdx = presets.findIndex((p) => p.pattern === currentQuery.trim());
    setFocused(activeIdx >= 0 ? activeIdx : 0);
  }, [open, presets, currentQuery, setFocused]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (ev.key === 'Tab') {
        setOpen(false);
        return;
      }
      const next = getNextListboxIndex(focusedIndexRef.current, ev.key, presets.length);
      if (next !== null) {
        ev.preventDefault();
        setFocused(next);
        return;
      }
      if (ev.key === 'Enter' || ev.key === ' ') {
        const active = document.activeElement;
        const inControl = Boolean(
          active && (triggerRef.current?.contains(active) || menuRef.current?.contains(active)),
        );
        const picked = presets[focusedIndexRef.current];
        if (inControl && picked) {
          ev.preventDefault();
          onApplyPreset(picked);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, presets, onApplyPreset, setFocused, updatePosition]);

  const portalContainer = open ? resolvePortalContainer(triggerRef.current) : null;

  return (
    <>
      <HostTooltip content={t('search.astTemplatesMenuTitle')}>
        <button
          ref={triggerRef}
          type="button"
          className="ce-icon-btn ce-search-toolbar-icon-btn"
          data-active={open}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t('search.astTemplatesMenuTitle')}
          onClick={() => setOpen((prev) => !prev)}
        >
          <LayoutTemplate size={13} aria-hidden="true" />
        </button>
      </HostTooltip>
      {open &&
        pos &&
        portalContainer &&
        createPortal(
          <div
            ref={menuRef}
            className="ce-ast-portal-menu"
            role="menu"
            aria-label={t('search.astTemplatesMenuTitle')}
            style={{
              left: `${pos.left}px`,
              ...(pos.top !== undefined ? { top: `${pos.top}px` } : {}),
              ...(pos.bottom !== undefined ? { bottom: `${pos.bottom}px` } : {}),
              maxHeight: `${pos.maxHeight}px`,
            }}
          >
            <div className="ce-ast-portal-group-title">{t('search.astTemplatesMenuTitle')}</div>
            {presets.map((preset, idx) => (
              <button
                key={preset.label}
                type="button"
                role="menuitem"
                className="ce-ast-lang-option ce-ast-template-menu-item"
                data-active={currentQuery.trim() === preset.pattern}
                data-focused={idx === focusedIndex}
                onMouseEnter={() => setFocused(idx)}
                onClick={() => {
                  onApplyPreset(preset);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <span className="ce-ast-template-menu-pattern">{preset.pattern}</span>
                {preset.replace ? (
                  <span className="ce-ast-lang-ext">{`→ ${preset.replace}`}</span>
                ) : null}
              </button>
            ))}
          </div>,
          portalContainer,
        )}
    </>
  );
}

export interface AstEmptyPresetsViewProps {
  readonly language: AstSearchLanguage;
  readonly onApplyPreset: (preset: AstSearchPreset) => void;
}

export function AstEmptyPresetsView({ language, onApplyPreset }: AstEmptyPresetsViewProps) {
  const { t } = usePluginI18n();
  const presets = AST_SEARCH_PRESETS[language] ?? AST_SEARCH_PRESETS['ts-tsx'];
  return (
    <div className="ce-ast-empty-presets">
      <div className="ce-ast-empty-presets-head">
        <div className="ce-ast-empty-presets-title">{t('search.astEmptyTemplatesTitle')}</div>
        <div className="ce-ast-empty-presets-sub">{t('search.astEmptyTemplatesSub')}</div>
      </div>
      <div className="ce-ast-empty-presets-list">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className="ce-ast-empty-preset-card"
            onClick={() => onApplyPreset(preset)}
          >
            <span className="ce-ast-empty-preset-pattern">{preset.pattern}</span>
            {preset.replace ? (
              <span className="ce-ast-empty-preset-replace">{`→ ${preset.replace}`}</span>
            ) : null}
          </button>
        ))}
      </div>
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
      <button type="button" className="ce-ast-preset-chip" onClick={onSwitchToRegex}>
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
    <HostTooltip content={t('search.astSaveAsRuleTitle')}>
      <button
        type="button"
        className="ce-btn ce-btn-outline ce-ast-save-rule-btn"
        disabled={disabled}
        onClick={onClick}
        aria-label={t('search.astSaveAsRule')}
      >
        <ShieldPlus size={12} aria-hidden="true" />
        <span className="ce-ast-save-rule-label">{t('search.astSaveAsRule')}</span>
      </button>
    </HostTooltip>
  );
}
