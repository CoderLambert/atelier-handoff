/**
 * @file 显示 Git 阅读标签中的完整文件和来源。
 * @implementation 编排文本查询、预览/源码切换、文件内搜索、代码选区引用与工具栏操作，委托视口与搜索栏渲染内容。
 * @updated 2026-12-04T06:38:00Z
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Copy, Eye, Link2, Quote, RefreshCw, Search, WrapText } from 'lucide-react';
import '@atelier/markdown/style.css';
import '@components/preview/file.css';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitFileContent } from '@/use-query/git/use-git-file-content';
import { readGitCodeSelection, type QuoteGitCode } from '../code-selection';
import type { GitOpenFile } from '../open-file';
import { GitOpenInNvimButton, GitRevealFileButton } from './actions';
import {
  groupMatchesByLine,
  splitSourceLines,
  wrapMatchIndex,
  type GitReaderScroll,
} from './reader-helpers';
import { GitReaderSearchBar } from './reader-search-bar';
import { MarkdownPreviewViewport, SourceViewport } from './reader-viewports';
import { findLineMatches, isMarkdownPath } from './search';
import { AppTooltip } from '@components/ui/tooltip';

export type { GitReaderScroll } from './reader-helpers';

export function GitFileReader({
  projectId,
  file,
  position,
  onScroll,
  showToast,
  onQuoteCode,
  checkout,
}: {
  projectId: string;
  file: GitOpenFile;
  position?: GitReaderScroll;
  onScroll: (position: GitReaderScroll) => void;
  showToast: (message: string, type?: 'success' | 'error') => void;
  onQuoteCode?: QuoteGitCode;
  checkout?: string;
}) {
  const { t } = useUiTranslation('git');
  const { target, worktreeId, revealPath } = file;
  const content = useGitFileContent(projectId, target);
  const sourceLabel = t(`diff.source.${target.source}`);
  const revision = target.kind === 'history' ? target.commitOid : undefined;
  const code = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const [selection, setSelection] = useState<ReturnType<typeof readGitCodeSelection>>();

  const isMarkdown = isMarkdownPath(target.path);
  const [viewMode, setViewMode] = useState<'preview' | 'source'>(() =>
    isMarkdown && !file.initialLine ? 'preview' : 'source',
  );
  const [wordWrap, setWordWrap] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatch, setActiveMatch] = useState(0);
  const [previewMatchCount, setPreviewMatchCount] = useState(0);

  useEffect(() => {
    setViewMode(isMarkdownPath(target.path) && !file.initialLine ? 'preview' : 'source');
  }, [file.initialLine, target.path]);

  const effectiveQuery = searchOpen ? searchQuery : '';
  const sourceLines = useMemo(
    () => splitSourceLines(content.data?.text ?? ''),
    [content.data?.text],
  );

  const sourceMatches = useMemo(
    () =>
      viewMode === 'source' ? findLineMatches(sourceLines, effectiveQuery, caseSensitive) : [],
    [viewMode, sourceLines, effectiveQuery, caseSensitive],
  );

  const matchesByLine = useMemo(() => groupMatchesByLine(sourceMatches), [sourceMatches]);
  const totalMatches = viewMode === 'preview' ? previewMatchCount : sourceMatches.length;
  const safeActiveMatch = wrapMatchIndex(activeMatch, totalMatches);

  useEffect(() => {
    setActiveMatch(0);
  }, [effectiveQuery, caseSensitive, viewMode, target.path]);

  const openSearch = () => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  };

  const closeSearch = () => {
    setSearchOpen(false);
    requestAnimationFrame(() => {
      searchToggleRef.current?.focus();
    });
  };

  const stepMatch = (delta: number) => {
    if (totalMatches === 0) return;
    setActiveMatch((prev) => wrapMatchIndex(prev + delta, totalMatches));
  };

  const canQuote = Boolean(onQuoteCode) && viewMode === 'source';
  function quoteCode() {
    const excerpt = code.current && readGitCodeSelection(code.current, window.getSelection());
    if (!excerpt || !onQuoteCode) return;
    const { text, startLine, endLine } = excerpt;
    const result = onQuoteCode(
      {
        path: target.path,
        startLine,
        endLine,
        version: target.source,
        revision,
        checkout: revision ? undefined : checkout,
      },
      text,
    );
    if (result === 'added' || result === 'duplicate') {
      window.getSelection()?.removeAllRanges();
      setSelection(undefined);
      if (result === 'added') showToast(t('diff.quoteAdded'), 'success');
    } else {
      showToast(t(`diff.quoteError.${result}`), 'error');
    }
  }

  useEffect(() => {
    if (!canQuote) {
      setSelection(undefined);
      return;
    }
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setSelection(
          code.current ? readGitCodeSelection(code.current, window.getSelection()) : undefined,
        ),
      );
    };
    document.addEventListener('selectionchange', read);
    read();
    return () => {
      document.removeEventListener('selectionchange', read);
      cancelAnimationFrame(frame);
    };
  }, [canQuote, content.data?.text]);

  const copy = async (text: string, kind: 'file' | 'path') => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t(kind === 'path' ? 'diff.pathCopied' : 'diff.fileCopied'), 'success');
    } catch {
      showToast(t(kind === 'path' ? 'diff.pathCopyFailed' : 'diff.fileCopyFailed'), 'error');
    }
  };

  return (
    <div
      role="group"
      className="git-file-reader"
      onKeyDown={(event) => {
        if (
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.code === 'KeyF'
        ) {
          event.preventDefault();
          openSearch();
          return;
        }
        if (searchOpen && !event.defaultPrevented && event.key === 'Escape') {
          event.preventDefault();
          closeSearch();
          return;
        }
        if (
          !canQuote ||
          !selection ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.repeat ||
          !event.altKey ||
          !event.shiftKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.code !== 'KeyQ'
        )
          return;
        event.preventDefault();
        quoteCode();
      }}
    >
      <div className="git-reader-toolbar">
        <div className="git-reader-location">
          <AppTooltip content={revision ? sourceLabel + ' · ' + revision : sourceLabel} side="top">
            <span className="git-reader-version">
              {sourceLabel}
              {revision ? ' ' + revision.slice(0, 8) : ''}
            </span>
          </AppTooltip>
          <AppTooltip content={target.path} side="top">
            <span className="git-reader-path">{target.path}</span>
          </AppTooltip>
        </div>
        <div className="git-file-actions">
          {canQuote && selection ? (
            <AppTooltip content={t('diff.quoteCodeHint')} side="top">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onMouseDown={(event) => event.preventDefault()}
                aria-keyshortcuts="Alt+Shift+Q"

                onClick={quoteCode}
              >
                <Quote data-icon="inline-start" aria-hidden="true" />
                {t('diff.quoteCode')}
              </Button>
            </AppTooltip>
          ) : null}
          {isMarkdown ? (
            <div className="git-reader-mode-group" role="group" aria-label={t('diff.viewMode')}>
              <Button
                type="button"
                size="xs"
                variant={viewMode === 'preview' ? 'secondary' : 'ghost'}
                aria-pressed={viewMode === 'preview'}
                onClick={() => setViewMode('preview')}
              >
                <Eye data-icon="inline-start" aria-hidden="true" />
                {t('diff.previewMode')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant={viewMode === 'source' ? 'secondary' : 'ghost'}
                aria-pressed={viewMode === 'source'}
                onClick={() => setViewMode('source')}
              >
                <Code2 data-icon="inline-start" aria-hidden="true" />
                {t('diff.sourceMode')}
              </Button>
            </div>
          ) : null}
          {viewMode === 'source' ? (
            <AppTooltip content={t('diff.wordWrap')} side="top">
              <Button
                type="button"
                variant={wordWrap ? 'secondary' : 'ghost'}
                size="icon-xs"
                aria-pressed={wordWrap}

                aria-label={t('diff.wordWrap')}
                onClick={() => setWordWrap((current) => !current)}
              >
                <WrapText aria-hidden="true" />
              </Button>
            </AppTooltip>
          ) : null}
          <AppTooltip content={t('diff.searchFileHint')} side="top">
            <Button
              ref={searchToggleRef}
              type="button"
              variant={searchOpen ? 'secondary' : 'ghost'}
              size="icon-xs"
              aria-pressed={searchOpen}
              aria-keyshortcuts="Control+F Meta+F"

              aria-label={t('diff.searchFile')}
              onClick={() => (searchOpen ? closeSearch() : openSearch())}
            >
              <Search aria-hidden="true" />
            </Button>
          </AppTooltip>
          <AppTooltip content={t('diff.copyPath')} side="top">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"

              aria-label={t('diff.copyPath')}
              onClick={() => void copy(target.path, 'path')}
            >
              <Link2 aria-hidden="true" />
            </Button>
          </AppTooltip>
          <AppTooltip content={t('diff.copyFile')} side="top">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"

              aria-label={t('diff.copyFile')}
              disabled={!content.data}
              onClick={() => content.data && void copy(content.data.text, 'file')}
            >
              <Copy aria-hidden="true" />
            </Button>
          </AppTooltip>
          <AppTooltip content={t('diff.refreshFile')} side="top">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"

              aria-label={t('diff.refreshFile')}
              disabled={content.isFetching}
              onClick={() => void content.refetch()}
            >
              <RefreshCw aria-hidden="true" />
            </Button>
          </AppTooltip>
          <GitOpenInNvimButton projectId={projectId} path={revealPath} onOpenFailed={showToast} />
          <GitRevealFileButton
            projectId={projectId}
            worktreeId={worktreeId}
            path={revealPath}
            onRevealFailed={showToast}
          />
        </div>
      </div>
      {searchOpen ? (
        <GitReaderSearchBar
          inputRef={searchInputRef}
          searchQuery={searchQuery}
          effectiveQuery={effectiveQuery}
          caseSensitive={caseSensitive}
          totalMatches={totalMatches}
          activeMatchIndex={safeActiveMatch}
          onSearchQueryChange={setSearchQuery}
          onToggleCaseSensitive={() => setCaseSensitive((current) => !current)}
          onStepMatch={stepMatch}
          onClose={closeSearch}
        />
      ) : null}
      {content.error ? (
        <div role="alert" className="git-feedback">
          <p>{translateError(content.error, t('diff.fullFileFailed'))}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void content.refetch()}>
            {t('board.retry')}
          </Button>
        </div>
      ) : !content.data ? (
        <p role="status" className="git-feedback">
          {t('board.loading')}
        </p>
      ) : content.data.text === '' ? (
        <p className="git-feedback">{t('diff.emptyFile')}</p>
      ) : viewMode === 'preview' ? (
        <MarkdownPreviewViewport
          text={content.data.text}
          position={position}
          onScroll={onScroll}
          searchQuery={effectiveQuery}
          caseSensitive={caseSensitive}
          activeMatchIndex={safeActiveMatch}
          onMatchCountChange={setPreviewMatchCount}
        />
      ) : (
        <SourceViewport
          path={target.path}
          lines={sourceLines}
          position={position}
          onScroll={onScroll}
          code={code}
          wordWrap={wordWrap}
          matchesByLine={matchesByLine}
          activeMatchIndex={safeActiveMatch}
          searchActive={Boolean(effectiveQuery)}
          initialLine={file.initialLine}
          initialLineSeq={file.initialLineSeq}
        />
      )}
    </div>
  );
}
