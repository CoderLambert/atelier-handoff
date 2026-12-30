/**
 * @file 工作区搜索面板的可清空代码输入框与路径筛选抽屉组件。
 * @implementation 从 WorkspaceSearchSurface 拆离重复输入与筛选表单渲染，统一单/多行高度对齐与清空按钮无障碍语义。
 * @updated 2026-12-29T22:45:00-08:00
 */
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { X } from 'lucide-react';
import { HostTextarea, HostTooltip } from '../host-ui-registry';
import { usePluginI18n } from '../i18n';

export interface ClearableCodeInputProps {
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  readonly className: string;
  readonly value: string;
  readonly disabled?: boolean;
  readonly placeholder: string;
  readonly ariaLabel: string;
  readonly ariaActiveDescendant?: string;
  readonly onChange: (value: string) => void;
  readonly onClear: () => void;
  readonly onKeyDown?: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => void;
}

export function ClearableCodeInput({
  inputRef,
  className,
  value,
  disabled = false,
  placeholder,
  ariaLabel,
  ariaActiveDescendant,
  onChange,
  onClear,
  onKeyDown,
}: ClearableCodeInputProps) {
  const { t } = usePluginI18n();
  return (
    <div className="ce-search-input-wrap">
      <HostTextarea
        ref={inputRef}
        rows={1}
        className={`${className} ce-input--multiline ce-input--clearable`}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={
          onKeyDown as
            | ((event: {
                key: string;
                metaKey: boolean;
                ctrlKey: boolean;
                shiftKey: boolean;
                altKey: boolean;
                preventDefault(): void;
              }) => void)
            | undefined
        }
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-activedescendant={ariaActiveDescendant}
        spellCheck={false}
      />
      {value && !disabled && (
        <HostTooltip content={t('search.clearQuery')}>
          <button
            type="button"
            className="ce-search-input-clear"
            aria-label={t('search.clearQuery')}
            onClick={onClear}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </HostTooltip>
      )}
    </div>
  );
}

export interface SearchFilterDrawerProps {
  readonly includePattern: string;
  readonly excludePattern: string;
  readonly onIncludeChange: (value: string) => void;
  readonly onExcludeChange: (value: string) => void;
}

export function SearchFilterDrawer({
  includePattern,
  excludePattern,
  onIncludeChange,
  onExcludeChange,
}: SearchFilterDrawerProps) {
  const { t } = usePluginI18n();
  return (
    <div className="ce-search-filters">
      <label className="ce-search-filter-field">
        <span className="ce-search-filter-label">{t('search.filesToInclude')}</span>
        <input
          type="text"
          className="ce-input ce-input--filter"
          value={includePattern}
          onChange={(e) => onIncludeChange(e.target.value)}
          placeholder={t('search.includePlaceholder')}
          spellCheck={false}
        />
      </label>
      <label className="ce-search-filter-field">
        <span className="ce-search-filter-label">{t('search.filesToExclude')}</span>
        <input
          type="text"
          className="ce-input ce-input--filter"
          value={excludePattern}
          onChange={(e) => onExcludeChange(e.target.value)}
          placeholder={t('search.excludePlaceholder')}
          spellCheck={false}
        />
      </label>
    </div>
  );
}

export interface TextSearchFlagsProps {
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly useRegex: boolean;
  readonly onToggleCase: () => void;
  readonly onToggleWholeWord: () => void;
  readonly onToggleRegex: () => void;
}

export function TextSearchFlags({
  caseSensitive,
  wholeWord,
  useRegex,
  onToggleCase,
  onToggleWholeWord,
  onToggleRegex,
}: TextSearchFlagsProps) {
  const { t } = usePluginI18n();
  return (
    <>
      <HostTooltip content={t('search.caseSensitive')}>
        <button
          type="button"
          className="ce-btn ce-btn-outline ce-search-flag-btn"
          data-active={caseSensitive}
          aria-pressed={caseSensitive}
          onClick={onToggleCase}
        >
          Aa
        </button>
      </HostTooltip>
      <HostTooltip content={t('search.wholeWord')}>
        <button
          type="button"
          className="ce-btn ce-btn-outline ce-search-flag-btn"
          data-active={wholeWord}
          aria-pressed={wholeWord}
          onClick={onToggleWholeWord}
        >
          <span className="ce-search-word-glyph">ab</span>
        </button>
      </HostTooltip>
      <HostTooltip content={t('search.regex')}>
        <button
          type="button"
          className="ce-btn ce-btn-outline ce-search-flag-btn"
          data-active={useRegex}
          aria-pressed={useRegex}
          onClick={onToggleRegex}
        >
          .*
        </button>
      </HostTooltip>
    </>
  );
}

export const MAX_SEARCH_TEXTAREA_HEIGHT = 96;

export function syncTextareaHeight(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, MAX_SEARCH_TEXTAREA_HEIGHT)}px`;
}
