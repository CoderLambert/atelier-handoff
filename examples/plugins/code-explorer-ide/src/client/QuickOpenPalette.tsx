/**
 * @file Code Explorer IDE 顶栏 Quick Open（⌘P）触发器与模糊文件跳转弹框。
 * @implementation 挂载于宿主通用 ide-header-actions 槽位，支持 Cmd/Ctrl+P 快捷键与命令面板唤起、Portal 模态框、全键盘导航、path:line[:col] 跳转，以及已打开/Pinned/Git 变更优先排序。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import { FileCode, Pin, Search, X } from 'lucide-react';
import { usePluginI18n } from './i18n';
import { isGoToLineShortcut } from './keyboard-navigation';
import { extractDocumentSymbols, type OutlineSymbolKind } from './outline-utils';
import {
  parseQuickOpenQuery,
  rankQuickOpenCandidates,
  rankQuickOpenSymbols,
  splitHighlightSegments,
  type QuickOpenScoredItem,
  type QuickOpenSymbolItem,
} from './quick-open-utils';
import {
  PLUGIN_ID,
  type CodeExplorerActions,
  type GitStatusFile,
  type GitStatusResponse,
  type ListAllFilesResponse,
} from './types';
import { HostTooltip } from './host-ui-registry';
export interface QuickOpenPaletteProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}
interface WorkspaceIndexCacheEntry {
  readonly files: readonly string[];
  readonly truncated: boolean;
}
const workspaceIndexCache = new Map<string, WorkspaceIndexCacheEntry>();
const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/iu.test(navigator.platform || '');
const SYMBOL_KIND_BADGE: Record<OutlineSymbolKind, string> = {
  function: 'fn',
  class: 'cls',
  interface: 'iface',
  type: 'type',
  enum: 'enum',
  method: 'mtd',
  const: 'const',
  heading: 'H',
  property: 'prop',
};

function isWorkbenchVisibleInDom(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector('[data-workbench-shell="true"][data-workbench-visible="true"]'),
  );
}

function renderHighlighted(text: string, indices: readonly number[]) {
  const segments = splitHighlightSegments(text, indices);
  return segments.map((seg, i) =>
    seg.hit ? (
      <mark key={i} className="ce-qo-hit">
        {seg.text}
      </mark>
    ) : (
      <span key={i}>{seg.text}</span>
    ),
  );
}

export function QuickOpenPalette({ projectId, sdk, actions }: QuickOpenPaletteProps) {
  const { t } = usePluginI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<readonly string[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [gitMap, setGitMap] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [activeIndex, setActiveIndex] = useState(0);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const fetchGenRef = useRef(0);
  const prevProjectRef = useRef<string | null>(projectId);

  const editorTabs = actions.useEditorTabs(projectId);
  const [pinnedPaths] = actions.usePinnedFiles(projectId);

  // Reset cached list and close cleanly whenever project changes (prevent stuck loading state).
  useEffect(() => {
    if (prevProjectRef.current === projectId) return;
    prevProjectRef.current = projectId;
    fetchGenRef.current += 1;
    setOpen(false);
    setLoading(false);
    setFiles([]);
    setTruncated(false);
    setGitMap(new Map());
    setError('');
    setQuery('');
    setActiveIndex(0);
  }, [projectId]);

  const loadWorkspaceIndex = useCallback(async () => {
    const gen = ++fetchGenRef.current;
    const cached = projectId ? workspaceIndexCache.get(projectId) : undefined;
    if (cached) {
      setFiles([...cached.files]);
      setTruncated(cached.truncated);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');

    // Fetch git status independently so it never delays displaying workspace files.
    void sdk.worker
      .call<GitStatusResponse>('git.status', {}, { projectId })
      .then((gitRes) => {
        if (gen !== fetchGenRef.current) return;
        const nextGit = new Map<string, string>();
        if (Array.isArray(gitRes?.files)) {
          for (const entry of gitRes.files as readonly GitStatusFile[]) {
            const p = String(entry?.path || '').trim();
            const st = String(entry?.workingTreeStatus || entry?.indexStatus || '').trim();
            if (p && st) nextGit.set(p, st);
          }
        }
        setGitMap(nextGit);
      })
      .catch(() => undefined);

    try {
      const filesRes = await sdk.worker.call<ListAllFilesResponse>(
        'fs.listAllFiles',
        { maxFiles: 5000 },
        { projectId },
      );
      if (gen !== fetchGenRef.current) return;
      const nextFiles = Array.isArray(filesRes?.files) ? filesRes.files : [];
      const nextTruncated = Boolean(filesRes?.truncated);
      setFiles(nextFiles);
      setTruncated(nextTruncated);
      if (projectId) {
        workspaceIndexCache.delete(projectId);
        workspaceIndexCache.set(projectId, { files: nextFiles, truncated: nextTruncated });
        if (workspaceIndexCache.size > 16) {
          const oldestKey = workspaceIndexCache.keys().next().value;
          if (oldestKey !== undefined) workspaceIndexCache.delete(oldestKey);
        }
      }
    } catch (err) {
      if (gen !== fetchGenRef.current) return;
      if (!cached) {
        setError(err instanceof Error ? err.message : t('quickOpen.listFilesFailed'));
      }
    } finally {
      if (gen === fetchGenRef.current) setLoading(false);
    }
  }, [projectId, sdk, t]);

  const openPalette = useCallback(
    (initialQuery = '') => {
      setOpen(true);
      setQuery(initialQuery);
      setActiveIndex(0);
      void loadWorkspaceIndex();
    },
    [loadWorkspaceIndex],
  );

  const closePalette = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      queueMicrotask(() => triggerRef.current?.focus());
    }
  }, []);

  // Subscribe to plugin command trigger (e.g. Command Palette -> Code Explorer: Quick Open File).
  useEffect(() => {
    return actions.subscribeQuickOpen(() => {
      openPalette();
    });
  }, [actions, openPalette]);

  // Global Cmd/Ctrl+P listener scoped strictly to visible fullscreen workbench mode.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'p'
      ) {
        if (!isWorkbenchVisibleInDom()) return;
        event.preventDefault();
        event.stopPropagation();
        if (open) {
          closePalette(true);
        } else {
          openPalette('');
        }
        return;
      }
      if (isGoToLineShortcut(event)) {
        if (!isWorkbenchVisibleInDom()) return;
        event.preventDefault();
        event.stopPropagation();
        openPalette(':');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [closePalette, open, openPalette]);

  // Focus input when palette opens.
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      if (el.value === ':' || el.value === '@') {
        el.setSelectionRange(el.value.length, el.value.length);
      } else {
        el.select();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  const openPaths = useMemo(
    () => editorTabs.state.tabs.map((tab) => tab.path),
    [editorTabs.state.tabs],
  );

  const dirtyPaths = useMemo(() => {
    const set = new Set<string>();
    for (const tab of editorTabs.state.tabs) {
      if (tab.isDirty) set.add(tab.path);
    }
    return set;
  }, [editorTabs.state.tabs]);

  const parsedQuery = useMemo(() => parseQuickOpenQuery(query), [query]);
  const isSymbolMode = parsedQuery.symbolQuery !== undefined;
  const isLinePromptOnly = !isSymbolMode && query.trim() === ':';

  const activeTab = useMemo(
    () => editorTabs.state.tabs.find((tab) => tab.path === editorTabs.state.activePath) ?? null,
    [editorTabs.state.activePath, editorTabs.state.tabs],
  );

  const activeSymbols = useMemo(() => {
    if (!isSymbolMode || !activeTab) return [];
    return extractDocumentSymbols(activeTab.draftContent || activeTab.savedContent, activeTab.path);
  }, [activeTab, isSymbolMode]);

  const symbolItems = useMemo(
    () =>
      isSymbolMode ? rankQuickOpenSymbols(activeSymbols, parsedQuery.symbolQuery ?? '', 100) : [],
    [activeSymbols, isSymbolMode, parsedQuery.symbolQuery],
  );

  const items = useMemo(
    () =>
      isSymbolMode || isLinePromptOnly
        ? []
        : rankQuickOpenCandidates({
            files,
            openPaths,
            activePath: editorTabs.state.activePath,
            dirtyPaths,
            pinnedPaths,
            gitStatusByPath: gitMap,
            query,
            limit: 60,
          }),
    [
      isSymbolMode,
      isLinePromptOnly,
      files,
      openPaths,
      editorTabs.state.activePath,
      dirtyPaths,
      pinnedPaths,
      gitMap,
      query,
    ],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const resultCount = isSymbolMode ? symbolItems.length : items.length;
  const safeActiveIndex = resultCount > 0 ? Math.min(activeIndex, resultCount - 1) : 0;

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>('[data-selected="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const handleSelectItem = useCallback(
    (item: QuickOpenScoredItem) => {
      actions.openFileSurface(item.path, parsedQuery.line, parsedQuery.column, projectId);
      closePalette(false);
    },
    [actions, closePalette, parsedQuery.column, parsedQuery.line, projectId],
  );

  const handleSelectSymbol = useCallback(
    (item: QuickOpenSymbolItem) => {
      if (!activeTab) return;
      actions.openFileSurface(activeTab.path, item.symbol.line, item.symbol.column, projectId);
      closePalette(false);
    },
    [actions, activeTab, closePalette, projectId],
  );

  const handleConfirm = useCallback(() => {
    if (isSymbolMode) {
      const targetSym = symbolItems[safeActiveIndex] ?? symbolItems[0];
      if (targetSym) handleSelectSymbol(targetSym);
      return;
    }
    // Support `:line` / `:line:col` jump directly in active file when file query is empty.
    if (!parsedQuery.fileQuery && parsedQuery.line && editorTabs.state.activePath) {
      actions.openFileSurface(
        editorTabs.state.activePath,
        parsedQuery.line,
        parsedQuery.column,
        projectId,
      );
      closePalette(false);
      return;
    }
    const target = items[safeActiveIndex] ?? items[0];
    if (target) {
      handleSelectItem(target);
    }
  }, [
    actions,
    safeActiveIndex,
    closePalette,
    editorTabs.state.activePath,
    handleSelectItem,
    handleSelectSymbol,
    isSymbolMode,
    items,
    parsedQuery.column,
    parsedQuery.fileQuery,
    parsedQuery.line,
    projectId,
    symbolItems,
  ]);

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      const focusable = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!active || active === first || !event.currentTarget.contains(active)) {
          event.preventDefault();
          last?.focus();
        }
      } else if (!active || active === last || !event.currentTarget.contains(active)) {
        event.preventDefault();
        first?.focus();
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePalette(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (resultCount > 0) setActiveIndex((safeActiveIndex + 1) % resultCount);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (resultCount > 0) setActiveIndex((safeActiveIndex - 1 + resultCount) % resultCount);
      return;
    }
    if (event.key === 'Home') {
      if (resultCount > 0) {
        event.preventDefault();
        setActiveIndex(0);
      }
      return;
    }
    if (event.key === 'End') {
      if (resultCount > 0) {
        event.preventDefault();
        setActiveIndex(resultCount - 1);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      handleConfirm();
    }
  };

  const shortcutLabel = IS_MAC ? '⌘P' : 'Ctrl+P';

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-qo-anchor">
      <HostTooltip content={`${t('quickOpen.title')} (${shortcutLabel})`}>
        <button
          ref={triggerRef}
          type="button"
          className="ce-qo-trigger"
          onClick={() => openPalette('')}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <Search size={12} aria-hidden="true" />
          <span className="ce-qo-trigger-label">{t('quickOpen.trigger')}</span>
          <kbd className="ce-qo-kbd">{shortcutLabel}</kbd>
        </button>
      </HostTooltip>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-plugin-id={PLUGIN_ID}
            role="presentation"
            className="ce-qo-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closePalette(true);
            }}
          >
            <div
              className="ce-qo-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={t('quickOpen.title')}
              onKeyDown={handleDialogKeyDown}
            >
              <div className="ce-qo-input-wrap">
                <Search size={14} className="ce-qo-input-icon" aria-hidden="true" />
                <input
                  ref={inputRef}
                  type="text"
                  className="ce-qo-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('quickOpen.placeholder')}
                  role="combobox"
                  aria-expanded={open}
                  aria-autocomplete="list"
                  aria-label={t('quickOpen.title')}
                  aria-controls="ce-qo-listbox"
                  aria-activedescendant={
                    resultCount > 0 ? `ce-qo-opt-${safeActiveIndex}` : undefined
                  }
                  spellCheck={false}
                />
                {query && (
                  <HostTooltip content={t('quickOpen.clearQuery')}>
                    <button
                      type="button"
                      className="ce-icon-btn ce-icon-btn--sm"
                      onClick={() => {
                        setQuery('');
                        inputRef.current?.focus();
                      }}
                      aria-label={t('quickOpen.clearQuery')}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                )}
              </div>

              {error ? (
                <div className="ce-qo-status ce-qo-status--error" role="alert">
                  {error}
                </div>
              ) : (
                <div
                  ref={listRef}
                  id="ce-qo-listbox"
                  className="ce-qo-list"
                  role="listbox"
                  aria-label="Matching files"
                >
                  {isSymbolMode ? (
                    !activeTab ? (
                      <div className="ce-qo-empty" role="status">
                        {t('quickOpen.symbolsNoFile')}
                      </div>
                    ) : symbolItems.length === 0 ? (
                      <div className="ce-qo-empty" role="status">
                        {t('quickOpen.symbolsEmpty')}
                      </div>
                    ) : (
                      symbolItems.map((symItem, idx) => {
                        const selected = idx === safeActiveIndex;
                        return (
                          <button
                            key={`${symItem.symbol.kind}:${symItem.symbol.name}:${symItem.symbol.line}`}
                            id={`ce-qo-opt-${idx}`}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            data-selected={selected ? 'true' : undefined}
                            className="ce-qo-item"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={() => handleSelectSymbol(symItem)}
                          >
                            <span className="ce-qo-sym-kind" data-kind={symItem.symbol.kind}>
                              {SYMBOL_KIND_BADGE[symItem.symbol.kind]}
                            </span>
                            <span className="ce-qo-item-main">
                              <span className="ce-qo-item-name">
                                {renderHighlighted(symItem.symbol.name, symItem.matchedIndices)}
                              </span>
                            </span>
                            <span className="ce-qo-sym-line">:{symItem.symbol.line}</span>
                          </button>
                        );
                      })
                    )
                  ) : isLinePromptOnly && editorTabs.state.activePath ? (
                    <div className="ce-qo-empty" role="status">
                      {t('quickOpen.goToLinePrompt', { path: editorTabs.state.activePath })}
                    </div>
                  ) : loading && items.length === 0 ? (
                    <div className="ce-qo-empty" role="status">
                      {t('quickOpen.indexing')}
                    </div>
                  ) : items.length === 0 ? (
                    <div className="ce-qo-empty" role="status">
                      {parsedQuery.line && !parsedQuery.fileQuery && editorTabs.state.activePath
                        ? t('quickOpen.jumpActive', {
                            line: parsedQuery.line,
                            path: editorTabs.state.activePath,
                          })
                        : t('quickOpen.noMatches')}
                    </div>
                  ) : (
                    items.map((item, idx) => {
                      const selected = idx === safeActiveIndex;
                      return (
                        <button
                          key={item.path}
                          id={`ce-qo-opt-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          data-selected={selected ? 'true' : undefined}
                          className="ce-qo-item"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleSelectItem(item)}
                        >
                          <FileCode size={13} className="ce-qo-item-icon" aria-hidden="true" />
                          <span className="ce-qo-item-main">
                            <span className="ce-qo-item-name">
                              {renderHighlighted(item.basename, item.basenameMatchedIndices)}
                            </span>
                            {item.dirPath && (
                              <span className="ce-qo-item-dir">
                                {renderHighlighted(item.dirPath, item.dirMatchedIndices)}
                              </span>
                            )}
                          </span>
                          <span className="ce-qo-item-badges">
                            {item.isDirty && (
                              <span className="ce-pill ce-pill--dirty">
                                {t('quickOpen.unsaved')}
                              </span>
                            )}
                            {item.isOpen && !item.isDirty && (
                              <span className="ce-pill ce-pill--muted">{t('quickOpen.open')}</span>
                            )}
                            {item.isPinned && (
                              <Pin size={11} className="ce-qo-pin-icon" aria-label="Pinned" />
                            )}
                            {item.gitStatus && (
                              <span className="ce-qo-git-badge">{item.gitStatus}</span>
                            )}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              <div className="ce-qo-footer">
                <span>
                  {isSymbolMode
                    ? t('quickOpen.symbolsShown', { count: symbolItems.length })
                    : parsedQuery.line
                      ? t('quickOpen.jumpLine', {
                          line: `${parsedQuery.line}${parsedQuery.column ? `:${parsedQuery.column}` : ''}`,
                        })
                      : `${t('quickOpen.shown', { count: items.length })}${truncated ? t('quickOpen.capped') : ''}`}
                </span>
                <span className="ce-qo-footer-hints">
                  <kbd className="ce-qo-kbd">↑↓</kbd> {t('quickOpen.hintNav')} ·{' '}
                  <kbd className="ce-qo-kbd">↵</kbd> {t('quickOpen.hintOpen')} ·{' '}
                  <kbd className="ce-qo-kbd">Esc</kbd> {t('quickOpen.hintClose')}
                </span>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
