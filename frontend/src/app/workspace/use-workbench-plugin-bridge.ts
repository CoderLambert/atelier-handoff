/**
 * @file 在 Workspace 宿主层注册 sdk.workbench 的实时能力提供者（模块状态、面板展开、草稿写入与内置终端命令执行）。
 * @implementation 独立封装于 app/workspace 层，复用 drafts.ts 的 updateDraft 与 workbenchTerminalRunBus，显式检查 gitBusy/archived/creatingFork 与 skipAutoLaunch，既避免 workspace.tsx 超出行数上限又杜绝 plugins↔chat 循环依赖。
 * @updated 2026-12-26T00:15:00-06:00
 */
import { useEffect, useRef } from 'react';
import type { GitPanelTab, WorkbenchPanelId } from '@shared/actions';
import { composerTextLimit } from '@shared/sessions/message-quotes';
import { appendDraftQuote } from '@features/chat';
import { applyWorkbenchComposerInsert } from './composer-insert';
import type { Session } from '@shared/types';
import { defaultNewSessionDraft, newSessionDraftId, readDraft, updateDraft } from '../drafts';
import { actions, store } from '../store';
import type { GitPanelFileTarget } from '../panels/git-board-request';
import {
  BUILTIN_PANEL_IDS,
  getPanelBottomKey,
  getPanelPluginId,
  panelRequiresOpenedProject,
} from '../panels/registry';
import type { ResolvedWorkbenchPlugin } from '../plugins';
import { builtinTerminalSlotContext } from '../plugins/builtin-terminal-adapter';
import { workbenchTerminalRunBus } from '../plugins/host-sdk/terminal-run-bus';
import { workbenchNavigationStore } from '../plugins/workbench/workbench-navigation-store';
import {
  sanitizeWorkbenchTerminalCommand,
  workbenchPluginBridge,
  type WorkbenchPluginBridgeProvider,
} from '../plugins/host-sdk/workbench-bridge';

export interface UseWorkbenchPluginBridgeOptions {
  readonly sessionId: string | undefined;
  readonly activeProjectId: string | undefined;
  readonly snapshotSession: Session | undefined;
  readonly nativeExecution: boolean;
  readonly gitBusy: boolean;
  readonly plugins: readonly ResolvedWorkbenchPlugin[];
  readonly openPanel: (
    panelId: WorkbenchPanelId,
    options?: {
      readonly focus?: boolean;
      readonly skipAutoLaunch?: boolean;
      readonly tab?: GitPanelTab;
      readonly fileTarget?: GitPanelFileTarget;
      readonly commitOid?: string;
    },
  ) => { readonly projectId?: string } | void;
  readonly openBrowserUrl?: (url: string, target: 'internal' | 'external') => Promise<void>;
}

export function useWorkbenchPluginBridge(options: UseWorkbenchPluginBridgeOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const provider: WorkbenchPluginBridgeProvider = {
      getActiveSessionId: () => {
        if (optionsRef.current.sessionId) return optionsRef.current.sessionId;
        if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
          return builtinTerminalSlotContext.getSnapshot().sessionId ?? null;
        }
        return null;
      },
      getActiveProjectId: () => {
        if (optionsRef.current.activeProjectId) return optionsRef.current.activeProjectId;
        if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
          return builtinTerminalSlotContext.getSnapshot().projectId ?? null;
        }
        return null;
      },

      getModuleStatus: (moduleId) => {
        const entry = optionsRef.current.plugins.find((item) => item.manifest.id === moduleId);
        if (!entry) {
          return { enabled: false, availability: 'unavailable' };
        }
        return {
          enabled: entry.enabled,
          availability: entry.availability,
        };
      },

      openPanel: async (panelId) => {
        const moduleId = getPanelPluginId(panelId);
        const status = provider.getModuleStatus(moduleId);
        if (!status.enabled) {
          return { ok: false, reason: 'module-disabled' };
        }
        if (status.availability === 'unavailable') {
          return { ok: false, reason: 'module-unavailable' };
        }
        if (panelId === BUILTIN_PANEL_IDS.plan) {
          return {
            ok: false,
            reason: 'invalid-target',
            message: 'The plan panel cannot be opened standalone via openPanel.',
          };
        }
        if (
          (panelId === BUILTIN_PANEL_IDS.terminal ||
            panelId === BUILTIN_PANEL_IDS.browser ||
            panelId === BUILTIN_PANEL_IDS.sideChat) &&
          !optionsRef.current.sessionId
        ) {
          return { ok: false, reason: 'no-active-session' };
        }
        if (panelId === BUILTIN_PANEL_IDS.schedule && !optionsRef.current.activeProjectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (optionsRef.current.gitBusy) {
          return { ok: false, reason: 'busy', message: 'Workspace panel is currently busy.' };
        }
        const opened = optionsRef.current.openPanel(panelId, { focus: true });
        if (panelRequiresOpenedProject(panelId) && !opened?.projectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
          workbenchNavigationStore.returnToChat();
        }
        return { ok: true, data: undefined };
      },

      insertToComposer: async (request) => {
        const text = typeof request.text === 'string' ? request.text : '';
        const quote = request.quote;
        const contextPaths = request.contextPaths ?? [];
        if (!text.trim() && !quote?.text.trim() && contextPaths.length === 0) {
          return {
            ok: false,
            reason: 'invalid-target',
            message: 'Composer text, quote, or context path is empty.',
          };
        }
        const currentSessionId = optionsRef.current.sessionId;
        const currentProjectId = optionsRef.current.activeProjectId;
        const snapshotSession = optionsRef.current.snapshotSession;

        if (currentSessionId && snapshotSession?.id === currentSessionId) {
          if (snapshotSession.status === 'archived') {
            return {
              ok: false,
              reason: 'invalid-target',
              message: 'Cannot insert into an archived session composer.',
            };
          }
          if (snapshotSession.creatingFork) {
            return {
              ok: false,
              reason: 'busy',
              message: 'Session is currently forking.',
            };
          }
        }

        const draftId = currentSessionId
          ? currentSessionId
          : currentProjectId
            ? `new:${newSessionDraftId(currentProjectId)}`
            : null;
        if (!draftId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (store.getState().workspace.submitting[draftId]) {
          return { ok: false, reason: 'busy', message: 'Composer is currently submitting.' };
        }
        const serverDraft = currentSessionId
          ? snapshotSession?.id === currentSessionId
            ? snapshotSession.draft
            : undefined
          : defaultNewSessionDraft(optionsRef.current.nativeExecution);
        let nextDraft = readDraft(draftId, serverDraft);
        let changed = false;

        if (quote) {
          const quoteId =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const quoteResult = appendDraftQuote(nextDraft, {
            id: `quote:${quoteId}`,
            text: quote.text,
            file: {
              path: quote.path,
              startLine: quote.startLine,
              endLine: quote.endLine,
              version: quote.version ?? 'worktree',
            },
          });
          if (quoteResult.status === 'limit') {
            return {
              ok: false,
              reason: 'limit-reached',
              message: 'Quote limit reached (max 5).',
            };
          }
          if (quoteResult.status === 'tooLong') {
            return {
              ok: false,
              reason: 'invalid-target',
              message: 'Quoted code exceeds composer length limit.',
            };
          }
          if (quoteResult.status === 'added') {
            nextDraft = { ...nextDraft, messageQuotes: quoteResult.messageQuotes };
            changed = true;
          }
        }

        if (contextPaths.length > 0 || text.trim()) {
          const inserted = applyWorkbenchComposerInsert(
            nextDraft,
            { text, contextPaths, mode: request.mode },
            composerTextLimit,
          );
          if (inserted.changed) {
            nextDraft = {
              ...nextDraft,
              text: inserted.text,
              composerReferences: inserted.composerReferences,
            };
            changed = true;
          }
        }

        if (changed) {
          updateDraft(draftId, nextDraft, serverDraft, true);
        }
        if (request.focus !== false || request.submit) {
          if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
            workbenchNavigationStore.setAgentSidebarOpen(true);
          }
          store.dispatch(
            actions.requestComposerFocus({
              sessionId: draftId,
              ...(request.submit ? { caretToEnd: true, submit: true } : {}),
            }),
          );
        }
        return { ok: true, data: undefined };
      },

      runInTerminal: async (pluginId, request, signal) => {
        const sanitized = sanitizeWorkbenchTerminalCommand(request.command);
        if (!sanitized) {
          return {
            ok: false,
            reason: 'invalid-target',
            message: 'Command must be a non-empty single-line string.',
          };
        }
        const status = provider.getModuleStatus(BUILTIN_PANEL_IDS.terminal);
        if (!status.enabled) {
          return { ok: false, reason: 'module-disabled' };
        }
        if (status.availability === 'unavailable') {
          return { ok: false, reason: 'module-unavailable' };
        }
        const inWorkbench = workbenchNavigationStore.getSnapshot().mode === 'workbench';
        const terminalSlotCtx = builtinTerminalSlotContext.getSnapshot();
        const currentSessionId =
          optionsRef.current.sessionId ?? (inWorkbench ? terminalSlotCtx.sessionId : null);
        const currentProjectId =
          optionsRef.current.activeProjectId ?? (inWorkbench ? terminalSlotCtx.projectId : null);
        if (!currentSessionId) {
          return { ok: false, reason: 'no-active-session' };
        }
        if (!currentProjectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (optionsRef.current.gitBusy) {
          return { ok: false, reason: 'busy', message: 'Workspace panel is currently busy.' };
        }
        if (inWorkbench) {
          // Focus the workbench bottom terminal slot instead of opening the hidden chat dock panel.
          const bottomKey = getPanelBottomKey(BUILTIN_PANEL_IDS.terminal);
          if (bottomKey) {
            workbenchNavigationStore.setActiveBottomPanelKey(bottomKey);
          }
        } else {
          // Skip auto-launching a default unnamed shell so the plugin-owned tab is the sole launch.
          optionsRef.current.openPanel(BUILTIN_PANEL_IDS.terminal, {
            focus: request.focus !== false,
            skipAutoLaunch: true,
          });
        }
        return workbenchTerminalRunBus.enqueue({
          requestId:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          pluginId,
          sessionId: currentSessionId,
          projectId: currentProjectId,
          request: {
            ...request,
            command: sanitized,
          },
          signal,
        });
      },

      openFilePreview: async (request) => {
        const status = provider.getModuleStatus(BUILTIN_PANEL_IDS.git);
        if (!status.enabled) return { ok: false, reason: 'module-disabled' };
        if (status.availability === 'unavailable') {
          return { ok: false, reason: 'module-unavailable' };
        }
        if (!optionsRef.current.activeProjectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (optionsRef.current.gitBusy) {
          return { ok: false, reason: 'busy', message: 'Workspace panel is currently busy.' };
        }
        const opened = optionsRef.current.openPanel(BUILTIN_PANEL_IDS.git, {
          focus: true,
          fileTarget: {
            path: request.path,
            ...(request.line !== undefined ? { line: request.line } : {}),
            ...(request.column !== undefined ? { column: request.column } : {}),
          },
        });
        if (!opened?.projectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
          workbenchNavigationStore.returnToChat();
        }
        return { ok: true, data: undefined };
      },

      openGitPanel: async (request) => {
        const status = provider.getModuleStatus(BUILTIN_PANEL_IDS.git);
        if (!status.enabled) return { ok: false, reason: 'module-disabled' };
        if (status.availability === 'unavailable') {
          return { ok: false, reason: 'module-unavailable' };
        }
        if (!optionsRef.current.activeProjectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (optionsRef.current.gitBusy) {
          return { ok: false, reason: 'busy', message: 'Workspace panel is currently busy.' };
        }
        const opened = optionsRef.current.openPanel(BUILTIN_PANEL_IDS.git, {
          focus: true,
          ...(request.tab ? { tab: request.tab } : {}),
        });
        if (!opened?.projectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
          workbenchNavigationStore.returnToChat();
        }
        return { ok: true, data: undefined };
      },

      openGitDiff: async (request) => {
        const status = provider.getModuleStatus(BUILTIN_PANEL_IDS.git);
        if (!status.enabled) return { ok: false, reason: 'module-disabled' };
        if (status.availability === 'unavailable') {
          return { ok: false, reason: 'module-unavailable' };
        }
        if (!optionsRef.current.activeProjectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (optionsRef.current.gitBusy) {
          return { ok: false, reason: 'busy', message: 'Workspace panel is currently busy.' };
        }
        const opened = optionsRef.current.openPanel(BUILTIN_PANEL_IDS.git, {
          focus: true,
          tab: request.ref ? 'history' : 'files',
          ...(request.path
            ? {
                fileTarget: {
                  path: request.path,
                  ...(request.ref ? { ref: request.ref } : {}),
                },
              }
            : request.ref
              ? { commitOid: request.ref }
              : {}),
        });
        if (!opened?.projectId) {
          return { ok: false, reason: 'no-active-project' };
        }
        if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
          workbenchNavigationStore.returnToChat();
        }
        return { ok: true, data: undefined };
      },

      openBrowserUrl: async (request) => {
        const status = provider.getModuleStatus(BUILTIN_PANEL_IDS.browser);
        if (!status.enabled) return { ok: false, reason: 'module-disabled' };
        if (status.availability === 'unavailable') {
          return { ok: false, reason: 'module-unavailable' };
        }
        const target = request.target ?? 'internal';
        if (target === 'internal' && !optionsRef.current.sessionId) {
          return { ok: false, reason: 'no-active-session' };
        }
        if (optionsRef.current.openBrowserUrl) {
          try {
            await optionsRef.current.openBrowserUrl(request.url, target);
            return { ok: true, data: undefined };
          } catch (error) {
            return {
              ok: false,
              reason: 'module-unavailable',
              message: error instanceof Error ? error.message : String(error),
            };
          }
        }
        if (target === 'external' && typeof window !== 'undefined') {
          window.open(request.url, '_blank', 'noopener,noreferrer');
          return { ok: true, data: undefined };
        }
        return {
          ok: false,
          reason: 'module-unavailable',
          message: 'Browser navigation requires desktop runtime.',
        };
      },
    };

    const disposeProvider = workbenchPluginBridge.register(provider);
    if (typeof window === 'undefined') {
      return disposeProvider;
    }
    const handleOpenCommitDiff = (event: Event) => {
      const detail = (event as CustomEvent<{ readonly oid?: unknown }>).detail;
      const oid = typeof detail?.oid === 'string' ? detail.oid.trim() : '';
      if (!oid) return;
      void workbenchPluginBridge.openGitDiff({ ref: oid });
    };
    window.addEventListener('atelier:open-git-commit-diff', handleOpenCommitDiff);
    return () => {
      window.removeEventListener('atelier:open-git-commit-diff', handleOpenCommitDiff);
      disposeProvider();
    };
  }, []);
}
