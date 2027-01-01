/**
 * @file 实现能力化宿主服务容器（HostServiceContainer）与按 (pluginId, projectId) 锁定的最小特权门面派生。
 * @implementation 每次调用动态校验 allowTrustedHostPlugins 总开关、Tier 2 信任状态与 64-hex 摘要匹配、项目启用态与细粒度权限，并在总开关关闭或插件停用时按精确范围确定性回收 watcher 与事件监听器。
 * @updated 2027-01-02T01:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { ExternalPluginPermission } from '#shared/plugins/index.js';
import type { PluginLifecycleService } from '../types.js';
import { createPluginOperationGate } from './subagent-gate.js';
import type {
  HostServiceContainer,
  PluginFsListFilesOptions,
  PluginFsSearchOptions,
  PluginFsWatchEvent,
  PluginHostServiceBindings,
  PluginHostPluginDataPort,
  PluginHostTerminalPort,
  PluginTerminalCreateOptions,
  PluginWorkspaceEvent,
  ScopedPluginHostServices,
} from './types.js';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

export interface CreateHostServiceContainerOptions {
  lifecycle: PluginLifecycleService;
  bindings: PluginHostServiceBindings;
}

export function createHostServiceContainer(
  options: CreateHostServiceContainerOptions,
): HostServiceContainer {
  const { lifecycle, bindings } = options;
  const registeredHookCleanups = new Map<string, () => void>();

  const operations =
    bindings.subagents && createPluginOperationGate(bindings.subagents, assertAuthorized);
  const unregisterKillSwitch = lifecycle.registerTrustedHostKillSwitch(() => {
    operations?.revoke();
    bindings.fs.closeAllWatchers();
    bindings.workspace.clearAllListeners();
    void bindings.terminal?.closeAll();
  });

  function requireTerminalBinding(): PluginHostTerminalPort {
    if (!bindings.terminal) {
      throw new AppError('TERMINAL_UNAVAILABLE', '当前运行时未装配插件编程式 PTY 服务。', 403);
    }
    return bindings.terminal;
  }

  function requirePluginDataBinding(): PluginHostPluginDataPort {
    if (!bindings.pluginData) {
      throw new AppError('PLUGIN_DATA_UNAVAILABLE', '当前运行时未装配插件隔离数据目录服务。', 503);
    }
    return bindings.pluginData;
  }

  function ensurePluginHooks(pluginId: string): void {
    if (registeredHookCleanups.has(pluginId)) return;
    const dispose = lifecycle.registerHooks(pluginId, {
      checkDisable: ({ projectId, shouldAffectProject }) => {
        const activeCount = bindings.git.activeWriteCount(pluginId, {
          projectId,
          shouldAffectProject,
        });
        if (activeCount > 0) {
          return {
            allowed: false,
            code: 'PLUGIN_BUSY',
            message: `插件「${pluginId}」正在执行 Git 写操作，请等待完成后再停用。`,
            activeCount,
          };
        }
        return { allowed: true };
      },
      onDisabled: async ({ projectId, shouldAffectProject }) => {
        const scope = { projectId, shouldAffectProject };
        operations?.revoke(pluginId, scope);
        bindings.fs.closeWatchersForPlugin(pluginId, scope);
        bindings.workspace.clearListenersForPlugin(pluginId, scope);
        await bindings.terminal?.closeForPlugin(pluginId, scope);
      },
    });
    registeredHookCleanups.set(pluginId, dispose);
  }

  function assertAuthorized(
    pluginId: string,
    projectId: string,
    permission: ExternalPluginPermission,
  ) {
    const prefs = lifecycle.readPreferences();
    if (!prefs.allowTrustedHostPlugins) {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        '当前未开启「允许受信宿主扩展（Trusted Host）」总开关，已拦截宿主服务调用。',
        403,
      );
    }
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到已安装的外部插件「${pluginId}」。`, 404);
    }
    if (
      record.trustLevel !== 'trusted-host' ||
      !DIGEST_64_HEX.test(record.packageDigest) ||
      record.trustedApprovedDigest !== record.packageDigest
    ) {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        `插件「${pluginId}」未完成受信宿主摘要审批，已拒绝宿主服务访问。`,
        403,
      );
    }
    if (!lifecycle.isEnabled(pluginId, projectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    if (!record.grantedPermissions.includes(permission)) {
      throw new AppError(
        'PLUGIN_PERMISSION_DENIED',
        `插件「${pluginId}」缺少权限 "${permission}"。`,
        403,
      );
    }
    return record;
  }

  function forPlugin(pluginId: string, projectId: string): ScopedPluginHostServices {
    if (!projectId.trim()) {
      throw new AppError('INVALID_INPUT', '宿主服务门面必须绑定有效的 projectId。', 400);
    }
    ensurePluginHooks(pluginId);

    return Object.freeze({
      pluginId,
      projectId,
      ...(operations && {
        subagents: operations.bind(
          pluginId,
          projectId,
          lifecycle.getInstalledRecord(pluginId)?.packageDigest,
        ),
      }),
      fs: Object.freeze({
        readFile: (relativePath: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          return bindings.fs.readFile(projectId, relativePath);
        },
        readdir: (relativePath?: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          return bindings.fs.readdir(projectId, relativePath);
        },
        stat: (relativePath: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          return bindings.fs.stat(projectId, relativePath);
        },
        search: (options: PluginFsSearchOptions) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          return bindings.fs.search
            ? bindings.fs.search(projectId, options)
            : Promise.resolve(null);
        },
        listAllFiles: (options?: PluginFsListFilesOptions) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          return bindings.fs.listAllFiles
            ? bindings.fs.listAllFiles(projectId, options)
            : Promise.resolve(null);
        },
        reveal: (relativePath?: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          if (!bindings.fs.reveal) {
            return Promise.reject(
              new AppError('FILE_UNAVAILABLE', '当前宿主环境不支持在文件管理器中显示。', 501),
            );
          }
          return bindings.fs.reveal(projectId, relativePath);
        },
        watch: (relativePath: string, onEvent: (event: PluginFsWatchEvent) => void) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          return bindings.fs.watch(pluginId, projectId, relativePath, onEvent);
        },
        writeFile: (
          relativePath: string,
          content: string,
          encoding?: 'utf8' | 'base64',
          createOnly?: boolean,
        ) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:write');
          return bindings.fs.writeFile(
            pluginId,
            projectId,
            relativePath,
            content,
            encoding,
            createOnly,
          );
        },
        mkdir: (relativePath: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:write');
          return bindings.fs.mkdir(pluginId, projectId, relativePath);
        },
        rename: (fromPath: string, toPath: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:write');
          return bindings.fs.rename(pluginId, projectId, fromPath, toPath);
        },
        copy: (fromPath: string, toPath: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:read');
          assertAuthorized(pluginId, projectId, 'workspace-fs:write');
          if (!bindings.fs.copy) {
            return Promise.reject(
              new AppError('FILE_UNAVAILABLE', '当前宿主环境不支持原生文件复制。', 501),
            );
          }
          return bindings.fs.copy(pluginId, projectId, fromPath, toPath);
        },
        unlink: (relativePath: string) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:write');
          return bindings.fs.unlink(pluginId, projectId, relativePath);
        },
        rm: (relativePath: string, options?: { readonly recursive?: boolean }) => {
          assertAuthorized(pluginId, projectId, 'workspace-fs:write');
          return bindings.fs.rm(pluginId, projectId, relativePath, options);
        },
      }),
      git: Object.freeze({
        status: () => {
          assertAuthorized(pluginId, projectId, 'git:read');
          return bindings.git.status(projectId);
        },
        diff: (relativePath?: string) => {
          assertAuthorized(pluginId, projectId, 'git:read');
          return bindings.git.diff(projectId, relativePath);
        },
        log: (limit?: number, options?: { readonly path?: string; readonly skip?: number }) => {
          assertAuthorized(pluginId, projectId, 'git:read');
          return bindings.git.log(projectId, limit, options);
        },
        commitDiff: (
          oid: string,
          options?: { readonly path?: string; readonly compareWithWorkingTree?: boolean },
        ) => {
          assertAuthorized(pluginId, projectId, 'git:read');
          if (!bindings.git.commitDiff) {
            throw new AppError('NOT_SUPPORTED', '当前宿主未启用 git.commitDiff 服务。', 501);
          }
          return bindings.git.commitDiff(projectId, oid, options);
        },
        stage: (paths: readonly string[]) => {
          assertAuthorized(pluginId, projectId, 'git:write');
          return bindings.git.stage(pluginId, projectId, paths);
        },
        commit: (message: string) => {
          assertAuthorized(pluginId, projectId, 'git:write');
          return bindings.git.commit(pluginId, projectId, message);
        },
      }),
      credentials: Object.freeze({
        get: (key: string) => {
          assertAuthorized(pluginId, projectId, 'credentials');
          return bindings.credentials.get(pluginId, key);
        },
        set: (key: string, value: string) => {
          assertAuthorized(pluginId, projectId, 'credentials');
          return bindings.credentials.set(pluginId, key, value);
        },
        delete: (key: string) => {
          assertAuthorized(pluginId, projectId, 'credentials');
          return bindings.credentials.delete(pluginId, key);
        },
        listKeys: () => {
          assertAuthorized(pluginId, projectId, 'credentials');
          return bindings.credentials.listKeys(pluginId);
        },
      }),
      workspace: Object.freeze({
        getActiveProject: () => {
          assertAuthorized(pluginId, projectId, 'workspace-events');
          return bindings.workspace.getActiveProject(projectId);
        },
        onEvent: (listener: (event: PluginWorkspaceEvent) => void) => {
          assertAuthorized(pluginId, projectId, 'workspace-events');
          return bindings.workspace.onEvent(pluginId, projectId, listener);
        },
      }),
      terminal: Object.freeze({
        create: (terminalOptions?: PluginTerminalCreateOptions) => {
          assertAuthorized(pluginId, projectId, 'terminal');
          return requireTerminalBinding().create(pluginId, projectId, terminalOptions);
        },
        write: (terminalId: string, data: string) => {
          assertAuthorized(pluginId, projectId, 'terminal');
          requireTerminalBinding().write(pluginId, projectId, terminalId, data);
        },
        resize: (terminalId: string, cols: number, rows: number) => {
          assertAuthorized(pluginId, projectId, 'terminal');
          requireTerminalBinding().resize(pluginId, projectId, terminalId, cols, rows);
        },
        pause: (terminalId: string) => {
          assertAuthorized(pluginId, projectId, 'terminal');
          requireTerminalBinding().pause(pluginId, projectId, terminalId);
        },
        resume: (terminalId: string) => {
          assertAuthorized(pluginId, projectId, 'terminal');
          requireTerminalBinding().resume(pluginId, projectId, terminalId);
        },
        close: (terminalId: string) => {
          assertAuthorized(pluginId, projectId, 'terminal');
          return requireTerminalBinding().close(pluginId, projectId, terminalId);
        },
      }),
      pluginData: Object.freeze({
        getInfo: () => {
          assertAuthorized(pluginId, projectId, 'storage');
          return requirePluginDataBinding().getInfo(pluginId, projectId);
        },
        readFile: (relativePath: string) => {
          assertAuthorized(pluginId, projectId, 'storage');
          return requirePluginDataBinding().readFile(pluginId, projectId, relativePath);
        },
        writeFileAtomic: (relativePath: string, content: string) => {
          assertAuthorized(pluginId, projectId, 'storage');
          return requirePluginDataBinding().writeFileAtomic(
            pluginId,
            projectId,
            relativePath,
            content,
          );
        },
        deleteFile: (relativePath: string) => {
          assertAuthorized(pluginId, projectId, 'storage');
          return requirePluginDataBinding().deleteFile(pluginId, projectId, relativePath);
        },
        listFiles: (relativePath?: string) => {
          assertAuthorized(pluginId, projectId, 'storage');
          return requirePluginDataBinding().listFiles(pluginId, projectId, relativePath);
        },
      }),
    });
  }

  return {
    forPlugin,
    hasActivePluginTerminals(pluginId: string, projectId?: string) {
      if (!bindings.terminal) return false;
      return (
        bindings.terminal.activeCountForPlugin(pluginId, projectId ? { projectId } : undefined) > 0
      );
    },
    async closePluginTerminalDirect(pluginId: string, projectId: string, terminalId: string) {
      await bindings.terminal?.close(pluginId, projectId, terminalId);
    },
    disposePluginResources(pluginId: string, projectId?: string) {
      const scope = projectId ? { projectId } : undefined;
      operations?.revoke(pluginId, scope);
      bindings.fs.closeWatchersForPlugin(pluginId, scope);
      bindings.workspace.clearListenersForPlugin(pluginId, scope);
      void bindings.terminal?.closeForPlugin(pluginId, scope);
    },
    async clearPluginCredentials(pluginId: string) {
      await bindings.credentials.clearPlugin(pluginId);
    },
    async clearPluginData(pluginId: string) {
      await bindings.pluginData?.clearPlugin(pluginId);
    },
    disposeAll() {
      operations?.dispose();
      unregisterKillSwitch();
      for (const dispose of registeredHookCleanups.values()) {
        dispose();
      }
      registeredHookCleanups.clear();
      bindings.fs.closeAllWatchers();
      bindings.workspace.clearAllListeners();
      void bindings.terminal?.closeAll({ permanent: true });
    },
  };
}
