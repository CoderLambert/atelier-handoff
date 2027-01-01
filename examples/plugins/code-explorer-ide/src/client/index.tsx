/**
 * @file Code Explorer IDE 插件入口：接入宿主工作台 ide-sidebar / ide-main / ide-bottom-panel / status-bar 槽位并编排运行时。
 * @implementation 组合 diagnostics/editor-groups/ai-touched/workspace-panels 四个隔离运行时，并注册宿主槽位、表面、命令与全局快捷键。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type {
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { BranchStatusBar } from './BranchStatusBar';
import { CodeViewerSurface } from './CodeViewerSurface';
import { executeOpenDiffDelegation } from './cross-plugin-diff';
import { ExtensionsSidebar } from './ExtensionsSidebar';
import { remapPinnedPaths, removePinnedByPrefix } from './file-tree-navigation';
import { FileTreeSidebar } from './FileTreeSidebar';
import { clearCodeExplorerHostUi, setCodeExplorerHostUi } from './host-ui-registry';
import { formatPluginMessage, resolvePluginLocale } from './i18n';
import {
  isModalDialogOpenInDom,
  isWorkbenchVisibleInDom,
  matchIdeShortcut,
} from './keyboard-navigation';
import { classifyEditorFile } from './media-preview-utils';
import { ProblemsPanelSlot } from './ProblemsPanelSlot';
import { QuickOpenPalette } from './QuickOpenPalette';
import { createAiTouchedRuntime } from './runtime/ai-touched-runtime';
import { createDiagnosticsRuntime } from './runtime/diagnostics-channel';
import { createEditorGroupsRuntime } from './runtime/editor-groups-runtime';
import { injectStyles } from './runtime/styles-injector';
import { createWorkspacePanelsRuntime } from './runtime/workspace-panels-runtime';
import {
  CODE_EDITOR_RESOURCE_KEY,
  type AiInlineFixRequest,
  type CodeExplorerActions,
} from './types';
import { WorkspaceSearchSurface } from './WorkspaceSearchSurface';

let cleanupStyles: (() => void) | null = null;
let cleanupDisposables: Array<() => void> = [];
const quickOpenListeners = new Set<() => void>();
const focusSearchListeners = new Set<(options?: { readonly showReplace?: boolean }) => void>();
const focusOutlineListeners = new Set<() => void>();
const revealInExplorerListeners = new Set<(filePath: string) => void>();
const aiInlineFixListeners = new Set<(request: AiInlineFixRequest) => void>();

export function activate(sdk: AtelierHostSDK): void {
  setCodeExplorerHostUi(sdk);
  cleanupStyles = injectStyles();
  cleanupDisposables = [];

  const diagnostics = createDiagnosticsRuntime(sdk);
  let ensureAiTouched: (projectId: string | null) => void = () => undefined;
  const editorGroups = createEditorGroupsRuntime(sdk, (projectId) => ensureAiTouched(projectId));
  const aiTouched = createAiTouchedRuntime(sdk, editorGroups.syncOpenTabsFromDisk);
  ensureAiTouched = aiTouched.ensureAiTouchedChannel;
  const panels = createWorkspacePanelsRuntime(sdk);

  cleanupDisposables.push(() => {
    diagnostics.dispose();
    editorGroups.dispose();
    aiTouched.dispose();
    panels.dispose();
  });

  const actions: CodeExplorerActions = {
    openFileSurface(
      filePath: string,
      highlightLine?: number,
      highlightColumn?: number,
      projectId?: string | null,
    ) {
      if (projectId !== undefined) {
        editorGroups.openFileInProjectGroup(projectId, filePath, highlightLine, highlightColumn);
      }
      sdk.ui.openSurface({
        surfaceId: 'code-viewer',
        resourceKey: CODE_EDITOR_RESOURCE_KEY,
        title: 'Code Editor',
        params: {
          path: filePath,
          ...(projectId ? { projectId } : {}),
          ...(highlightLine ? { highlightLine } : {}),
          ...(highlightColumn ? { highlightColumn } : {}),
        },
      });
    },
    prefetchFileContent(filePath: string, projectId?: string | null) {
      if (
        !filePath ||
        classifyEditorFile(filePath).isMedia ||
        sdk.ui.getFileViewers?.(filePath).some((v) => v.binary)
      )
        return;
      sdk.workbench?.files?.prefetchContent?.({ path: filePath, projectId });
    },
    openDiffSurface(filePath?: string) {
      void executeOpenDiffDelegation(sdk.commands?.execute, sdk.ui.toast, filePath);
    },
    openSearchSurface() {
      sdk.ui.openSurface({
        surfaceId: 'workspace-search',
        resourceKey: 'workspace-search',
        title: 'Code Search',
      });
    },
    usePinnedFiles: panels.usePinnedFiles,
    renamePinnedPath(projectId, fromPath, toPath) {
      void panels.updatePinnedList(projectId, (prev) => remapPinnedPaths(prev, fromPath, toPath));
    },
    removePinnedByPrefix(projectId, targetPath) {
      void panels.updatePinnedList(projectId, (prev) => removePinnedByPrefix(prev, targetPath));
    },
    useProjectDiagnostics: diagnostics.useProjectDiagnostics,
    reportEditorDiagnostics: diagnostics.reportEditorDiagnostics,
    useEditorTabs: editorGroups.useEditorTabs,
    useNavigationHistory: editorGroups.useNavigationHistory,
    useReferencesPanel: panels.useReferencesPanel,
    useWorkspaceSearch: panels.useWorkspaceSearch,
    subscribeQuickOpen(listener) {
      quickOpenListeners.add(listener);
      return () => {
        quickOpenListeners.delete(listener);
      };
    },
    subscribeFocusSearch(listener) {
      focusSearchListeners.add(listener);
      return () => {
        focusSearchListeners.delete(listener);
      };
    },
    subscribeFocusOutline(listener) {
      focusOutlineListeners.add(listener);
      return () => {
        focusOutlineListeners.delete(listener);
      };
    },
    revealPathInExplorer(filePath: string) {
      if (!filePath) return;
      sdk.ui.focusSlot?.('ide-sidebar', 'explorer');
      for (const listener of revealInExplorerListeners) {
        try {
          listener(filePath);
        } catch {
          // isolate individual subscriber errors
        }
      }
    },
    subscribeRevealInExplorer(listener) {
      revealInExplorerListeners.add(listener);
      return () => {
        revealInExplorerListeners.delete(listener);
      };
    },
    useAiTouchedFiles: aiTouched.useAiTouchedFiles,
    clearAiTouchedFiles: aiTouched.clearAiTouchedFiles,
    requestAiInlineFix(projectId, filePath, diagnostic) {
      const request: AiInlineFixRequest = { projectId, filePath, diagnostic };
      for (const listener of aiInlineFixListeners) {
        try {
          listener(request);
        } catch {
          // isolate individual subscriber errors
        }
      }
    },
    subscribeAiInlineFix(listener) {
      aiInlineFixListeners.add(listener);
      return () => {
        aiInlineFixListeners.delete(listener);
      };
    },
  };

  const renderFileTree = (props: PluginSlotRenderProps) => (
    <FileTreeSidebar {...props} sdk={sdk} actions={actions} />
  );

  const renderSidebarSearch = (props: PluginSlotRenderProps) => (
    <WorkspaceSearchSurface
      projectId={props.projectId}
      sdk={sdk}
      actions={actions}
      variant="sidebar"
    />
  );

  const renderExtensionsSidebar = (props: PluginSlotRenderProps) => (
    <ExtensionsSidebar {...props} sdk={sdk} />
  );

  const renderProblemsPanel = (props: PluginSlotRenderProps) => (
    <ProblemsPanelSlot {...props} sdk={sdk} actions={actions} />
  );

  const renderBranchStatus = (props: PluginSlotRenderProps) => (
    <BranchStatusBar {...props} sdk={sdk} actions={actions} />
  );

  const renderQuickOpen = (props: PluginSlotRenderProps) => (
    <QuickOpenPalette {...props} sdk={sdk} actions={actions} />
  );

  const renderCodeViewer = (props: PluginSurfaceRenderProps) => (
    <CodeViewerSurface {...props} sdk={sdk} actions={actions} />
  );

  const renderWorkspaceSearch = (props: PluginSurfaceRenderProps) => (
    <WorkspaceSearchSurface
      projectId={props.projectId}
      sdk={sdk}
      actions={actions}
      variant="surface"
    />
  );

  const initialLocale = resolvePluginLocale();
  const slotLabel = (key: Parameters<typeof formatPluginMessage>[1]) =>
    formatPluginMessage(initialLocale, key);

  const emitFocusListeners = (listeners: ReadonlySet<() => void>) => {
    const notify = () => {
      for (const listener of listeners) {
        try {
          listener();
        } catch {
          // isolate individual listener errors
        }
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(notify);
    } else {
      notify();
    }
  };

  const triggerFocusSearch = (showReplace = false) => {
    const focused = sdk.ui.focusSlot?.('ide-sidebar', 'workspace-search');
    if (!focused) {
      actions.openSearchSurface();
    }
    const notify = () => {
      for (const listener of focusSearchListeners) {
        try {
          listener({ showReplace });
        } catch {
          // isolate individual listener errors
        }
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(notify);
    } else {
      notify();
    }
  };

  const triggerFocusOutline = () => {
    sdk.ui.focusSlot?.('ide-sidebar', 'file-tree');
    emitFocusListeners(focusOutlineListeners);
  };

  if (typeof window !== 'undefined') {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      const action = matchIdeShortcut(event, undefined, sdk.workbench.getShortcutPreferences?.());
      if (!action || !isWorkbenchVisibleInDom() || isModalDialogOpenInDom()) return;
      if (action === 'focus-extensions') {
        const mdSelector =
          '[data-atelier-markdown-editing="true"]:not([data-atelier-vim-blocking="true"])';
        const inMarkdownEditor =
          (event.target instanceof Element && event.target.closest(mdSelector) !== null) ||
          (document.activeElement instanceof Element &&
            document.activeElement.closest(mdSelector) !== null);
        if (inMarkdownEditor) return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (action === 'focus-search') {
        triggerFocusSearch(false);
      } else if (action === 'focus-replace') {
        triggerFocusSearch(true);
      } else if (action === 'focus-outline') {
        triggerFocusOutline();
      } else if (action === 'focus-explorer') {
        sdk.ui.focusSlot?.('ide-sidebar', 'file-tree');
      } else if (action === 'focus-problems') {
        sdk.ui.focusSlot?.('ide-bottom-panel', 'problems');
      } else if (action === 'focus-extensions') {
        sdk.ui.focusSlot?.('ide-sidebar', 'editor-extensions');
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown, true);
    cleanupDisposables.push(() => {
      window.removeEventListener('keydown', onGlobalKeyDown, true);
    });
  }

  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: 'file-tree',
      slot: 'ide-sidebar',
      title: slotLabel('slot.explorer'),
      label: slotLabel('slot.explorer'),
      icon: 'file-text',
      order: 10,
      keepAlive: true,
      projectScoped: true,
      render: renderFileTree,
    }),
    sdk.ui.registerSlot({
      id: 'workspace-search',
      slot: 'ide-sidebar',
      title: slotLabel('slot.search'),
      label: slotLabel('slot.search'),
      icon: 'search',
      order: 20,
      keepAlive: true,
      projectScoped: true,
      render: renderSidebarSearch,
    }),
    sdk.ui.registerSlot({
      id: 'editor-extensions',
      slot: 'ide-sidebar',
      title: slotLabel('slot.extensions'),
      label: slotLabel('slot.extensions'),
      icon: 'blocks',
      order: 30,
      keepAlive: true,
      projectScoped: true,
      render: renderExtensionsSidebar,
    }),
    sdk.ui.registerSlot({
      id: 'problems',
      slot: 'ide-bottom-panel',
      title: slotLabel('slot.problemsFull'),
      label: slotLabel('slot.problems'),
      icon: 'panel-bottom',
      order: 10,
      keepAlive: true,
      projectScoped: true,
      render: renderProblemsPanel,
    }),
    sdk.ui.registerSlot({
      id: 'branch-status',
      slot: 'status-bar',
      title: slotLabel('slot.branchStatus'),
      order: 30,
      render: renderBranchStatus,
    }),
    sdk.ui.registerSlot({
      id: 'quick-open',
      slot: 'ide-header-actions',
      title: slotLabel('slot.quickOpen'),
      order: 10,
      render: renderQuickOpen,
    }),
    sdk.ui.registerSurface({
      id: 'code-viewer',
      title: slotLabel('surface.codeViewer'),
      icon: 'file-text',
      singleton: true,
      hostGroup: 'ide-main',
      render: renderCodeViewer,
    }),
    sdk.ui.registerSurface({
      id: 'workspace-search',
      title: slotLabel('surface.workspaceSearch'),
      icon: 'search',
      singleton: true,
      hostGroup: 'ide-main',
      render: renderWorkspaceSearch,
    }),
    sdk.ui.registerCommand({
      id: 'open-diff',
      title: 'Code Explorer: Open Git Diff',
      titleZh: '代码工作台：打开 Git 差异',
      description: 'Inspect Git changes for the current file in Code Explorer',
      descriptionZh: '在代码工作台中查看文件的 Git 变更差异',
      run: () => actions.openDiffSurface(''),
    }),
    sdk.ui.registerCommand({
      id: 'open-search',
      title: 'Code Explorer: Search in Workspace',
      titleZh: '代码工作台：工作区搜索',
      description: 'Search text or AST patterns across the workspace',
      descriptionZh: '在当前项目中搜索文本或 AST 结构代码',
      run: () => triggerFocusSearch(false),
    }),
    sdk.ui.registerCommand({
      id: 'open-replace',
      title: 'Code Explorer: Replace in Workspace',
      titleZh: '代码工作台：工作区替换',
      description: 'Find and replace across files in the workspace',
      descriptionZh: '在当前项目中批量查找并替换代码',
      run: () => triggerFocusSearch(true),
    }),
    sdk.ui.registerCommand({
      id: 'focus-outline',
      title: 'Code Explorer: Go to Symbol in Outline',
      titleZh: '代码工作台：跳转代码符号',
      description: 'Jump to functions, classes, and symbols in the outline',
      descriptionZh: '在文件大纲中快速定位函数、类与符号',
      run: () => triggerFocusOutline(),
    }),
    sdk.ui.registerCommand({
      id: 'quick-open',
      title: 'Code Explorer: Quick Open File',
      titleZh: '代码工作台：快速打开文件',
      description: 'Fuzzy-search and open project files by name',
      descriptionZh: '按文件名模糊搜索并打开项目文件',
      run: () => {
        for (const listener of quickOpenListeners) {
          try {
            listener();
          } catch {
            // isolate individual listener errors
          }
        }
      },
    }),
  );
}

export function deactivate(): void {
  clearCodeExplorerHostUi();
  quickOpenListeners.clear();
  focusSearchListeners.clear();
  focusOutlineListeners.clear();
  aiInlineFixListeners.clear();
  for (const dispose of cleanupDisposables) {
    try {
      dispose();
    } catch {
      /* Ignore individual disposal errors. */
    }
  }
  cleanupDisposables = [];
  cleanupStyles?.();
  cleanupStyles = null;
}
