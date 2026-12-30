/**
 * @file OutlinePanel 的符号过滤输入框与“仅看结构”开关工具条。
 * @implementation 从 OutlinePanel.tsx 拆分过滤输入框壳体、清除按钮与结构过滤开关，保持 aria-activedescendant 与 Tooltip 一致。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import { Search, X } from 'lucide-react';
import { HostTooltip } from '../host-ui-registry';
import type { PluginMessageKey } from '../i18n';

export interface OutlineFilterBarProps {
  readonly filterInputRef: RefObject<HTMLInputElement | null>;
  readonly filter: string;
  readonly structureOnly: boolean;
  readonly safeActiveIndex: number;
  readonly onFilterChange: (value: string) => void;
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  readonly onToggleStructureOnly: () => void;
  readonly t: (key: PluginMessageKey) => string;
}

export function OutlineFilterBar({
  filterInputRef,
  filter,
  structureOnly,
  safeActiveIndex,
  onFilterChange,
  onKeyDown,
  onToggleStructureOnly,
  t,
}: OutlineFilterBarProps) {
  return (
    <div className="ce-outline-filter-wrap">
      <div className="ce-outline-filter-shell">
        <Search size={12} className="ce-outline-filter-icon" aria-hidden="true" />
        <input
          ref={filterInputRef}
          type="text"
          className="ce-outline-filter"
          value={filter}
          onChange={(e) => onFilterChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('outline.filterPlaceholder')}
          aria-label={t('outline.filterAria')}
          aria-activedescendant={
            safeActiveIndex >= 0 ? `ce-outline-opt-${safeActiveIndex}` : undefined
          }
          spellCheck={false}
        />
        {filter.length > 0 && (
          <HostTooltip content={t('outline.clearFilter')}>
            <button
              type="button"
              className="ce-outline-filter-clear"
              aria-label={t('outline.clearFilter')}
              onClick={() => {
                onFilterChange('');
                filterInputRef.current?.focus();
              }}
            >
              <X size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
        )}
        <HostTooltip
          content={structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')}
        >
          <button
            type="button"
            role="switch"
            aria-checked={structureOnly}
            className="ce-outline-structure-switch"
            data-checked={structureOnly ? 'true' : 'false'}
            aria-label={structureOnly ? t('outline.showAllSymbols') : t('outline.structureOnly')}
            onClick={onToggleStructureOnly}
          >
            <span className="ce-outline-structure-thumb" aria-hidden="true" />
          </button>
        </HostTooltip>
      </div>
    </div>
  );
}
