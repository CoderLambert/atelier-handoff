/**
 * @file 宿主编辑器扩展生命周期协调服务（EditorExtensionService）。
 * @implementation 聚合 Built-in Catalog、双层原子配置、项目特征推荐、悬空软链健康自检、L1/L2 直装与 LspManager 运行态，在启停/配置/重启变更时联动 LSP 进程并广播 editor-extensions.updated 瞬态 SSE。
 * @updated 2026-12-28T14:05:00-08:00
 */
import { AppError } from '#shared/errors.js';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  customLspToManifest,
  type CustomLspServerConfig,
  findBuiltinEditorExtensionByLspServerId,
  getBuiltinEditorExtensionManifest,
  editorExtensionRegistryModeSchema,
  type EditorExtensionActionRequest,
  type EditorExtensionInstallState,
  type EditorExtensionManifest,
  type EditorExtensionRegistryMode,
  type EditorExtensionResolvedSource,
  type EditorExtensionRuntimeItem,
  type EditorExtensionRuntimeState,
  type EditorExtensionsSnapshot,
  type EditorExtensionsUpdatedEvent,
  type SetEditorExtensionEnabledRequest,
  type SetFileAssociationRequest,
  type UpdateEditorExtensionSettingsRequest,
} from '#shared/editor-extensions/index.js';
import type { LspServerStatus, LspStatusSummary } from '#shared/lsp/index.js';
import { probeSystemCliHealth } from './cli-probe.js';
import { createCustomLspStore } from './custom-lsp-store.js';
import { detectRecommendedExtensions } from './recommender.js';
import { getCuratedToolLockEntry, resolveCuratedReleaseArtifact } from './curated-tools-lock.js';
import { installNativeReleaseArtifact, type ReleaseArtifactSpec } from './release-installer.js';
import {
  checkManagedPackageHealth,
  resolveExtensionExecutable,
  resolveManagedPackage,
  resolveSystemPathExecutable,
} from './resolver.js';
import { createEditorExtensionSettingsStore } from './settings-store.js';
import {
  installManagedExtensionPackage,
  uninstallManagedExtensionPackage,
} from './tarball-installer.js';
import {
  installViaGoToolchain,
  installViaUvToolchain,
  type ToolchainExecFn,
} from './toolchain-installer.js';

export interface EditorExtensionLspBridge {
  getStatus(projectId: string): LspStatusSummary;
  restartServer(projectId: string, serverId: string): Promise<void>;
  disposeServer?(projectId: string | null, serverId: string): Promise<void>;
  syncServerEnabled(projectId: string | null, serverId: string, enabled: boolean): Promise<void>;
  syncServerSettings?(projectId: string | null, serverId: string): Promise<void>;
}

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

function summarizeLspRuntimeState(
  servers: readonly LspServerStatus[],
  serverId: string,
): { runtimeState: EditorExtensionRuntimeState; lastError?: string } {
  const matching = servers.filter((s) => s.serverId === serverId);
  if (matching.length === 0) {
    return { runtimeState: 'idle' };
  }
  const broken = matching.find((s) => s.state === 'broken');
  if (broken) {
    return { runtimeState: 'broken', ...(broken.lastError ? { lastError: broken.lastError } : {}) };
  }
  if (matching.some((s) => s.state === 'ready')) {
    return { runtimeState: 'ready' };
  }
  if (matching.some((s) => s.state === 'starting')) {
    return { runtimeState: 'starting' };
  }
  if (matching.some((s) => s.state === 'unavailable')) {
    return { runtimeState: 'unavailable' };
  }
  return { runtimeState: 'idle' };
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

  const buildRuntimeItem = async (
    manifest: EditorExtensionManifest,
    projectId: string | null,
    recommendedIds: ReadonlySet<string>,
    lspServers: readonly LspServerStatus[],
  ): Promise<EditorExtensionRuntimeItem> => {
    const resolved = store.resolveExtensionState(manifest, projectId);
    const lspState =
      manifest.lspServerId && resolved.effectiveEnabled
        ? summarizeLspRuntimeState(lspServers, manifest.lspServerId)
        : manifest.lspServerId
          ? { runtimeState: 'idle' as const }
          : undefined;

    let installState: EditorExtensionInstallState = 'builtin';
    let resolvedSource: EditorExtensionResolvedSource | undefined = 'builtin';
    let resolvedVersion: string | undefined;
    let lastError = lspState?.lastError;

    if (manifest.packageSpec) {
      if (manifest.installable && installingIds.has(manifest.id)) {
        installState = 'installing';
        resolvedSource = undefined;
      } else {
        const projectRoot = projectId
          ? (options.resolveProjectRoot(projectId) ?? undefined)
          : undefined;
        const exe = await resolveExtensionExecutable({
          dataDir: options.dataDir,
          extensionId: manifest.id,
          spec: manifest.packageSpec,
          ...(projectRoot ? { projectRoot } : {}),
        });
        if (exe) {
          resolvedSource = exe.source;
          resolvedVersion = exe.version;
          if (exe.source === 'system-path') {
            const probe = await probeSystemCli(exe.command, manifest.packageSpec.binName);
            if (probe.ok) {
              installState = 'installed';
              if (!resolvedVersion && probe.version) {
                resolvedVersion = probe.version;
              }
            } else {
              installState = 'failed';
              lastError = probe.error ?? 'System executable failed health check.';
            }
          } else {
            installState = exe.source === 'workspace' ? 'workspace-local' : 'installed';
          }
        } else {
          resolvedSource = undefined;
          const health = await checkManagedPackageHealth(options.dataDir, manifest.id);
          const err =
            lastInstallErrors.get(manifest.id) ??
            (health.status === 'dangling-symlink' ? health.detail : undefined);
          installState = err ? 'failed' : 'not-installed';
          if (err) lastError = err;
        }
      }
    } else if (installingIds.has(manifest.id)) {
      installState = 'installing';
      resolvedSource = undefined;
    } else {
      const managedNative = await resolveManagedPackage(options.dataDir, manifest.id);
      if (managedNative) {
        resolvedSource = managedNative.source;
        resolvedVersion = managedNative.version;
        installState = 'installed';
      } else {
        const health = await checkManagedPackageHealth(options.dataDir, manifest.id);
        const lockEntry = getCuratedToolLockEntry(manifest.id);
        const systemExe = manifest.launchSpec?.binary
          ? await resolveSystemPathExecutable(manifest.launchSpec.binary)
          : null;
        if (health.status === 'dangling-symlink') {
          resolvedSource = undefined;
          installState = 'failed';
          lastError = lastInstallErrors.get(manifest.id) ?? health.detail;
        } else if (systemExe) {
          resolvedSource = 'system-path';
          const probe = await probeSystemCli(
            systemExe.command,
            manifest.launchSpec?.binary ?? manifest.id,
            manifest.custom ? { allowNonZeroIfNotShim: true } : undefined,
          );
          if (probe.ok) {
            installState = 'installed';
            if (probe.version) {
              resolvedVersion = probe.version;
            }
          } else {
            installState = 'failed';
            lastError = probe.error ?? 'System executable failed health check.';
          }
        } else if (
          resolveReleaseArtifact(manifest.id) ||
          lockEntry?.toolchain ||
          (manifest.kind === 'lsp-server' && Boolean(manifest.launchSpec?.binary))
        ) {
          resolvedSource = undefined;
          const err = lastInstallErrors.get(manifest.id);
          installState = err ? 'failed' : 'not-installed';
          if (err) lastError = err;
        }
      }
    }

    return {
      manifest,
      globalEnabled: resolved.globalEnabled,
      projectOverride: resolved.projectOverride,
      effectiveEnabled: resolved.effectiveEnabled,
      recommended: recommendedIds.has(manifest.id),
      installState,
      ...(resolvedSource ? { resolvedSource } : {}),
      ...(resolvedVersion ? { resolvedVersion } : {}),
      ...(lspState ? { runtimeState: lspState.runtimeState } : {}),
      ...(lastError ? { lastError } : {}),
      effectiveSettings: { ...resolved.effectiveSettings },
    };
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
          buildRuntimeItem(manifest, normalizedProjectId, recommendedIds, lspServers),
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

      const recommendedIds = await getRecommendedForProject(projectId);
      return buildRuntimeItem(
        manifest,
        projectId,
        recommendedIds,
        getLspServersForProject(projectId),
      );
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

      const recommendedIds = await getRecommendedForProject(projectId);
      return buildRuntimeItem(
        manifest,
        projectId,
        recommendedIds,
        getLspServersForProject(projectId),
      );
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
      const recommendedIds = await getRecommendedForProject(projectId);
      return buildRuntimeItem(
        manifest,
        projectId,
        recommendedIds,
        getLspServersForProject(projectId),
      );
    },

    async install(input) {
      const manifest = requireManifest(input.extensionId);
      const releaseArtifact = !manifest.packageSpec
        ? (resolveReleaseArtifact(manifest.id) ?? null)
        : null;
      const lockEntry =
        !manifest.packageSpec && !releaseArtifact
          ? getCuratedToolLockEntry(manifest.id)
          : undefined;
      const toolchain = lockEntry?.toolchain ?? null;
      if ((!manifest.installable || !manifest.packageSpec) && !releaseArtifact && !toolchain) {
        throw new AppError('INVALID_INPUT', `内置扩展「${manifest.id}」开箱即用，无需安装。`, 400);
      }
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      const resolved = store.resolveExtensionState(manifest, projectId);
      const parsedMode = editorExtensionRegistryModeSchema.safeParse(
        resolved.effectiveSettings.registryMode,
      );
      const registryMode: EditorExtensionRegistryMode = parsedMode.success
        ? parsedMode.data
        : 'auto';
      const customRegistryUrl =
        typeof resolved.effectiveSettings.customRegistryUrl === 'string'
          ? resolved.effectiveSettings.customRegistryUrl
          : undefined;

      if (installingIds.has(manifest.id)) {
        throw new AppError('CONFLICT', `扩展「${manifest.id}」正在安装中，请稍候。`, 409);
      }
      installingIds.add(manifest.id);
      lastInstallErrors.delete(manifest.id);
      emitUpdated({
        projectId: null,
        extensionId: manifest.id,
        reason: 'install',
        updatedAt: new Date().toISOString(),
      });

      try {
        const bridge = options.getLspBridge?.();
        const serverId = manifest.lspServerId;
        const beforeSwap =
          serverId && bridge?.disposeServer
            ? async () => {
                await bridge.disposeServer?.(null, serverId);
              }
            : undefined;
        if (releaseArtifact) {
          await installNativeReleaseArtifact({
            dataDir: options.dataDir,
            extensionId: manifest.id,
            artifact: releaseArtifact,
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
            ...(beforeSwap ? { beforeSwap } : {}),
          });
        } else if (toolchain && lockEntry) {
          if (toolchain.kind === 'go') {
            await installViaGoToolchain({
              dataDir: options.dataDir,
              extensionId: manifest.id,
              packageSpec: toolchain.packageSpec,
              binaryName: toolchain.binaryName,
              version: lockEntry.version,
              ...(beforeSwap ? { beforeSwap } : {}),
              ...(options.toolchainExecImpl ? { execImpl: options.toolchainExecImpl } : {}),
            });
          } else {
            await installViaUvToolchain({
              dataDir: options.dataDir,
              extensionId: manifest.id,
              packageSpec: toolchain.packageSpec,
              binaryName: toolchain.binaryName,
              version: lockEntry.version,
              ...(beforeSwap ? { beforeSwap } : {}),
              ...(options.toolchainExecImpl ? { execImpl: options.toolchainExecImpl } : {}),
            });
          }
        } else if (manifest.packageSpec) {
          await installManagedExtensionPackage({
            dataDir: options.dataDir,
            extensionId: manifest.id,
            spec: manifest.packageSpec,
            registryMode,
            ...(customRegistryUrl ? { customRegistryUrl } : {}),
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
            ...(beforeSwap ? { beforeSwap } : {}),
          });
        }
        if (manifest.lspServerId && projectId) {
          await bridge?.restartServer(projectId, manifest.lspServerId);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        lastInstallErrors.set(manifest.id, message);
        throw error;
      } finally {
        installingIds.delete(manifest.id);
        emitUpdated({
          projectId: null,
          extensionId: manifest.id,
          reason: 'install',
          updatedAt: new Date().toISOString(),
        });
      }

      const recommendedIds = await getRecommendedForProject(projectId);
      return buildRuntimeItem(
        manifest,
        projectId,
        recommendedIds,
        getLspServersForProject(projectId),
      );
    },

    async uninstall(input) {
      const manifest = requireManifest(input.extensionId);
      if (installingIds.has(manifest.id)) {
        throw new AppError('CONFLICT', `扩展「${manifest.id}」正在安装中，请稍后再卸载。`, 409);
      }
      const health = !manifest.installable
        ? await checkManagedPackageHealth(options.dataDir, manifest.id)
        : null;
      const hasManagedNative = health !== null && health.status !== 'missing';
      if (!manifest.installable && !hasManagedNative) {
        throw new AppError(
          'INVALID_INPUT',
          `内置扩展「${manifest.id}」不支持卸载，可直接停用。`,
          400,
        );
      }
      const projectId = input.projectId && input.projectId.trim() ? input.projectId.trim() : null;
      if (manifest.lspServerId) {
        const bridge = options.getLspBridge?.();
        if (bridge?.disposeServer) {
          await bridge.disposeServer(null, manifest.lspServerId);
        } else {
          await bridge?.syncServerEnabled(null, manifest.lspServerId, false);
        }
      }
      await uninstallManagedExtensionPackage(options.dataDir, manifest.id);
      lastInstallErrors.delete(manifest.id);
      emitUpdated({
        projectId: null,
        extensionId: manifest.id,
        reason: 'uninstall',
        updatedAt: new Date().toISOString(),
      });

      const recommendedIds = await getRecommendedForProject(projectId);
      return buildRuntimeItem(
        manifest,
        projectId,
        recommendedIds,
        getLspServersForProject(projectId),
      );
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
