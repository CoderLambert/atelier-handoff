/**
 * @file 专业 PDF 预览工具栏与全文搜索栏组件。
 * @implementation 提供侧边栏切换、页码跳转表单、缩放/适宽按钮，以及可折叠的跨页全文检索栏与匹配片段预览。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useUiTranslation } from '@/i18n';
import { Input } from '@components/ui/input';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  PanelLeft,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { FormEvent, RefObject } from 'react';
import type { PdfSearchMatch } from './pro-pdf-utils';
import { AppTooltip } from '@components/ui/tooltip';

export interface ProPdfToolbarProps {
  readonly fileName: string;
  readonly sidebarOpen: boolean;
  readonly onToggleSidebar: () => void;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly pageInput: string;
  readonly onPageInputChange: (value: string) => void;
  readonly onPageSubmit: (event: FormEvent) => void;
  readonly onGoToPage: (page: number) => void;
  readonly zoom: number;
  readonly onZoomOut: () => void;
  readonly onZoomIn: () => void;
  readonly onFitWidth: () => void;
  readonly searchOpen: boolean;
  readonly onToggleSearch: () => void;
}

export function ProPdfToolbar({
  fileName,
  sidebarOpen,
  onToggleSidebar,
  currentPage,
  totalPages,
  pageInput,
  onPageInputChange,
  onPageSubmit,
  onGoToPage,
  zoom,
  onZoomOut,
  onZoomIn,
  onFitWidth,
  searchOpen,
  onToggleSearch,
}: ProPdfToolbarProps) {
  const { t } = useUiTranslation('inspector');

  return (
    <div className="atelier-pro-pdf__toolbar" role="toolbar" aria-label={fileName}>
      <div className="atelier-pro-pdf__group">
        <AppTooltip content={t('preview.pdfSidebar')}>
          <button
            type="button"
            className="atelier-pro-btn"
            data-active={sidebarOpen ? 'true' : 'false'}
            onClick={onToggleSidebar}
            aria-label={t('preview.pdfSidebar')}
            aria-pressed={sidebarOpen}
          >
            <PanelLeft size={14} />
          </button>
        </AppTooltip>
        <span className="atelier-pro-divider" aria-hidden="true" />
        <AppTooltip content={t('common.previous')}>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => onGoToPage(currentPage - 1)}
            disabled={currentPage <= 1 || totalPages <= 0}
            aria-label={t('common.previous')}
          >
            <ChevronLeft size={14} />
          </button>
        </AppTooltip>
        <form className="atelier-pro-pdf__page-form" onSubmit={onPageSubmit}>
          <Input
            type="text"
            inputMode="numeric"
            className="atelier-pro-pdf__page-input"
            value={pageInput}
            onChange={(event) => onPageInputChange(event.target.value)}
            onBlur={onPageSubmit}
            aria-label={t('preview.pdfPageNumber')}
            disabled={totalPages <= 0}
          />
          <span className="atelier-pro-pdf__page-total">/ {totalPages || 0}</span>
        </form>
        <AppTooltip content={t('common.next')}>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => onGoToPage(currentPage + 1)}
            disabled={currentPage >= totalPages || totalPages <= 0}
            aria-label={t('common.next')}
          >
            <ChevronRight size={14} />
          </button>
        </AppTooltip>
      </div>

      <div className="atelier-pro-pdf__group">
        <AppTooltip content={t('preview.zoomOut')}>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={onZoomOut}
            aria-label={t('preview.zoomOut')}
          >
            <ZoomOut size={14} />
          </button>
        </AppTooltip>
        <span className="atelier-pro-image__zoom-readout">{Math.round(zoom * 100)}%</span>
        <AppTooltip content={t('preview.zoomIn')}>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={onZoomIn}
            aria-label={t('preview.zoomIn')}
          >
            <ZoomIn size={14} />
          </button>
        </AppTooltip>
        <AppTooltip content={t('preview.pdfFitWidth')}>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={onFitWidth}
            aria-label={t('preview.pdfFitWidth')}
          >
            <Maximize2 size={14} />
          </button>
        </AppTooltip>
        <span className="atelier-pro-divider" aria-hidden="true" />
        <AppTooltip content={t('preview.pdfSearch')}>
          <button
            type="button"
            className="atelier-pro-btn"
            data-active={searchOpen ? 'true' : 'false'}
            onClick={onToggleSearch}
            aria-label={t('preview.pdfSearch')}
            aria-pressed={searchOpen}
          >
            <Search size={14} />
          </button>
        </AppTooltip>
      </div>
    </div>
  );
}

export interface ProPdfSearchBarProps {
  readonly searchInputRef: RefObject<HTMLInputElement | null>;
  readonly searchQuery: string;
  readonly onSearchQueryChange: (query: string) => void;
  readonly searchIndexing: boolean;
  readonly matchCount: number;
  readonly activeMatchIndex: number;
  readonly activeMatch: PdfSearchMatch | null;
  readonly onStepMatch: (delta: number) => void;
  readonly onClose: () => void;
}

export function ProPdfSearchBar({
  searchInputRef,
  searchQuery,
  onSearchQueryChange,
  searchIndexing,
  matchCount,
  activeMatchIndex,
  activeMatch,
  onStepMatch,
  onClose,
}: ProPdfSearchBarProps) {
  const { t } = useUiTranslation('inspector');

  return (
    <div className="atelier-pro-pdf__searchbar">
      <Search size={13} className="atelier-pro-pdf__search-icon" aria-hidden="true" />
      <Input
        ref={searchInputRef}
        type="search"
        className="atelier-pro-pdf__search-input"
        value={searchQuery}
        onChange={(event) => onSearchQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onStepMatch(event.shiftKey ? -1 : 1);
          }
        }}
        placeholder={t('preview.pdfSearchPlaceholder')}
        aria-label={t('preview.pdfSearch')}
      />
      <span className="atelier-pro-pdf__search-status">
        {searchIndexing
          ? t('common.loading')
          : searchQuery.trim()
            ? matchCount > 0
              ? `${activeMatchIndex + 1} / ${matchCount}`
              : t('preview.pdfNoMatches')
            : ''}
      </span>
      <button
        type="button"
        className="atelier-pro-btn"
        onClick={() => onStepMatch(-1)}
        disabled={matchCount === 0}
        aria-label={t('common.previous')}
      >
        <ChevronLeft size={14} />
      </button>
      <button
        type="button"
        className="atelier-pro-btn"
        onClick={() => onStepMatch(1)}
        disabled={matchCount === 0}
        aria-label={t('common.next')}
      >
        <ChevronRight size={14} />
      </button>
      <button
        type="button"
        className="atelier-pro-btn"
        onClick={onClose}
        aria-label={t('artifact.closePreview')}
      >
        <X size={14} />
      </button>
      {activeMatch && (
        <AppTooltip content={activeMatch.snippet}>
          <div className="atelier-pro-pdf__search-snippet">
            {`#${activeMatch.pageNumber}: ${activeMatch.snippet}`}
          </div>
        </AppTooltip>
      )}
    </div>
  );
}
