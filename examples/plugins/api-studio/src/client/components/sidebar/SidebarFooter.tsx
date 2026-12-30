/**
 * @file 侧栏底部「集合 | Schema | 历史」分段切换器组件。
 * @implementation 提供符合 ARIA tablist 规范的键盘左右/Home/End 导航与当前 Collection 的 Schema 数量角标展示。
 * @updated 2026-12-27T05:03:00-06:00
 */
import React from 'react';
import { Box, Clock, Layers } from 'lucide-react';
import type { StudioMessageKey } from '../../i18n.js';

export type SidebarViewMode = 'collections' | 'schemas' | 'history';

const SIDEBAR_MODES: ReadonlyArray<SidebarViewMode> = ['collections', 'schemas', 'history'];

export interface SidebarFooterProps {
  sidebarMode: SidebarViewMode;
  schemaCount: number;
  t: (key: StudioMessageKey) => string;
  onSelectMode: (mode: SidebarViewMode) => void;
}

export function SidebarFooter({
  sidebarMode,
  schemaCount,
  t,
  onSelectMode,
}: SidebarFooterProps): React.ReactElement {
  return (
    <div className="as-sidebar-footer">
      <div
        className="as-segmented"
        role="tablist"
        aria-label="Sidebar View"
        onKeyDown={(e) => {
          if (
            e.key === 'ArrowRight' ||
            e.key === 'ArrowLeft' ||
            e.key === 'Home' ||
            e.key === 'End'
          ) {
            e.preventDefault();
            const curIdx = SIDEBAR_MODES.indexOf(sidebarMode);
            const nextIdx =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? SIDEBAR_MODES.length - 1
                  : e.key === 'ArrowRight'
                    ? (curIdx + 1) % SIDEBAR_MODES.length
                    : (curIdx - 1 + SIDEBAR_MODES.length) % SIDEBAR_MODES.length;
            const nextMode = SIDEBAR_MODES[nextIdx];
            if (!nextMode) return;
            onSelectMode(nextMode);
            const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            tabs[nextIdx]?.focus();
          }
        }}
      >
        <button
          type="button"
          role="tab"
          tabIndex={sidebarMode === 'collections' ? 0 : -1}
          aria-selected={sidebarMode === 'collections'}
          className="as-segmented-btn"
          data-active={sidebarMode === 'collections'}
          onClick={() => onSelectMode('collections')}
        >
          <Layers size={11} aria-hidden="true" />
          <span>{t('collections')}</span>
        </button>
        <button
          type="button"
          role="tab"
          tabIndex={sidebarMode === 'schemas' ? 0 : -1}
          aria-selected={sidebarMode === 'schemas'}
          className="as-segmented-btn"
          data-active={sidebarMode === 'schemas'}
          onClick={() => onSelectMode('schemas')}
        >
          <Box size={11} aria-hidden="true" />
          <span>
            {t('sidebarSchemasTab')}
            {schemaCount > 0 ? ` (${schemaCount})` : ''}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          tabIndex={sidebarMode === 'history' ? 0 : -1}
          aria-selected={sidebarMode === 'history'}
          className="as-segmented-btn"
          data-active={sidebarMode === 'history'}
          onClick={() => onSelectMode('history')}
        >
          <Clock size={11} aria-hidden="true" />
          <span>{t('history')}</span>
        </button>
      </div>
    </div>
  );
}
