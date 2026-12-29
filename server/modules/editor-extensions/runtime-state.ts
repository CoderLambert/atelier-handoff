/**
 * @file 汇总编辑器扩展的 LSP 运行态与可执行文件安装健康状态。
 * @implementation 从 EditorExtensionService 抽离纯状态解析逻辑，负责组合配置状态、LSP 状态、托管包/系统 PATH 探测与悬空软链诊断。
 * @updated 2026-12-29T02:03:00-08:00
 */
import type {
  EditorExtensionInstallState,
  EditorExtensionManifest,
  EditorExtensionResolvedSource,
  EditorExtensionRuntimeItem,
  EditorExtensionRuntimeState,
} from '#shared/editor-extensions/index.js';
import type { LspServerStatus } from '#shared/lsp/index.js';
import type { probeSystemCliHealth } from './cli-probe.js';
import { getCuratedToolLockEntry } from './curated-tools-lock.js';
import type { ReleaseArtifactSpec } from './release-installer.js';
import {
  checkManagedPackageHealth,
  resolveExtensionExecutable,
  resolveManagedPackage,
  resolveSystemPathExecutable,
} from './resolver.js';
import type { EditorExtensionSettingsStore } from './settings-store.js';

export function summarizeLspRuntimeState(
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

export interface RuntimeItemResolverDeps {
  readonly dataDir: string;
  readonly store: EditorExtensionSettingsStore;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly resolveReleaseArtifact: (extensionId: string) => ReleaseArtifactSpec | null;
  readonly probeSystemCli: typeof probeSystemCliHealth;
  readonly installingIds: ReadonlySet<string>;
  readonly lastInstallErrors: ReadonlyMap<string, string>;
}

export async function buildEditorExtensionRuntimeItem(
  deps: RuntimeItemResolverDeps,
  manifest: EditorExtensionManifest,
  projectId: string | null,
  recommendedIds: ReadonlySet<string>,
  lspServers: readonly LspServerStatus[],
): Promise<EditorExtensionRuntimeItem> {
  const resolved = deps.store.resolveExtensionState(manifest, projectId);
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
    if (manifest.installable && deps.installingIds.has(manifest.id)) {
      installState = 'installing';
      resolvedSource = undefined;
    } else {
      const projectRoot = projectId ? (deps.resolveProjectRoot(projectId) ?? undefined) : undefined;
      const exe = await resolveExtensionExecutable({
        dataDir: deps.dataDir,
        extensionId: manifest.id,
        spec: manifest.packageSpec,
        ...(projectRoot ? { projectRoot } : {}),
      });
      if (exe) {
        resolvedSource = exe.source;
        resolvedVersion = exe.version;
        if (exe.source === 'system-path') {
          const probe = await deps.probeSystemCli(exe.command, manifest.packageSpec.binName);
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
        const health = await checkManagedPackageHealth(deps.dataDir, manifest.id);
        const err =
          deps.lastInstallErrors.get(manifest.id) ??
          (health.status === 'dangling-symlink' ? health.detail : undefined);
        installState = err ? 'failed' : 'not-installed';
        if (err) lastError = err;
      }
    }
  } else if (deps.installingIds.has(manifest.id)) {
    installState = 'installing';
    resolvedSource = undefined;
  } else {
    const managedNative = await resolveManagedPackage(deps.dataDir, manifest.id);
    if (managedNative) {
      resolvedSource = managedNative.source;
      resolvedVersion = managedNative.version;
      installState = 'installed';
    } else {
      const health = await checkManagedPackageHealth(deps.dataDir, manifest.id);
      const lockEntry = getCuratedToolLockEntry(manifest.id);
      const systemExe = manifest.launchSpec?.binary
        ? await resolveSystemPathExecutable(manifest.launchSpec.binary)
        : null;
      if (health.status === 'dangling-symlink') {
        resolvedSource = undefined;
        installState = 'failed';
        lastError = deps.lastInstallErrors.get(manifest.id) ?? health.detail;
      } else if (systemExe) {
        resolvedSource = 'system-path';
        const probe = await deps.probeSystemCli(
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
        deps.resolveReleaseArtifact(manifest.id) ||
        lockEntry?.toolchain ||
        (manifest.kind === 'lsp-server' && Boolean(manifest.launchSpec?.binary))
      ) {
        resolvedSource = undefined;
        const err = deps.lastInstallErrors.get(manifest.id);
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
}
