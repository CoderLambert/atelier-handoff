/**
 * @file 宿主编辑器扩展生命周期协调服务（EditorExtensionService）。
 * @implementation 聚合 Built-in Catalog、双层原子配置、项目特征推荐与 LspManager 运行态，在启停/配置/重启变更时联动 LSP 进程并广播 editor-extensions.updated 瞬态 SSE。
 * @updated 2026-12-21T03:22:00-08:00
 */
import { AppError } from '#shared/errors.js';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  findBuiltinEditorExtensionByLspServerId,
  getBuiltinEditorExtensionManifest,
  type EditorExtensionActionRequest,
  type EditorExtensionManifest,
  type EditorExtensionRuntimeItem,
  type EditorExtensionRuntimeState,
  type EditorExtensionsSnapshot,
  type EditorExtensionsUpdatedEvent,
  type SetEditorExtensionEnabledRequest,
  type UpdateEditorExtensionSettingsRequest,
} from '#shared/editor-extensions/index.js';
import type { LspServerStatus, LspStatusSummary } from '#shared/lsp/index.js';
import { detectRecommendedExtensions } from './recommender.js';
import { createEditorExtensionSettingsStore } from './settings-store.js';

export interface EditorExtensionLspBridge {
  getStatus(projectId: string): LspStatusSummary;
  restartServer(projectId: string, serverId: string): Promise<void>;
  syncServerEnabled(projectId: string | null, serverId: string, enabled: boolean): Promise<void>;
}

export interface EditorExtensionServiceOptions {
  readonly dataDir: string;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly emitUpdated?: (event: EditorExtensionsUpdatedEvent) => void;
  readonly getLspBridge?: () => EditorExtensionLspBridge | null;
}

export interface EditorExtensionService {
  list(projectId: string | null): Promise<EditorExtensionsSnapshot>;
  setEnabled(input: SetEditorExtensionEnabledRequest): Promise<EditorExtensionRuntimeItem>;
  updateSettings(input: UpdateEditorExtensionSettingsRequest): Promise<EditorExtensionRuntimeItem>;
  restart(input: EditorExtensionActionRequest): Promise<EditorExtensionRuntimeItem>;
  install(input: EditorExtensionActionRequest): Promise<EditorExtensionRuntimeItem>;
  uninstall(input: EditorExtensionActionRequest): Promise<EditorExtensionRuntimeItem>;
  isLspServerEnabled(projectId: string, serverId: string): boolean;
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
  const emitUpdated = options.emitUpdated ?? (() => undefined);

  const requireManifest = (extensionId: string): EditorExtensionManifest => {
    const manifest = getBuiltinEditorExtensionManifest(extensionId);
    if (!manifest) {
      throw new AppError('NOT_FOUND', `编辑器扩展「${extensionId}」不存在。`, 404);
    }
    return manifest;
  };

  const buildRuntimeItem = (
    manifest: EditorExtensionManifest,
    projectId: string | null,
    recommendedIds: ReadonlySet<string>,
    lspServers: readonly LspServerStatus[],
  ): EditorExtensionRuntimeItem => {
    const resolved = store.resolveExtensionState(manifest, projectId);
    const lspState =
      manifest.lspServerId && resolved.effectiveEnabled
        ? summarizeLspRuntimeState(lspServers, manifest.lspServerId)
        : manifest.lspServerId
          ? { runtimeState: 'idle' as const }
          : undefined;

    return {
      manifest,
      globalEnabled: resolved.globalEnabled,
      projectOverride: resolved.projectOverride,
      effectiveEnabled: resolved.effectiveEnabled,
      recommended: recommendedIds.has(manifest.id),
      installState: 'builtin',
      resolvedSource: 'builtin',
      ...(lspState ? { runtimeState: lspState.runtimeState } : {}),
      ...(lspState?.lastError ? { lastError: lspState.lastError } : {}),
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
      const items = BUILTIN_EDITOR_EXTENSIONS.map((manifest) =>
        buildRuntimeItem(manifest, normalizedProjectId, recommendedIds, lspServers),
      );
      return {
        projectId: normalizedProjectId,
        items,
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

      await store.updateSettings({
        extensionId: manifest.id,
        patch: input.patch,
        scope: input.scope,
        projectId,
      });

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
      if (!manifest.installable) {
        throw new AppError('INVALID_INPUT', `内置扩展「${manifest.id}」开箱即用，无需安装。`, 400);
      }
      throw new AppError('NOT_IMPLEMENTED', '托管包安装将在 M2 版本开放。', 501);
    },

    async uninstall(input) {
      const manifest = requireManifest(input.extensionId);
      if (!manifest.installable) {
        throw new AppError(
          'INVALID_INPUT',
          `内置扩展「${manifest.id}」不支持卸载，可直接停用。`,
          400,
        );
      }
      throw new AppError('NOT_IMPLEMENTED', '托管包卸载将在 M2 版本开放。', 501);
    },

    isLspServerEnabled(projectId, serverId) {
      const manifest = findBuiltinEditorExtensionByLspServerId(serverId);
      if (!manifest) return true;
      return store.isExtensionEnabledSync(manifest.id, projectId);
    },
  };
}
