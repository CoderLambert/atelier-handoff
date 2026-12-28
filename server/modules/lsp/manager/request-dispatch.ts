/**
 * @file LSP 管理器多后端请求调度薄装配入口。
 * @implementation 聚合 diagnostics-dispatch、navigation-dispatch、completion-dispatch 与 editing-dispatch 四个单一职责调度器。
 * @updated 2026-12-27T10:21:00-08:00
 */
import type { LspManager, LspManagerOptions } from '../types.js';
import { createLspCompletionDispatcher } from './completion-dispatch.js';
import { createLspDiagnosticsDispatcher } from './diagnostics-dispatch.js';
import { createLspEditingDispatcher } from './editing-dispatch.js';
import { createLspNavigationDispatcher } from './navigation-dispatch.js';
import type { LspProcessLifecyclePool } from './process-lifecycle.js';
import type { LspProgressTracker } from './progress-tracker.js';
import type { LspWorkspaceRouter } from './workspace-routing.js';

export type LspRequestDispatcher = Pick<
  LspManager,
  | 'getDiagnostics'
  | 'scanOxlintWorkspace'
  | 'clearOxlintWorkspace'
  | 'checkVirtualDocumentDiagnostics'
  | 'getDefinition'
  | 'getTypeDefinition'
  | 'getImplementation'
  | 'getDocumentHighlights'
  | 'getReferences'
  | 'getHover'
  | 'getDocumentSymbols'
  | 'getDocumentColors'
  | 'getCompletion'
  | 'resolveCompletionItem'
  | 'getSignatureHelp'
  | 'getCodeActions'
  | 'executeCommand'
  | 'prepareRename'
  | 'renameSymbol'
  | 'syncDocument'
  | 'notifySaved'
  | 'closeDocument'
  | 'formatDocument'
>;

export interface LspRequestDispatcherBundle {
  readonly dispatcher: LspRequestDispatcher;
  readonly cancelOxlintScans: (projectId?: string) => void;
}

export function createLspRequestDispatcher(
  options: LspManagerOptions,
  pool: LspProcessLifecyclePool,
  router: LspWorkspaceRouter,
  progress: LspProgressTracker,
): LspRequestDispatcherBundle {
  const { cancelOxlintScans, ...diagnosticsDispatcher } = createLspDiagnosticsDispatcher(
    options,
    pool,
    router,
  );
  return {
    cancelOxlintScans,
    dispatcher: {
      ...diagnosticsDispatcher,
      ...createLspNavigationDispatcher(pool, router, progress),
      ...createLspCompletionDispatcher(options, pool, router),
      ...createLspEditingDispatcher(pool, router),
    },
  };
}
