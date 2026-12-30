/**
 * @file 文件树侧边栏粘性头部组件：包含视图 Tab 切换、过滤输入框与工具栏按钮。
 * @implementation 遵循 WAI-ARIA tablist 键盘规范，支持新建文件/文件夹、定位当前文件、展开全部、折叠全部与刷新操作。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Crosshair,
  FilePlus2,
  FolderPlus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { PluginMessageKey } from '../i18n';
import type { SidebarTab } from './types';
import { HostTooltip } from '../host-ui-registry';

export interface FileTreeHeaderProps {
  readonly tab: SidebarTab;
  readonly setTab: (next: SidebarTab) => void;
  readonly pinnedCount: number;
  readonly filter: string;
  readonly setFilter: (next: string) => void;
  readonly selectedCount: number;
  readonly activeFilePath: string | null;
  readonly expandingAll?: boolean;
  readonly onOpenSearch: () => void;
  readonly onClearSelection: () => void;
  readonly onCreateFile: () => void;
  readonly onCreateFolder: () => void;
  readonly onRevealActive: () => void;
  readonly onExpandAll: () => void;
  readonly onCollapseAll: () => void;
  readonly onRefreshAll: () => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function FileTreeHeader({
  tab,
  setTab,
  pinnedCount,
  filter,
  setFilter,
  selectedCount,
  activeFilePath,
  expandingAll = false,
  onOpenSearch,
  onClearSelection,
  onCreateFile,
  onCreateFolder,
  onRevealActive,
  onExpandAll,
  onCollapseAll,
  onRefreshAll,
  t,
}: FileTreeHeaderProps) {
  const localTabRefs = useRef<Record<SidebarTab, HTMLButtonElement | null>>({
    files: null,
    pinned: null,
  });
  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const order: readonly SidebarTab[] = ['files', 'pinned'];
    const idx = order.indexOf(tab);
    let nextTab: SidebarTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      nextTab = order[(idx + 1) % order.length] ?? 'files';
    } else if (event.key === 'Home') {
      nextTab = 'files';
    } else if (event.key === 'End') {
      nextTab = 'pinned';
    }
    if (nextTab) {
      event.preventDefault();
      setTab(nextTab);
      localTabRefs.current[nextTab]?.focus();
    }
  };

  return (
    <div className="ce-sidebar-sticky">
      <div className="ce-sidebar-bar">
        <div
          className="ce-tabs"
          role="tablist"
          aria-label="Explorer views"
          onKeyDown={handleTabKeyDown}
        >
          <button
            ref={(el) => {
              localTabRefs.current.files = el;
            }}
            type="button"
            role="tab"
            aria-selected={tab === 'files'}
            tabIndex={tab === 'files' ? 0 : -1}
            className="ce-btn"
            data-active={tab === 'files'}
            onClick={() => setTab('files')}
          >
            {t('explorer.tabFiles')}
          </button>
          <button
            ref={(el) => {
              localTabRefs.current.pinned = el;
            }}
            type="button"
            role="tab"
            aria-selected={tab === 'pinned'}
            tabIndex={tab === 'pinned' ? 0 : -1}
            className="ce-btn"
            data-active={tab === 'pinned'}
            onClick={() => setTab('pinned')}
          >
            {t('explorer.tabPinned')}
            {pinnedCount > 0 && <span className="ce-tab-count">{pinnedCount}</span>}
          </button>
        </div>
        <div className="ce-sidebar-actions">
          <HostTooltip content="Search in workspace">
            <button
              type="button"
              className="ce-icon-btn"
              aria-label="Search in workspace"
              onClick={onOpenSearch}
            >
              <Search size={13} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>
      </div>

      <div className="ce-filter-wrap">
        <Search size={12} className="ce-filter-icon" aria-hidden="true" />
        <input
          type="text"
          className={
            filter
              ? 'ce-input ce-input--with-icon ce-input--clearable'
              : 'ce-input ce-input--with-icon'
          }
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('explorer.filterPlaceholder')}
          aria-label={t('explorer.filterAria')}
          spellCheck={false}
          autoComplete="off"
        />
        {filter && (
          <HostTooltip content="Clear filter">
            <button
              type="button"
              className="ce-icon-btn ce-icon-btn--sm ce-filter-clear"
              onClick={() => setFilter('')}
              aria-label="Clear filter"
            >
              <X size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
        )}
      </div>

      {tab === 'files' && (
        <div className="ce-section-header">
          <span className="ce-section-title">
            {t('explorer.sectionTitle')}
            {selectedCount > 1 && (
              <HostTooltip content={t('explorer.clearSelection')}>
                <button type="button" className="ce-selection-pill" onClick={onClearSelection}>
                  {t('explorer.selectedCount', { count: selectedCount })}
                </button>
              </HostTooltip>
            )}
          </span>
          <div className="ce-section-actions">
            <HostTooltip content={t('explorer.newFile')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                aria-label={t('explorer.newFile')}
                onClick={onCreateFile}
              >
                <FilePlus2 size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
            <HostTooltip content={t('explorer.newFolder')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                aria-label={t('explorer.newFolder')}
                onClick={onCreateFolder}
              >
                <FolderPlus size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
            <HostTooltip content={t('explorer.revealActive')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                aria-label={t('explorer.revealActive')}
                disabled={!activeFilePath}
                onClick={onRevealActive}
              >
                <Crosshair size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
            <HostTooltip content={t('explorer.expandAll')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                aria-label={t('explorer.expandAll')}
                aria-busy={expandingAll || undefined}
                disabled={expandingAll}
                onClick={onExpandAll}
              >
                <ChevronsUpDown size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
            <HostTooltip content={t('explorer.collapseAll')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                aria-label={t('explorer.collapseAll')}
                onClick={onCollapseAll}
              >
                <ChevronsDownUp size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
            <HostTooltip content={t('explorer.refreshTree')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                aria-label={t('explorer.refreshTree')}
                onClick={onRefreshAll}
              >
                <RefreshCw size={13} aria-hidden="true" />
              </button>
            </HostTooltip>
          </div>
        </div>
      )}
    </div>
  );
}
