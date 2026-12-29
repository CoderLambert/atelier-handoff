/**
 * @file 宿主编辑器扩展生命周期协调服务（EditorExtensionService）。
 * @implementation 聚合 Built-in Catalog、双层原子配置、项目特征推荐与 LspManager 运行态，委托 runtime-state 与 install-executor 处理状态解析与安装事务，并在变更时广播 editor-extensions.updated 瞬态 SSE。
 * @updated 2026-12-29T02:03:00-08:00
 */
import { AppError } from '#shared/errors.js';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  customLspToManifest,
  type CustomLspServerConfig,
  findBuiltinEditorExtensionByLspServerId,
  getBuiltinEditorExtensionManifest,
  type EditorExtensionActionRequest,
  type EditorExtensionManifest,
  type EditorExtensionRuntimeItem,
  type EditorExtensionsSnapshot,
  type EditorExtensionsUpdatedEvent,
  type SetEditorExtensionEnabledRequest,
  type SetFileAssociationRequest,
  type UpdateEditorExtensionSettingsRequest,
} from '#shared/editor-extensions/index.js';
import type { LspServerStatus } from '#shared/lsp/index.js';
import { probeSystemCliHealth } from './cli-probe.js';
import { createCustomLspStore } from './custom-lsp-store.js';
import { resolveCuratedReleaseArtifact } from './curated-tools-lock.js';
import {
  executeEditorExtensionInstall,
  executeEditorExtensionUninstall,
  type EditorExtensionLspBridge,
} from './install-executor.js';
import { detectRecommendedExtensions } from './recommender.js';
import type { ReleaseArtifactSpec } from './release-installer.js';
import { buildEditorExtensionRuntimeItem } from './runtime-state.js';
import { createEditorExtensionSettingsStore } from './settings-store.js';
import type { ToolchainExecFn } from './toolchain-installer.js';

export type { EditorExtensionLspBridge };

export interface EditorExtensionServiceOptions {
  readonly dataDir: string;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly emitUpdated?: (event: EditorExtensionsUpdatedEvent) => void;
  readonly getLspBridge?: () => EditorExtensionLspBridge | null;
  readonly fetchImpl?: typeof fetch;
  readonly resolveReleaseArtifact?: (extensionId: string) => ReleaseArtifactSpec | null;
  readonly toolchainExecImpl?: ToolchainExecFn;
  readonly probeSystemCli?: typeof probeSystemCliHealth;
  readonly onCustomLspChanged?: (
    servers: readonly CustomLspServerConfig[],
    changedIds: readonly string[],
  ) => Promise<void>;
}

export interface EditorExtensionService {
  list(projectId: string | null): Promise<EditorExtensionsSnapshot>;
  setEnabled(input: SetEditorExtensionEnabledRequest): Promise<EditorExtensionRuntimeItem>;
  updateSettings(input: UpdateEditorExtensionSettingsRequest): Promise<EditorExtensionRuntimeItem>;
  restart(input: EditorExtensionActionRequest): Promise<EditorExtensionRuntimeItem>;
  install(input: EditorExtensionActionRequest): Promise<EditorExtensionRuntimeItem>;
  uninstall(input: EditorExtensionActionRequest): Promise<EditorExtensionRuntimeItem>;
  isLspServerEnabled(projectId: string, serverId: string): boolean;
  isExtensionEnabled(projectId: string | null, extensionId: string): boolean;
  getEffectiveSettings(
    projectId: string | null,
    extensionId: string,
  ): Readonly<Record<string, unknown>>;
  listCustomLspServers(): readonly CustomLspServerConfig[];
  upsertCustomLspServer(server: CustomLspServerConfig): Promise<CustomLspServerConfig>;
  removeCustomLspServer(id: string): Promise<boolean>;
  setFileAssociation(input: SetFileAssociationRequest): Promise<Readonly<Record<string, string>>>;
  readonly dataDir: string;
}

export function createEditorExtensionService(
  options: EditorExtensionServiceOptions,
): EditorExtensionService {
  const store = createEditorExtensionSettingsStore(options.dataDir);
  const customLspStore = createCustomLspStore(options.dataDir);
  const emitUpdated = options.emitUpdated ?? (() => undefined);
  const resolveReleaseArtifact =
    options.resolveReleaseArtifact ??
    ((extensionId: string) => resolveCuratedReleaseArtifact(extensionId));
  const probeSystemCli = options.probeSystemCli ?? probeSystemCliHealth;

  const findManifest = (extensionId: string): EditorExtensionManifest | null => {
    const builtin = getBuiltinEditorExtensionManifest(extensionId);
    if (builtin) return builtin;
    const custom = customLspStore.get(extensionId);
    return custom ? customLspToManifest(custom) : null;
  };

  const requireManifest = (extensionId: string): EditorExtensionManifest => {
    const manifest = findManifest(extensionId);
    if (!manifest) {
      throw new AppError('NOT_FOUND', `编辑器扩展「${extensionId}」不存在。`, 404);
    }
    return manifest;
  };

  const installingIds = new Set<string>();
  const lastInstallErrors = new Map<string, string>();

  const runtimeDeps = {
    dataDir: options.dataDir,
    store,
    resolveProjectRoot: options.resolveProjectRoot,
    resolveReleaseArtifact,
    probeSystemCli,
    installingIds,
    lastInstallErrors,
  };

  const installDeps = {
    dataDir: options.dataDir,
    store,
    emitUpdated,
    ...(options.getLspBridge ? { getLspBridge: options.getLspBridge } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    resolveReleaseArtifact,
    ...(options.toolchainExecImpl ? { toolchainExecImpl: options.toolchainExecImpl } : {}),
    installingIds,
    lastInstallErrors,
  };

  const getLspServersForProject = (projectId: string | null): readonly LspServerStatus[] => {
    if (!projectId) return [];
    const bridge = options.getLspBridge?.();
    if (!bridge) return [];
    try {
      return bridge.getStatus(projectId).servers;
    } catch {
      return [];
    }
  };

  const getRecommendedForProject = async (
    projectId: string | null,
  ): Promise<ReadonlySet<string>> => {
    if (!projectId) return new Set();
    const projectRoot = options.resolveProjectRoot(projectId);
    if (!projectRoot) return new Set();
    return detectRecommendedExtensions(projectRoot, BUILTIN_EDITOR_EXTENSIONS);
  };

  const resolveRuntimeItem = async (
    manifest: EditorExtensionManifest,
    projectId: string | null,
  ): Promise<EditorExtensionRuntimeItem> => {
    const recommendedIds = await getRecommendedForProject(projectId);
    return buildEditorExtensionRuntimeItem(
      runtimeDeps,
      manifest,
      projectId,
      recommendedIds,
      getLspServersForProject(projectId),
    );
  };

  return {
    async list(projectId) {
      const normalizedProjectId = projectId && projectId.trim() ? projectId.trim() : null;
      const [recommendedIds, lspServers] = await Promise.all([
        getRecommendedForProject(normalizedProjectId),
        Promise.resolve(getLspServersForProject(normalizedProjectId)),
      ]);
      const allManifests: readonly EditorExtensionManifest[] = [
        ...BUILTIN_EDITOR_EXTENSIONS,
        ...customLspStore.list().map(customLspToManifest),
      ];
      const items = await Promise.all(
        allManifests.map((manifest) =>
          buildEditorExtensionRuntimeItem(
            runtimeDeps,
            manifest,
            normalizedProjectId,
            recommendedIds,
            lspServers,
          ),
        ),
      );
      return {
        projectId: normalizedProjectId,
        items,
        fileAssociations: store.getEffectiveFileAssociations(normalizedProjectId),
        updatedAt: new Date().toISOString(),
      };
    },

    async setEnabled(input) {
      const manifest = requireManifest(input.extensionId);
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      if (input.scope === 'project' && !projectId) {
        throw new AppError('INVALID_INPUT', '项目级扩展开关必须指定 projectId。', 400);
      }
      if (input.scope === 'global' && input.enabled === null) {
        throw new AppError('INVALID_INPUT', '全局扩展开关不能设为 null。', 400);
      }

      await store.setEnabled({
        extensionId: manifest.id,
        enabled: input.enabled,
        scope: input.scope,
        projectId,
      });

      const nextState = store.resolveExtensionState(manifest, projectId);
      if (manifest.lspServerId) {
        const bridge = options.getLspBridge?.();
        if (bridge) {
          await bridge.syncServerEnabled(
            input.scope === 'project' ? projectId : null,
            manifest.lspServerId,
            input.scope === 'project' ? nextState.effectiveEnabled : Boolean(input.enabled),
          );
        }
      }

      emitUpdated({
        projectId: input.scope === 'project' ? projectId : null,
        extensionId: manifest.id,
        reason: 'toggle',
        updatedAt: new Date().toISOString(),
      });

      return resolveRuntimeItem(manifest, projectId);
    },

    async updateSettings(input) {
      const manifest = requireManifest(input.extensionId);
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      if (input.scope === 'project' && !projectId) {
        throw new AppError('INVALID_INPUT', '项目级扩展配置必须指定 projectId。', 400);
      }

      const prevEngine =
        manifest.id === 'lsp.typescript'
          ? store.resolveExtensionState(manifest, projectId).effectiveSettings.engine
          : undefined;

      await store.updateSettings({
        extensionId: manifest.id,
        patch: input.patch,
        scope: input.scope,
        projectId,
      });

      if (manifest.lspServerId) {
        const bridge = options.getLspBridge?.();
        const targetProjectId = input.scope === 'project' ? projectId : null;
        const nextEngine =
          manifest.id === 'lsp.typescript'
            ? store.resolveExtensionState(manifest, projectId).effectiveSettings.engine
            : undefined;
        if (manifest.id === 'lsp.typescript' && 'engine' in input.patch) {
          if (prevEngine !== nextEngine) {
            if (bridge?.disposeServer) {
              await bridge.disposeServer(targetProjectId, manifest.lspServerId);
            } else if (targetProjectId) {
              await bridge?.restartServer(targetProjectId, manifest.lspServerId);
            }
          }
        } else if (
          manifest.id === 'lsp.oxlint' &&
          ('run' in input.patch ||
            'configPath' in input.patch ||
            'typeAware' in input.patch ||
            'unusedDisableDirectives' in input.patch)
        ) {
          if (bridge?.disposeServer) {
            await bridge.disposeServer(targetProjectId, manifest.lspServerId);
          } else if (targetProjectId) {
            await bridge?.restartServer(targetProjectId, manifest.lspServerId);
          }
        } else if (bridge?.syncServerSettings) {
          await bridge.syncServerSettings(targetProjectId, manifest.lspServerId);
        }
      }

      emitUpdated({
        projectId: input.scope === 'project' ? projectId : null,
        extensionId: manifest.id,
        reason: 'settings',
        updatedAt: new Date().toISOString(),
      });

      return resolveRuntimeItem(manifest, projectId);
    },

    async restart(input) {
      const manifest = requireManifest(input.extensionId);
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      if (!manifest.lspServerId) {
        throw new AppError('INVALID_INPUT', `扩展「${manifest.id}」不是 LSP 服务，无需重启。`, 400);
      }
      if (!projectId) {
        throw new AppError('INVALID_INPUT', '重启 LSP 服务必须指定 projectId。', 400);
      }
      const bridge = options.getLspBridge?.();
      if (bridge) {
        await bridge.restartServer(projectId, manifest.lspServerId);
      }
      emitUpdated({
        projectId,
        extensionId: manifest.id,
        reason: 'restart',
        updatedAt: new Date().toISOString(),
      });
      return resolveRuntimeItem(manifest, projectId);
    },

    async install(input) {
      const manifest = requireManifest(input.extensionId);
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      await executeEditorExtensionInstall(installDeps, manifest, projectId);
      return resolveRuntimeItem(manifest, projectId);
    },

    async uninstall(input) {
      const manifest = requireManifest(input.extensionId);
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      await executeEditorExtensionUninstall(installDeps, manifest);
      return resolveRuntimeItem(manifest, projectId);
    },

    isLspServerEnabled(projectId, serverId) {
      const manifest = findBuiltinEditorExtensionByLspServerId(serverId) ?? findManifest(serverId);
      if (!manifest) return true;
      return store.resolveExtensionState(manifest, projectId).effectiveEnabled;
    },

    getEffectiveSettings(projectId, extensionId) {
      const manifest = findManifest(extensionId);
      if (!manifest) return {};
      return store.resolveExtensionState(manifest, projectId).effectiveSettings;
    },

    async setFileAssociation(input) {
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      if (input.scope === 'project' && !projectId) {
        throw new AppError('INVALID_INPUT', '项目级文件关联覆盖必须提供 projectId。', 400);
      }
      const fileAssociations = await store.setFileAssociation({
        pattern: input.pattern,
        languageId: input.languageId,
        scope: input.scope,
        projectId,
      });
      emitUpdated({
        projectId: input.scope === 'project' ? projectId : null,
        reason: 'file-associations',
        updatedAt: new Date().toISOString(),
      });
      return fileAssociations;
    },

    listCustomLspServers() {
      return customLspStore.list();
    },

    async upsertCustomLspServer(server) {
      const { server: saved, changedIds } = await customLspStore.upsert(server);
      await options.onCustomLspChanged?.(customLspStore.list(), changedIds);
      emitUpdated({
        projectId: null,
        extensionId: saved.id,
        reason: 'custom-lsp',
        updatedAt: new Date().toISOString(),
      });
      return saved;
    },

    async removeCustomLspServer(id) {
      const { removed, changedIds } = await customLspStore.remove(id);
      if (removed) {
        await options.onCustomLspChanged?.(customLspStore.list(), changedIds);
        emitUpdated({
          projectId: null,
          extensionId: id,
          reason: 'custom-lsp',
          updatedAt: new Date().toISOString(),
        });
      }
      return removed;
    },

    isExtensionEnabled(projectId, extensionId) {
      return store.isExtensionEnabledSync(extensionId, projectId);
    },

    dataDir: options.dataDir,
  };
}
