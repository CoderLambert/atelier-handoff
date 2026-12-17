/**
 * @file 编排外部插件的两阶段预览安装、权限增量重确认、版本升级与数据可选清理卸载。
 * @implementation 落盘至 $ATELIER_DATA_DIR/plugins/<id>/<versionKey>/（目录 0o700、文件 0o600），更新 installed_plugins 表并广播 plugins.catalog.updated SSE。
 * @updated 2026-12-17T16:25:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import type {
  ExternalPluginCheckUpdateResponse,
  ExternalPluginInstallRequest,
  ExternalPluginInstallResponse,
  ExternalPluginPermission,
  ExternalPluginPreviewResponse,
  ExternalPluginSource,
  ExternalPluginUninstallResponse,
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
  type LocalPluginAuthorization,
} from './local-loader.js';
import { writePluginPackageAtomically } from './package-validator.js';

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
  const { dataDir, repo, lifecycle, transaction, emitEvent } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const authorizedLocalPaths = new Set<string>();
  const pluginsRootDir = join(dataDir, 'plugins');

  const localAuth: LocalPluginAuthorization = {
    isEnvEnabled: options.localAuth?.isEnvEnabled,
    isPathAuthorized: (realRoot) =>
      authorizedLocalPaths.has(realRoot) ||
      (options.localAuth?.isPathAuthorized?.(realRoot) ?? false),
  };

  function buildPreviewResponse(input: {
    manifest: ExternalPluginPreviewResponse['manifest'];
    source: ExternalPluginSource;
    files: readonly { path: string }[];
    totalBytes: number;
    packageDigest: string;
  }): ExternalPluginPreviewResponse {
    const existing = repo.getInstalledRecord(input.manifest.id);
    return {
      manifest: input.manifest,
      source: input.source,
      files: input.files.map((item) => item.path),
      totalBytes: input.totalBytes,
      packageDigest: input.packageDigest,
      ...(existing ? { existingVersion: existing.manifest.version } : {}),
      ...(existing?.source.kind === 'github'
        ? { existingCommitSha: existing.source.commitSha }
        : {}),
      addedPermissions: diffAddedPermissions(input.manifest.permissions, existing),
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
    const targetDir = join(pluginsRootDir, manifest.id, versionDirName);
    await writePluginPackageAtomically(targetDir, fileContents);

    const now = new Date().toISOString();
    const record: InstalledExternalPluginRecord = {
      id: manifest.id,
      manifest,
      source,
      grantedPermissions: [...manifest.permissions],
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
    const hasUpdate =
      existing.source.kind === 'github' && latestPreview.source.kind === 'github'
        ? existing.source.commitSha !== latestPreview.source.commitSha
        : existing.manifest.version !== latestPreview.manifest.version ||
          existing.installDir !==
            join(pluginsRootDir, pluginId, `local-${latestPreview.packageDigest.slice(0, 16)}`);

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

    // Terminate active worker/hooks before removing files and DB record.
    await lifecycle.notifyPluginDisabled(pluginId);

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

    return {
      pluginId,
      uninstalled: true,
      clearedStorageItems,
    };
  }

  return {
    preview,
    install,
    checkUpdate,
    uninstall,
    authorizeLocalPath(realPath: string) {
      authorizedLocalPaths.add(realPath);
    },
  };
}
