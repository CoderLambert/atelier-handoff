/**
 * @file 封装提交详情面板的键盘导航快捷键分发与监听 hook。
 * @implementation 导出纯函数 dispatchCommitDetailShortcut（便于无 DOM 单元测试）与 useCommitDetailShortcuts hook，统一复用 IME 与可编辑元素守卫，支持 /、[、J/K、V、W、S、F、Esc。
 * @updated 2026-12-29T20:40:00-06:00
 */
import { useMemo, type RefObject } from 'react';
import {
  isImeComposingKeyEvent,
  shouldIgnoreLocalShortcut,
  useKeyScope,
  type KeyScopeEventLike,
} from '@features/shortcuts';
import type { CommitFileTreeEntry } from './commit-file-tree-model';

export interface CommitDetailShortcutEvent {
  readonly key: string;
  readonly keyCode?: number;
  readonly isComposing?: boolean;
  readonly repeat?: boolean;
  readonly defaultPrevented?: boolean;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly target:
    | EventTarget
    | { readonly tagName?: string; readonly isContentEditable?: boolean }
    | null;
  preventDefault(): void;
  stopPropagation(): void;
}

export interface CommitDetailShortcutContext {
  readonly fileCount: number;
  readonly orderedFiles: readonly CommitFileTreeEntry[];
  readonly activeFileKey: string | null;
  readonly filterInput: EventTarget | null;
  readonly isFullscreen?: boolean;
  readonly onClose: () => void;
  readonly onExitFullscreen?: () => void;
  readonly onToggleFullscreen?: () => void;
  readonly onFocusFilter: () => void;
  readonly onToggleTree: () => void;
  readonly onSelectFile: (entry: CommitFileTreeEntry) => void;
  readonly onToggleViewed: (key: string) => void;
  readonly onToggleIgnoreWhitespace?: () => void;
  readonly onToggleSplit?: () => void;
}

export type CommitDetailShortcutAction =
  | 'close'
  | 'exitFullscreen'
  | 'toggleFullscreen'
  | 'focusFilter'
  | 'toggleTree'
  | 'selectFile'
  | 'toggleViewed'
  | 'toggleWhitespace'
  | 'toggleSplit'
  | 'none';

export function dispatchCommitDetailShortcut(
  event: CommitDetailShortcutEvent,
  context: CommitDetailShortcutContext,
): CommitDetailShortcutAction {
  if (event.key === 'Escape' && !event.defaultPrevented && !isImeComposingKeyEvent(event)) {
    if (event.target === context.filterInput) return 'none';
    event.stopPropagation();
    if (context.isFullscreen && context.onExitFullscreen) {
      context.onExitFullscreen();
      return 'exitFullscreen';
    }
    context.onClose();
    return 'close';
  }

  if (shouldIgnoreLocalShortcut(event)) return 'none';
  if (event.metaKey || event.ctrlKey || event.altKey) return 'none';

  if (event.key === '/') {
    if (context.fileCount === 0) return 'none';
    event.preventDefault();
    context.onFocusFilter();
    return 'focusFilter';
  }

  if (event.key === '[') {
    if (context.fileCount === 0) return 'none';
    event.preventDefault();
    context.onToggleTree();
    return 'toggleTree';
  }

  const lowerKey = event.key.toLowerCase();
  if (lowerKey === 'f' && context.onToggleFullscreen) {
    event.preventDefault();
    context.onToggleFullscreen();
    return 'toggleFullscreen';
  }

  if (lowerKey === 'j' || lowerKey === 'k') {
    const { orderedFiles, activeFileKey } = context;
    if (orderedFiles.length === 0) return 'none';
    event.preventDefault();
    const currentIndex = orderedFiles.findIndex((item) => item.key === activeFileKey);
    const delta = lowerKey === 'j' ? 1 : -1;
    const nextIndex =
      currentIndex < 0
        ? delta === 1
          ? 0
          : orderedFiles.length - 1
        : (currentIndex + delta + orderedFiles.length) % orderedFiles.length;
    const nextEntry = orderedFiles[nextIndex];
    if (!nextEntry) return 'none';
    context.onSelectFile(nextEntry);
    return 'selectFile';
  }

  if (lowerKey === 'v' && context.activeFileKey) {
    event.preventDefault();
    context.onToggleViewed(context.activeFileKey);
    return 'toggleViewed';
  }

  if (lowerKey === 'w' && context.onToggleIgnoreWhitespace) {
    event.preventDefault();
    context.onToggleIgnoreWhitespace();
    return 'toggleWhitespace';
  }

  if (lowerKey === 's' && context.onToggleSplit) {
    event.preventDefault();
    context.onToggleSplit();
    return 'toggleSplit';
  }

  return 'none';
}

export interface UseCommitDetailShortcutsOptions {
  readonly paneRef: RefObject<HTMLDivElement | null>;
  readonly filterInputRef: RefObject<HTMLInputElement | null>;
  readonly fileCount: number;
  readonly orderedFiles: readonly CommitFileTreeEntry[];
  readonly activeFileKey: string | null;
  readonly isFullscreen?: boolean;
  readonly onClose: () => void;
  readonly onExitFullscreen?: () => void;
  readonly onToggleFullscreen?: () => void;
  readonly onOpenTree: () => void;
  readonly onToggleTree: () => void;
  readonly onSelectFile: (entry: CommitFileTreeEntry) => void;
  readonly onToggleViewed: (key: string) => void;
  readonly onToggleIgnoreWhitespace?: () => void;
  readonly onToggleSplit?: () => void;
}

const COMMIT_DETAIL_SCOPE_PRIORITY = 40;

export function useCommitDetailShortcuts({
  paneRef,
  filterInputRef,
  fileCount,
  orderedFiles,
  activeFileKey,
  isFullscreen,
  onClose,
  onExitFullscreen,
  onToggleFullscreen,
  onOpenTree,
  onToggleTree,
  onSelectFile,
  onToggleViewed,
  onToggleIgnoreWhitespace,
  onToggleSplit,
}: UseCommitDetailShortcutsOptions): void {
  const bindings = useMemo(() => {
    const dispatch = (event: KeyScopeEventLike): boolean =>
      dispatchCommitDetailShortcut(event, {
        fileCount,
        orderedFiles,
        activeFileKey,
        filterInput: filterInputRef.current,
        isFullscreen,
        onClose,
        onExitFullscreen,
        onToggleFullscreen,
        onFocusFilter: () => {
          onOpenTree();
          window.requestAnimationFrame(() => {
            filterInputRef.current?.focus();
          });
        },
        onToggleTree,
        onSelectFile,
        onToggleViewed,
        onToggleIgnoreWhitespace,
        onToggleSplit,
      }) !== 'none';

    return {
      Escape: dispatch,
      '/': dispatch,
      '[': dispatch,
      f: dispatch,
      F: dispatch,
      j: dispatch,
      J: dispatch,
      k: dispatch,
      K: dispatch,
      v: dispatch,
      V: dispatch,
      w: dispatch,
      W: dispatch,
      s: dispatch,
      S: dispatch,
    };
  }, [
    activeFileKey,
    fileCount,
    filterInputRef,
    isFullscreen,
    onClose,
    onExitFullscreen,
    onOpenTree,
    onSelectFile,
    onToggleFullscreen,
    onToggleIgnoreWhitespace,
    onToggleSplit,
    onToggleTree,
    onToggleViewed,
    orderedFiles,
  ]);

  useKeyScope({
    id: 'git.commit-detail',
    priority: COMMIT_DETAIL_SCOPE_PRIORITY,
    when: (event) => {
      const node = paneRef.current;
      if (!node) return false;
      const scopeRoot = node.closest<HTMLElement>('.git-history-detail-pane') ?? node;
      return event.target instanceof Node && scopeRoot.contains(event.target);
    },
    bindings,
  });
}
