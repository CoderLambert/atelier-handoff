/**
 * @file 为 Tier 2 插件构建受权限守卫的 sdk.workbench 能力表面。
 * @implementation 封装 capabilityRunner、editorExtensions 权限包装、raw 文件 URL 生成及诊断/终端/Git/快捷键能力封装。
 * @updated 2026-12-28T14:06:00-08:00
 */
import {
  evaluatePluginCapability,
  type AtelierHostSDK,
  type AtelierHostWorkbenchEditorExtensionsApi,
  type ExternalPluginPermission,
  type PluginCapabilityId,
  type WorkbenchActionResult,
} from '@shared/plugins';
import {
  getRuntimeShortcutPreferences,
  setRuntimeShortcutPreferences,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts';
import { patchShortcutPreferences } from '@/use-query/plugins/use-patch-shortcut-preferences';
import { createWorkbenchDiagnosticsBridge } from './diagnostics-bridge';
import { createWorkbenchEditorExtensionsBridge } from './editor-extensions-bridge';
import { workbenchPluginBridge } from './workbench-bridge-registry';
import { sanitizeWorkbenchFilePath } from './workbench-sanitizers';

export interface GuardedCapabilityRunner {
  readonly isDisposed: () => boolean;
  readonly guardCapability: (
    capabilityId: PluginCapabilityId,
    requestedProjectId?: string | null,
  ) => ReturnType<typeof evaluatePluginCapability>;
  readonly runGuarded: <T>(
    capabilityId: PluginCapabilityId,
    requestedProjectId: string | null | undefined,
    action: () => Promise<WorkbenchActionResult<T>>,
  ) => Promise<WorkbenchActionResult<T>>;
}

export function createCapabilityRunner(options: {
  pluginId: string;
  grantedPermissions: ReadonlySet<ExternalPluginPermission>;
  isDisposed: () => boolean;
  getActiveProjectId: () => string | null;
}): GuardedCapabilityRunner {
  const guardCapability = (capabilityId: PluginCapabilityId, requestedProjectId?: string | null) =>
    evaluatePluginCapability(capabilityId, {
      pluginId: options.pluginId,
      grantedPermissions: options.grantedPermissions,
      activeProjectId: options.getActiveProjectId(),
      requestedProjectId,
    });

  const runGuarded = async <T>(
    capabilityId: PluginCapabilityId,
    requestedProjectId: string | null | undefined,
    action: () => Promise<WorkbenchActionResult<T>>,
  ): Promise<WorkbenchActionResult<T>> => {
    if (options.isDisposed()) return { ok: false, reason: 'aborted' };
    const check = guardCapability(capabilityId, requestedProjectId);
    if (!check.allowed) {
      return { ok: false, reason: check.reason, message: check.message };
    }
    return action();
  };

  return { isDisposed: options.isDisposed, guardCapability, runGuarded };
}

export function wrapGuardedEditorExtensionsApi(
  raw: Readonly<AtelierHostWorkbenchEditorExtensionsApi>,
  runner: GuardedCapabilityRunner,
  noopDispose: () => void,
): Readonly<AtelierHostWorkbenchEditorExtensionsApi> {
  const runOpt = <T>(
    cap: PluginCapabilityId,
    projectId: string | null | undefined,
    fn: (() => Promise<WorkbenchActionResult<T>>) | undefined,
  ): Promise<WorkbenchActionResult<T>> =>
    runner.runGuarded(cap, projectId, () =>
      fn ? fn() : Promise.resolve({ ok: false, reason: 'module-unavailable' } as const),
    );

  return Object.freeze<AtelierHostWorkbenchEditorExtensionsApi>({
    list: (o) =>
      runner.runGuarded('workbench.editorExtensions.read', o?.projectId, () => raw.list(o)),
    setEnabled: (r) =>
      runner.runGuarded('workbench.editorExtensions.write', r.projectId, () => raw.setEnabled(r)),
    updateSettings: (r) =>
      runner.runGuarded('workbench.editorExtensions.write', r.projectId, () =>
        raw.updateSettings(r),
      ),
    install: (r) =>
      runner.runGuarded('workbench.editorExtensions.write', r.projectId, () => raw.install(r)),
    uninstall: (r) =>
      runner.runGuarded('workbench.editorExtensions.write', r.projectId, () => raw.uninstall(r)),
    restart: (r) =>
      runner.runGuarded('workbench.editorExtensions.write', r.projectId, () => raw.restart(r)),
    listCustomLsps: () => runOpt('workbench.editorExtensions.read', undefined, raw.listCustomLsps),
    upsertCustomLsp: (s) => {
      const fn = raw.upsertCustomLsp;
      return runOpt('workbench.editorExtensions.write', undefined, fn ? () => fn(s) : undefined);
    },
    deleteCustomLsp: (r) => {
      const fn = raw.deleteCustomLsp;
      return runOpt('workbench.editorExtensions.write', undefined, fn ? () => fn(r) : undefined);
    },
    testCustomLsp: (r) => {
      const fn = raw.testCustomLsp;
      return runOpt('workbench.editorExtensions.write', r.projectId, fn ? () => fn(r) : undefined);
    },
    getLspLogs: (r) => {
      const fn = raw.getLspLogs;
      return runOpt('workbench.editorExtensions.read', r.projectId, fn ? () => fn(r) : undefined);
    },
    setFileAssociation: (r) => {
      const fn = raw.setFileAssociation;
      return runOpt('workbench.editorExtensions.write', r.projectId, fn ? () => fn(r) : undefined);
    },
    openSnippetStudio: (options) => {
      if (
        runner.isDisposed() ||
        !runner.guardCapability('workbench.editorExtensions.read', undefined).allowed
      ) {
        return;
      }
      raw.openSnippetStudio?.(options);
    },
    onDidChange: (listener, options) => {
      if (
        runner.isDisposed() ||
        !runner.guardCapability('workbench.editorExtensions.read', options?.projectId).allowed
      ) {
        return noopDispose;
      }
      return raw.onDidChange(listener, options);
    },
  });
}

export function buildGuardedRawFileUrl(
  request: { path: string; projectId?: string | null; cacheBust?: string | number },
  runner: GuardedCapabilityRunner,
  getActiveProjectId: () => string | null,
): string | null {
  if (
    runner.isDisposed() ||
    !runner.guardCapability('workbench.files.getRawUrl', request.projectId).allowed
  ) {
    return null;
  }
  const targetProjectId =
    request.projectId === undefined ? getActiveProjectId() : request.projectId;
  const trimmedRaw = typeof request.path === 'string' ? request.path.trim() : '';
  if (!targetProjectId || !trimmedRaw || trimmedRaw.startsWith('@external/')) return null;
  const safePath = sanitizeWorkbenchFilePath(trimmedRaw);
  if (!safePath) return null;
  const params = new URLSearchParams({ path: safePath });
  if (request.cacheBust !== undefined && request.cacheBust !== '') {
    params.set('v', String(request.cacheBust));
  }
  return `/api/projects/${encodeURIComponent(targetProjectId)}/files/raw?${params.toString()}`;
}

export function createGuardedWorkbenchSdk(options: {
  pluginId: string;
  grantedPermissions: ReadonlySet<ExternalPluginPermission>;
  isDisposed: () => boolean;
  signal: AbortSignal;
  registerCleanup: (dispose: () => void) => () => void;
  bindDisposable: (dispose: () => void) => () => void;
  noopDispose: () => void;
}): AtelierHostSDK['workbench'] {
  const getActiveProjectId = () => workbenchPluginBridge.getActiveContext().projectId;
  const capRunner = createCapabilityRunner({
    pluginId: options.pluginId,
    grantedPermissions: options.grantedPermissions,
    isDisposed: options.isDisposed,
    getActiveProjectId,
  });
  const { guardCapability, runGuarded } = capRunner;

  const diagnosticsBridge = createWorkbenchDiagnosticsBridge({
    isDisposed: options.isDisposed,
    getActiveProjectId,
    signal: options.signal,
    registerCleanup: options.registerCleanup,
  });
  const editorExtensionsBridge = wrapGuardedEditorExtensionsApi(
    createWorkbenchEditorExtensionsBridge({
      isDisposed: options.isDisposed,
      getActiveProjectId,
      signal: options.signal,
      registerCleanup: options.registerCleanup,
    }),
    capRunner,
    options.noopDispose,
  );

  return Object.freeze<AtelierHostSDK['workbench']>({
    getModuleStatus: (moduleId) =>
      options.isDisposed()
        ? { enabled: false, availability: 'unavailable' }
        : workbenchPluginBridge.getModuleStatus(moduleId),
    // Unprivileged UI navigation contract: shared/plugins/capabilities.ts defines no
    // PluginCapabilityId for generic panel toggling; fails closed only when disposed.
    openPanel: async (panelId) =>
      options.isDisposed()
        ? { ok: false, reason: 'aborted' }
        : workbenchPluginBridge.openPanel(panelId),
    terminal: Object.freeze<AtelierHostSDK['workbench']['terminal']>({
      isAvailable: () => {
        if (options.isDisposed() || !guardCapability('workbench.terminal.isAvailable').allowed) {
          return false;
        }
        const status = workbenchPluginBridge.getModuleStatus('atelier.terminal');
        const ctx = workbenchPluginBridge.getActiveContext();
        return (
          status.enabled &&
          status.availability !== 'unavailable' &&
          Boolean(ctx.sessionId) &&
          Boolean(ctx.projectId)
        );
      },
      // Unprivileged UI navigation contract: opens the terminal panel without executing
      // commands; command execution remains gated by 'workbench.terminal.runInTab'.
      open: async () =>
        options.isDisposed()
          ? { ok: false, reason: 'aborted' }
          : workbenchPluginBridge.openPanel('atelier.terminal'),
      runInTab: (request) =>
        runGuarded('workbench.terminal.runInTab', undefined, async () => {
          const initialCtx = workbenchPluginBridge.getActiveContext();
          const result = await workbenchPluginBridge.runInTerminal(
            options.pluginId,
            request,
            options.signal,
          );
          const currentCtx = workbenchPluginBridge.getActiveContext();
          if (
            options.isDisposed() ||
            (initialCtx.sessionId && initialCtx.sessionId !== currentCtx.sessionId) ||
            (initialCtx.projectId && initialCtx.projectId !== currentCtx.projectId)
          ) {
            return { ok: false, reason: 'aborted' };
          }
          return result;
        }),
    }),
    files: Object.freeze<AtelierHostSDK['workbench']['files']>({
      openPreview: (request) =>
        runGuarded('workbench.files.openPreview', undefined, () =>
          workbenchPluginBridge.openFilePreview(request),
        ),
      readContent: (request) =>
        runGuarded('workbench.files.readContent', request.projectId, async () => {
          const trimmed = typeof request.path === 'string' ? request.path.trim() : '';
          if (trimmed.startsWith('@external/')) return diagnosticsBridge.readFileContent(request);
          const safePath = sanitizeWorkbenchFilePath(request.path);
          if (!safePath)
            return {
              ok: false,
              reason: 'invalid-target',
              message: 'File path must be a safe workspace-relative path.',
            };
          return diagnosticsBridge.readFileContent({ ...request, path: safePath });
        }),
      prefetchContent: (request) => {
        if (
          options.isDisposed() ||
          !guardCapability('workbench.files.readContent', request.projectId).allowed
        )
          return;
        const trimmed = typeof request.path === 'string' ? request.path.trim() : '';
        if (!trimmed) return;
        if (trimmed.startsWith('@external/')) {
          diagnosticsBridge.prefetchFileContent({ ...request, path: trimmed });
          return;
        }
        const safePath = sanitizeWorkbenchFilePath(trimmed);
        if (!safePath) return;
        diagnosticsBridge.prefetchFileContent({ ...request, path: safePath });
      },
      saveContent: (request) =>
        runGuarded('workbench.files.saveContent', request.projectId, async () => {
          const safePath = sanitizeWorkbenchFilePath(request.path);
          if (!safePath)
            return {
              ok: false,
              reason: 'invalid-target',
              message: 'File path must be a safe workspace-relative path.',
            };
          return diagnosticsBridge.saveFileContent({ ...request, path: safePath });
        }),
      getRawUrl: (request) => buildGuardedRawFileUrl(request, capRunner, getActiveProjectId),
    }),
    git: Object.freeze<AtelierHostSDK['workbench']['git']>({
      isAvailable: () => {
        if (options.isDisposed() || !guardCapability('workbench.git.isAvailable').allowed)
          return false;
        const s = workbenchPluginBridge.getModuleStatus('atelier.git');
        return (
          s.enabled &&
          s.availability !== 'unavailable' &&
          Boolean(workbenchPluginBridge.getActiveContext().projectId)
        );
      },
      openPanel: (request) =>
        runGuarded('workbench.git.openPanel', undefined, () =>
          workbenchPluginBridge.openGitPanel(request ?? {}),
        ),
      openDiff: (request) =>
        runGuarded('workbench.git.openDiff', undefined, () =>
          workbenchPluginBridge.openGitDiff(request ?? {}),
        ),
    }),
    browser: Object.freeze<AtelierHostSDK['workbench']['browser']>({
      isAvailable: () => {
        if (options.isDisposed() || !guardCapability('workbench.browser.isAvailable').allowed)
          return false;
        const s = workbenchPluginBridge.getModuleStatus('atelier.browser');
        return (
          s.enabled &&
          s.availability !== 'unavailable' &&
          Boolean(workbenchPluginBridge.getActiveContext().sessionId)
        );
      },
      openUrl: (request) =>
        runGuarded('workbench.browser.openUrl', undefined, () =>
          workbenchPluginBridge.openBrowserUrl(request),
        ),
    }),
    chat: Object.freeze<AtelierHostSDK['workbench']['chat']>({
      // Unprivileged UI contract: shared/plugins/capabilities.ts defines no
      // PluginCapabilityId for composer insertion; inserts text only without auto-sending.
      insertToComposer: async (request) =>
        options.isDisposed()
          ? { ok: false, reason: 'aborted' }
          : workbenchPluginBridge.insertToComposer(request),
    }),
    diagnostics: diagnosticsBridge.diagnostics,
    editorExtensions: editorExtensionsBridge,
    getShortcutPreferences: () => {
      if (options.isDisposed()) {
        return { enabled: false, editorKeymapMode: 'default', editorBindings: {} };
      }
      const {
        enabled,
        editorKeymapMode = 'default',
        editorBindings = {},
      } = getRuntimeShortcutPreferences();
      return { enabled, editorKeymapMode, editorBindings };
    },
    onDidChangeShortcutPreferences: (listener) => {
      if (options.isDisposed()) return options.noopDispose;
      return options.bindDisposable(
        subscribeRuntimeShortcutPreferences(
          ({ enabled, editorKeymapMode = 'default', editorBindings = {} }) => {
            if (!options.isDisposed()) listener({ enabled, editorKeymapMode, editorBindings });
          },
        ),
      );
    },
    setEditorKeymapMode: (mode) =>
      runGuarded('workbench.setEditorKeymapMode', undefined, async () => {
        const prev = getRuntimeShortcutPreferences();
        const optimistic = { ...prev, editorKeymapMode: mode };
        setRuntimeShortcutPreferences(optimistic);
        try {
          setRuntimeShortcutPreferences(await patchShortcutPreferences(optimistic));
          return { ok: true, data: undefined };
        } catch (err) {
          setRuntimeShortcutPreferences(prev);
          return {
            ok: false,
            reason: 'module-unavailable',
            message: err instanceof Error ? err.message : 'Failed to update keymap mode',
          };
        }
      }),
  });
}
