/**
 * @file 维护代码片段工作台（Snippet Studio）的全局开关与初始种子状态（支持从编辑器选区或快捷动作唤起）。
 * @implementation 基于 useSyncExternalStore 的轻量外部状态容器，支持透传选区正文与反向提取的声明式自动导入列表，避免在工作区顶层堆砌模态框状态。
 * @updated 2026-12-30T05:20:00-08:00
 */
import { useSyncExternalStore } from 'react';
import type { SnippetImportSpec, SnippetPackSourceLayer } from '@shared/editor-extensions';

export interface SnippetStudioSeed {
  readonly projectId?: string | null;
  readonly initialLayer?: SnippetPackSourceLayer;
  readonly initialPackId?: string;
  readonly initialLanguage?: string;
  readonly selectionBody?: string;
  readonly selectionImports?: readonly SnippetImportSpec[];
}

export interface SnippetStudioState {
  readonly open: boolean;
  readonly seed: SnippetStudioSeed | null;
}

let state: SnippetStudioState = { open: false, seed: null };
const listeners = new Set<() => void>();
let prefetchedChunks = false;

/**
 * 并行预热 Snippet Studio 与 Monaco 编辑器 chunk，消除点击后四级串行加载瀑布。
 */
export function prefetchSnippetStudio(): void {
  if (prefetchedChunks) return;
  prefetchedChunks = true;
  void import('@features/snippet-studio');
  void import('@components/code/code-editor-monaco');
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function openSnippetStudio(seed?: SnippetStudioSeed): void {
  prefetchSnippetStudio();
  state = {
    open: true,
    seed: seed ?? null,
  };
  notify();
}

export function closeSnippetStudio(): void {
  if (!state.open && state.seed === null) return;
  state = { open: false, seed: null };
  notify();
}

export function useSnippetStudioState(): SnippetStudioState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => state,
    () => state,
  );
}
