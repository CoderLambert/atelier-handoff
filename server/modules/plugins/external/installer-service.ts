/**
 * @file 编排外部插件的两阶段预览安装、Tier 2 受信宿主高危确认与提权门禁、版本升级与数据可选清理卸载。
 * @implementation 落盘至 $ATELIER_DATA_DIR/plugins/<id>/<versionKey>/（目录 0o700、文件 0o600），持久化 64-hex packageDigest 与信任审批元数据，更新 installed_plugins 表并广播 plugins.catalog.updated SSE。
 * @updated 2026-12-25T10:02:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import { canonicalPath, isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import type {
  ExternalPluginCheckUpdateResponse,
  ExternalPluginInstallRequest,
  ExternalPluginInstallResponse,
  ExternalPluginPermission,
  ExternalPluginPreviewResponse,
  ExternalPluginScanLocalResponse,
  ExternalPluginSource,
  ExternalPluginLocalUpdateItem,
  ExternalPluginUninstallResponse,
  ExternalPluginUpdateAllLocalResponse,
} from '#shared/plugins/index.js';
import type {
  InstalledExternalPluginRecord,
  PluginLifecycleService,
  PluginsRepositoryPort,
} from '../types.js';
import { downloadGithubPluginFiles, previewGithubPlugin } from './github-installer.js';
import {
  isLocalPluginSource,
  loadLocalPluginPackage,
  scanLocalPluginDirectory,
  type LocalPluginAuthorization,
} from './local-loader.js';
import { writePluginPackageAtomically } from './package-validator.js';
import { resolvePluginDataRoot } from './plugin-data-paths.js';

export interface ExternalPluginInstallerService {
  preview(source: string, signal?: AbortSignal): Promise<ExternalPluginPreviewResponse>;
  install(
    request: ExternalPluginInstallRequest,
    signal?: AbortSignal,
  ): Promise<ExternalPluginInstallResponse>;
  checkUpdate(pluginId: string, signal?: AbortSignal): Promise<ExternalPluginCheckUpdateResponse>;
  uninstall(
    pluginId: string,
    options?: { clearData?: boolean },
  ): Promise<ExternalPluginUninstallResponse>;
  scanLocal(rootPath: string): Promise<ExternalPluginScanLocalResponse>;
  updateAllLocal(signal?: AbortSignal): Promise<ExternalPluginUpdateAllLocalResponse>;
  authorizeLocalPath(realPath: string): void;
}

export interface CreateExternalPluginInstallerOptions {
  dataDir: string;
  repo: PluginsRepositoryPort;
  lifecycle: PluginLifecycleService;
  transaction<T>(work: () => T): T;
  emitEvent(runId: string, sessionId: string, type: string, payload: Record<string, unknown>): void;
  fetchImpl?: typeof fetch;
  localAuth?: LocalPluginAuthorization;
  terminatePluginWorkers?(pluginId: string): Promise<void> | void;
  onPluginUninstalled?(pluginId: string): Promise<void> | void;
}

function diffAddedPermissions(
  requested: readonly ExternalPluginPermission[],
  existing?: InstalledExternalPluginRecord,
): ExternalPluginPermission[] {
  if (!existing) return [...requested];
  const granted = new Set(existing.grantedPermissions);
  return requested.filter((perm) => !granted.has(perm));
}

function githubUrlFromSource(source: Extract<ExternalPluginSource, { kind: 'github' }>): string {
  const base = `https://github.com/${source.owner}/${source.repo}`;
  if (source.ref === 'HEAD' && !source.subdir) return base;
  const suffix = source.subdir ? `${source.ref}/${source.subdir}` : source.ref;
  return `${base}/tree/${suffix}`;
}

export function createExternalPluginInstallerService(
  options: CreateExternalPluginInstallerOptions,
): ExternalPluginInstallerService {
  const {
    dataDir,
    repo,
    lifecycle,
    transaction,
    emitEvent,
    terminatePluginWorkers,
    onPluginUninstalled,
  } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const authorizedLocalPaths = new Set<string>();
  const pluginsRootDir = join(dataDir, 'plugins');

  function isExplicitlyAuthorizedPath(realRoot: string): boolean {
    for (const authorized of authorizedLocalPaths) {
      if (isPathInside(authorized, realRoot)) return true;
    }
    return options.localAuth?.isPathAuthorized?.(realRoot) ?? false;
  }

  const scanLocalAuth: LocalPluginAuthorization = {
    isEnvEnabled: options.localAuth?.isEnvEnabled,
    isPathAuthorized: (realRoot) => isExplicitlyAuthorizedPath(realRoot),
  };

  const localAuth: LocalPluginAuthorization = {
    isEnvEnabled: options.localAuth?.isEnvEnabled,
    isPathAuthorized: (realRoot) =>
      isExplicitlyAuthorizedPath(realRoot) ||
      repo
        .listInstalled()
        .some((item) => item.source.kind === 'local' && pathsEqual(item.source.path, realRoot)),
  };

  function buildPreviewResponse(input: {
    manifest: ExternalPluginPreviewResponse['manifest'];
    source: ExternalPluginSource;
    files: readonly { path: string }[];
    totalBytes: number;
    packageDigest: string;
  }): ExternalPluginPreviewResponse {
    const existing = repo.getInstalledRecord(input.manifest.id);
    const addedPermissions = diffAddedPermissions(input.manifest.permissions, existing);
    const trustLevel = input.manifest.trustLevel;
    const trustEscalation = existing?.trustLevel === 'sandboxed' && trustLevel === 'trusted-host';
    const hasValidApprovedDigest = Boolean(
      existing?.trustedApprovedDigest && /^[a-f0-9]{64}$/u.test(existing.trustedApprovedDigest),
    );
    const isLocalDevSameTrust =
      input.source.kind === 'local' &&
      existing?.source.kind === 'local' &&
      pathsEqual(existing.source.path, input.source.path) &&
      existing.trustLevel === 'trusted-host' &&
      trustLevel === 'trusted-host' &&
      hasValidApprovedDigest &&
      addedPermissions.length === 0;
    const requiresTrustedHostApproval = trustLevel === 'trusted-host' && !isLocalDevSameTrust;

    return {
      manifest: input.manifest,
      source: input.source,
      files: input.files.map((item) => item.path),
      totalBytes: input.totalBytes,
      packageDigest: input.packageDigest,
      trustLevel,
      ...(existing ? { existingTrustLevel: existing.trustLevel } : {}),
      trustEscalation,
      requiresTrustedHostApproval,
      ...(existing ? { existingVersion: existing.manifest.version } : {}),
      ...(existing?.source.kind === 'github'
        ? { existingCommitSha: existing.source.commitSha }
        : {}),
      addedPermissions,
    };
  }

  async function preview(
    source: string,
    signal?: AbortSignal,
  ): Promise<ExternalPluginPreviewResponse> {
    if (isLocalPluginSource(source)) {
      const loaded = await loadLocalPluginPackage(source, localAuth);
      return buildPreviewResponse(loaded);
    }
    const loaded = await previewGithubPlugin(source, fetchImpl, { signal });
    return buildPreviewResponse(loaded);
  }

  async function install(
    request: ExternalPluginInstallRequest,
    signal?: AbortSignal,
  ): Promise<ExternalPluginInstallResponse> {
    const isLocal = isLocalPluginSource(request.source);
    let manifest: ExternalPluginPreviewResponse['manifest'];
    let source: ExternalPluginSource;
    let packageDigest: string;
    let fileContents: Awaited<ReturnType<typeof downloadGithubPluginFiles>>;
    let versionDirName: string;

    if (isLocal) {
      const loaded = await loadLocalPluginPackage(request.source, localAuth);
      if (loaded.packageDigest !== request.expectedDigest) {
        throw new AppError('PLUGIN_SOURCE_CHANGED', '本地插件文件内容已变化，请重新预览。', 409);
      }
      manifest = loaded.manifest;
      source = loaded.source;
      packageDigest = loaded.packageDigest;
      fileContents = loaded.contents;
      versionDirName = `local-${packageDigest.slice(0, 16)}`;
    } else {
      if (!request.expectedCommitSha) {
        throw new AppError(
          'PLUGIN_COMMIT_SHA_REQUIRED',
          '安装 GitHub 插件必须提供预览阶段锁定的 40 位 Commit SHA。',
          400,
        );
      }
      const loaded = await previewGithubPlugin(request.source, fetchImpl, {
        pinnedCommitSha: request.expectedCommitSha,
        signal,
      });
      if (
        loaded.source.commitSha !== request.expectedCommitSha ||
        loaded.packageDigest !== request.expectedDigest
      ) {
        throw new AppError(
          'PLUGIN_SOURCE_CHANGED',
          '远端插件提交或文件摘要已变化，请重新预览。',
          409,
        );
      }
      manifest = loaded.manifest;
      source = loaded.source;
      packageDigest = loaded.packageDigest;
      fileContents = await downloadGithubPluginFiles(loaded, fetchImpl, signal);
      versionDirName = loaded.source.commitSha;
    }

    // Verify user granted every permission requested by the manifest (forces re-confirm on upgrades).
    const grantedSet = new Set(request.grantedPermissions);
    const missingPermissions = manifest.permissions.filter((perm) => !grantedSet.has(perm));
    if (missingPermissions.length > 0) {
      throw new AppError(
        'PLUGIN_PERMISSIONS_UNCONFIRMED',
        `插件请求了未确认的权限：${missingPermissions.join(', ')}。请重新审阅并确认授权。`,
        409,
        false,
        { missingPermissions },
      );
    }

    const existing = repo.getInstalledRecord(manifest.id);
    const trustLevel = manifest.trustLevel;
    const addedPermissions = diffAddedPermissions(manifest.permissions, existing);
    const trustEscalation = existing?.trustLevel === 'sandboxed' && trustLevel === 'trusted-host';

    let trustedApprovedAt: string | null = null;
    let trustedApprovedDigest: string | null = null;

    if (trustLevel === 'trusted-host') {
      const prefs = lifecycle.readPreferences();
      if (!prefs.allowTrustedHostPlugins) {
        throw new AppError(
          'PLUGIN_TRUST_REQUIRED',
          '当前未开启「允许受信宿主扩展（Trusted Host）」总开关，已拒绝安装或升级 Tier 2 插件。',
          403,
        );
      }

      const hasValidApprovedDigest = Boolean(
        existing?.trustedApprovedDigest && /^[a-f0-9]{64}$/u.test(existing.trustedApprovedDigest),
      );
      const eligibleForLocalDevReload =
        source.kind === 'local' &&
        existing?.source.kind === 'local' &&
        pathsEqual(existing.source.path, source.path) &&
        existing.trustLevel === 'trusted-host' &&
        hasValidApprovedDigest &&
        !trustEscalation &&
        addedPermissions.length === 0 &&
        request.devReload === true;

      if (!eligibleForLocalDevReload && request.confirmTrustedHost !== true) {
        throw new AppError(
          'PLUGIN_TRUST_CONFIRMATION_REQUIRED',
          trustEscalation
            ? '该插件正从沙箱模式提权为「受信宿主扩展（Trusted Host）」，必须重新完成红色高危风险确认。'
            : '安装或更新「受信宿主扩展（Trusted Host）」必须显式确认高危信任门禁。',
          409,
          false,
          { trustEscalation, addedPermissions },
        );
      }
    }

    if (existing) {
      await lifecycle.assertCanDisable(manifest.id);
    }

    const targetDir = join(pluginsRootDir, manifest.id, versionDirName);
    await writePluginPackageAtomically(targetDir, fileContents);

    const now = new Date().toISOString();
    if (trustLevel === 'trusted-host') {
      trustedApprovedAt = now;
      trustedApprovedDigest = packageDigest;
    }

    const record: InstalledExternalPluginRecord = {
      id: manifest.id,
      manifest,
      source,
      grantedPermissions: [...manifest.permissions],
      packageDigest,
      trustLevel,
      trustedApprovedAt,
      trustedApprovedDigest,
      installDir: targetDir,
      installedAt: existing?.installedAt ?? now,
      updatedAt: now,
    };

    try {
      transaction(() => {
        repo.upsertInstalled(record);
        emitEvent(`plugin-catalog-${randomUUID()}`, '', 'plugins.catalog.updated', {
          pluginId: record.id,
          action: existing ? 'upgraded' : 'installed',
          version: manifest.version,
          trustLevel,
        });
      });
    } catch (error) {
      if (!existing || existing.installDir !== targetDir) {
        await rm(targetDir, { recursive: true, force: true }).catch(() => undefined);
      }
      throw error;
    }

    // Stop any running worker from the previous version and remove the superseded directory.
    if (existing) {
      await lifecycle.notifyPluginDisabled(manifest.id);
      if (existing.installDir !== targetDir) {
        await rm(existing.installDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }

    const { installDir: _installDir, ...publicInstalled } = record;
    return {
      installed: publicInstalled,
      upgraded: Boolean(existing),
    };
  }

  async function checkUpdate(
    pluginId: string,
    signal?: AbortSignal,
  ): Promise<ExternalPluginCheckUpdateResponse> {
    const existing = repo.getInstalledRecord(pluginId);
    if (!existing) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到已安装的外部插件「${pluginId}」。`, 404);
    }
    const sourceUrl =
      existing.source.kind === 'github'
        ? githubUrlFromSource(existing.source)
        : `local:${existing.source.path}`;

    const latestPreview = await preview(sourceUrl, signal);
    const needsTrustApprovalRepair =
      existing.trustLevel === 'trusted-host' &&
      (!existing.trustedApprovedDigest ||
        existing.trustedApprovedDigest !== existing.packageDigest);
    const hasUpdate =
      needsTrustApprovalRepair ||
      (existing.source.kind === 'github' && latestPreview.source.kind === 'github'
        ? existing.source.commitSha !== latestPreview.source.commitSha
        : existing.manifest.version !== latestPreview.manifest.version ||
          existing.packageDigest !== latestPreview.packageDigest ||
          existing.installDir !==
            join(pluginsRootDir, pluginId, `local-${latestPreview.packageDigest.slice(0, 16)}`));

    return {
      pluginId,
      hasUpdate,
      currentVersion: existing.manifest.version,
      ...(existing.source.kind === 'github' ? { currentCommitSha: existing.source.commitSha } : {}),
      latestVersion: latestPreview.manifest.version,
      ...(latestPreview.source.kind === 'github'
        ? { latestCommitSha: latestPreview.source.commitSha }
        : {}),
      addedPermissions: latestPreview.addedPermissions,
      ...(hasUpdate ? { preview: latestPreview } : {}),
    };
  }

  async function uninstall(
    pluginId: string,
    uninstallOptions: { clearData?: boolean } = {},
  ): Promise<ExternalPluginUninstallResponse> {
    const existing = repo.getInstalledRecord(pluginId);
    if (!existing) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到已安装的外部插件「${pluginId}」。`, 404);
    }

    // Terminate active worker/hooks and cancel pending spawns before removing files and DB record.
    await lifecycle.notifyPluginDisabled(pluginId);
    await terminatePluginWorkers?.(pluginId);

    const clearedStorageItems = transaction(() => {
      repo.deleteInstalled(pluginId);
      const cleared = uninstallOptions.clearData ? repo.clearPluginStorage(pluginId) : 0;
      emitEvent(`plugin-catalog-${randomUUID()}`, '', 'plugins.catalog.updated', {
        pluginId,
        action: 'uninstalled',
        clearedStorageItems: cleared,
      });
      return cleared;
    });

    await rm(join(pluginsRootDir, pluginId), { recursive: true, force: true }).catch(
      () => undefined,
    );
    if (uninstallOptions.clearData) {
      await rm(resolvePluginDataRoot(dataDir, pluginId), {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 80,
      });
    }
    await onPluginUninstalled?.(pluginId);

    return {
      pluginId,
      uninstalled: true,
      clearedStorageItems,
    };
  }

  async function scanLocal(rootPath: string): Promise<ExternalPluginScanLocalResponse> {
    const scanned = await scanLocalPluginDirectory(rootPath, scanLocalAuth);
    const plugins = scanned.plugins.map((item) => {
      authorizedLocalPaths.add(canonicalPath(item.realPath));
      const existing = repo.getInstalledRecord(item.manifest.id);
      return {
        id: item.manifest.id,
        name: item.manifest.name,
        description: item.manifest.description,
        version: item.manifest.version,
        trustLevel: item.manifest.trustLevel,
        path: item.realPath,
        source: `local:${item.realPath}`,
        permissions: [...item.manifest.permissions],
        ...(existing ? { installedVersion: existing.manifest.version } : {}),
      };
    });
    return {
      rootPath: scanned.rootPath,
      plugins,
      skippedInvalid: scanned.skippedInvalid,
    };
  }

  async function updateAllLocal(
    signal?: AbortSignal,
  ): Promise<ExternalPluginUpdateAllLocalResponse> {
    const localPlugins = repo.listInstalled().filter((item) => item.source.kind === 'local');

    const results: ExternalPluginLocalUpdateItem[] = [];
    let updatedCount = 0;
    let upToDateCount = 0;
    let needsConfirmationCount = 0;
    let failedCount = 0;

    for (const item of localPlugins) {
      const previousVersion = item.manifest.version;
      const name = item.manifest.name;
      if (item.source.kind !== 'local') continue;

      try {
        const checked = await checkUpdate(item.id, signal);
        if (!checked.hasUpdate || !checked.preview) {
          upToDateCount += 1;
          results.push({
            pluginId: item.id,
            name,
            status: 'up-to-date',
            previousVersion,
            version: previousVersion,
          });
          continue;
        }

        const nextPreview = checked.preview;
        const needsTrustApproval =
          nextPreview.trustLevel === 'trusted-host' && nextPreview.requiresTrustedHostApproval;
        if (
          checked.addedPermissions.length > 0 ||
          nextPreview.trustEscalation ||
          needsTrustApproval
        ) {
          needsConfirmationCount += 1;
          results.push({
            pluginId: item.id,
            name,
            status: 'needs-confirmation',
            previousVersion,
            version: nextPreview.manifest.version,
            addedPermissions: checked.addedPermissions,
            trustEscalation: nextPreview.trustEscalation,
            reason: nextPreview.trustEscalation
              ? '插件提权为受信宿主扩展，需手动预览并确认。'
              : needsTrustApproval
                ? '受信宿主摘要未审批，请点击「检查更新」重新确认授权。'
                : `插件新增权限（${checked.addedPermissions.join(', ')}），需手动预览并确认。`,
          });
          continue;
        }

        if (
          nextPreview.trustLevel === 'trusted-host' &&
          !lifecycle.readPreferences().allowTrustedHostPlugins
        ) {
          needsConfirmationCount += 1;
          results.push({
            pluginId: item.id,
            name,
            status: 'needs-confirmation',
            previousVersion,
            version: nextPreview.manifest.version,
            reason: '未开启「允许受信宿主扩展」总开关，已跳过更新。',
          });
          continue;
        }

        const installedRes = await install(
          {
            source: `local:${item.source.path}`,
            expectedDigest: nextPreview.packageDigest,
            grantedPermissions: [...nextPreview.manifest.permissions],
            confirmPermissions: true,
            devReload: true,
          },
          signal,
        );

        updatedCount += 1;
        results.push({
          pluginId: item.id,
          name: installedRes.installed.manifest.name,
          status: 'updated',
          previousVersion,
          version: installedRes.installed.manifest.version,
        });
      } catch (error) {
        failedCount += 1;
        results.push({
          pluginId: item.id,
          name,
          status: 'failed',
          previousVersion,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      total: localPlugins.length,
      updatedCount,
      upToDateCount,
      needsConfirmationCount,
      failedCount,
      results,
    };
  }

  return {
    preview,
    install,
    checkUpdate,
    uninstall,
    scanLocal,
    updateAllLocal,
    authorizeLocalPath(realPath: string) {
      authorizedLocalPaths.add(canonicalPath(realPath));
    },
  };
}
