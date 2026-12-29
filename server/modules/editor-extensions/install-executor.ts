/**
 * @file 协调编辑器扩展的原生发布包、工具链与 npm tarball 安装及卸载执行。
 * @implementation 从 EditorExtensionService 抽离安装/卸载事务编排，统一处理并发锁、LSP 热切换前释放、错误记录与 SSE 广播。
 * @updated 2026-12-29T02:03:00-08:00
 */
import { AppError } from '#shared/errors.js';
import {
  editorExtensionRegistryModeSchema,
  type EditorExtensionManifest,
  type EditorExtensionRegistryMode,
  type EditorExtensionsUpdatedEvent,
} from '#shared/editor-extensions/index.js';
import { getCuratedToolLockEntry } from './curated-tools-lock.js';
import { installNativeReleaseArtifact, type ReleaseArtifactSpec } from './release-installer.js';
import { checkManagedPackageHealth } from './resolver.js';
import type { EditorExtensionSettingsStore } from './settings-store.js';
import {
  installManagedExtensionPackage,
  uninstallManagedExtensionPackage,
} from './tarball-installer.js';
import {
  installViaGoToolchain,
  installViaUvToolchain,
  type ToolchainExecFn,
} from './toolchain-installer.js';
import type { LspStatusSummary } from '#shared/lsp/index.js';

export interface EditorExtensionLspBridge {
  getStatus(projectId: string): LspStatusSummary;
  restartServer(projectId: string, serverId: string): Promise<void>;
  disposeServer?(projectId: string | null, serverId: string): Promise<void>;
  syncServerEnabled(projectId: string | null, serverId: string, enabled: boolean): Promise<void>;
  syncServerSettings?(projectId: string | null, serverId: string): Promise<void>;
}

export interface ExtensionInstallExecutorDeps {
  readonly dataDir: string;
  readonly store: EditorExtensionSettingsStore;
  readonly emitUpdated: (event: EditorExtensionsUpdatedEvent) => void;
  readonly getLspBridge?: () => EditorExtensionLspBridge | null;
  readonly fetchImpl?: typeof fetch;
  readonly resolveReleaseArtifact: (extensionId: string) => ReleaseArtifactSpec | null;
  readonly toolchainExecImpl?: ToolchainExecFn;
  readonly installingIds: Set<string>;
  readonly lastInstallErrors: Map<string, string>;
}

export async function executeEditorExtensionInstall(
  deps: ExtensionInstallExecutorDeps,
  manifest: EditorExtensionManifest,
  projectId: string | null,
): Promise<void> {
  const releaseArtifact = !manifest.packageSpec
    ? (deps.resolveReleaseArtifact(manifest.id) ?? null)
    : null;
  const lockEntry =
    !manifest.packageSpec && !releaseArtifact ? getCuratedToolLockEntry(manifest.id) : undefined;
  const toolchain = lockEntry?.toolchain ?? null;
  if ((!manifest.installable || !manifest.packageSpec) && !releaseArtifact && !toolchain) {
    throw new AppError('INVALID_INPUT', `内置扩展「${manifest.id}」开箱即用，无需安装。`, 400);
  }

  const resolved = deps.store.resolveExtensionState(manifest, projectId);
  const parsedMode = editorExtensionRegistryModeSchema.safeParse(
    resolved.effectiveSettings.registryMode,
  );
  const registryMode: EditorExtensionRegistryMode = parsedMode.success ? parsedMode.data : 'auto';
  const customRegistryUrl =
    typeof resolved.effectiveSettings.customRegistryUrl === 'string'
      ? resolved.effectiveSettings.customRegistryUrl
      : undefined;

  if (deps.installingIds.has(manifest.id)) {
    throw new AppError('CONFLICT', `扩展「${manifest.id}」正在安装中，请稍候。`, 409);
  }
  deps.installingIds.add(manifest.id);
  deps.lastInstallErrors.delete(manifest.id);
  deps.emitUpdated({
    projectId: null,
    extensionId: manifest.id,
    reason: 'install',
    updatedAt: new Date().toISOString(),
  });

  try {
    const bridge = deps.getLspBridge?.();
    const serverId = manifest.lspServerId;
    const beforeSwap =
      serverId && bridge?.disposeServer
        ? async () => {
            await bridge.disposeServer?.(null, serverId);
          }
        : undefined;
    if (releaseArtifact) {
      await installNativeReleaseArtifact({
        dataDir: deps.dataDir,
        extensionId: manifest.id,
        artifact: releaseArtifact,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        ...(beforeSwap ? { beforeSwap } : {}),
      });
    } else if (toolchain && lockEntry) {
      if (toolchain.kind === 'go') {
        await installViaGoToolchain({
          dataDir: deps.dataDir,
          extensionId: manifest.id,
          packageSpec: toolchain.packageSpec,
          binaryName: toolchain.binaryName,
          version: lockEntry.version,
          ...(beforeSwap ? { beforeSwap } : {}),
          ...(deps.toolchainExecImpl ? { execImpl: deps.toolchainExecImpl } : {}),
        });
      } else {
        await installViaUvToolchain({
          dataDir: deps.dataDir,
          extensionId: manifest.id,
          packageSpec: toolchain.packageSpec,
          binaryName: toolchain.binaryName,
          version: lockEntry.version,
          ...(beforeSwap ? { beforeSwap } : {}),
          ...(deps.toolchainExecImpl ? { execImpl: deps.toolchainExecImpl } : {}),
        });
      }
    } else if (manifest.packageSpec) {
      await installManagedExtensionPackage({
        dataDir: deps.dataDir,
        extensionId: manifest.id,
        spec: manifest.packageSpec,
        registryMode,
        ...(customRegistryUrl ? { customRegistryUrl } : {}),
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        ...(beforeSwap ? { beforeSwap } : {}),
      });
    }
    if (manifest.lspServerId && projectId) {
      await bridge?.restartServer(projectId, manifest.lspServerId);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.lastInstallErrors.set(manifest.id, message);
    throw error;
  } finally {
    deps.installingIds.delete(manifest.id);
    deps.emitUpdated({
      projectId: null,
      extensionId: manifest.id,
      reason: 'install',
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function executeEditorExtensionUninstall(
  deps: ExtensionInstallExecutorDeps,
  manifest: EditorExtensionManifest,
): Promise<void> {
  if (deps.installingIds.has(manifest.id)) {
    throw new AppError('CONFLICT', `扩展「${manifest.id}」正在安装中，请稍后再卸载。`, 409);
  }
  const health = !manifest.installable
    ? await checkManagedPackageHealth(deps.dataDir, manifest.id)
    : null;
  const hasManagedNative = health !== null && health.status !== 'missing';
  if (!manifest.installable && !hasManagedNative) {
    throw new AppError('INVALID_INPUT', `内置扩展「${manifest.id}」不支持卸载，可直接停用。`, 400);
  }
  if (manifest.lspServerId) {
    const bridge = deps.getLspBridge?.();
    if (bridge?.disposeServer) {
      await bridge.disposeServer(null, manifest.lspServerId);
    } else {
      await bridge?.syncServerEnabled(null, manifest.lspServerId, false);
    }
  }
  await uninstallManagedExtensionPackage(deps.dataDir, manifest.id);
  deps.lastInstallErrors.delete(manifest.id);
  deps.emitUpdated({
    projectId: null,
    extensionId: manifest.id,
    reason: 'uninstall',
    updatedAt: new Date().toISOString(),
  });
}
