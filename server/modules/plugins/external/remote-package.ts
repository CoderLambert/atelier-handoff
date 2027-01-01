/**
 * @file Selects the explicitly requested native or Orca GitHub package protocol.
 * @implementation Separates installer protocols and rejects editor contributions outside verified immutable releases.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { reviewedOrcaEditor } from '#shared/plugins/orca-editors.js';
import type { ExternalPluginManifestFile } from '#shared/plugins/external-manifest.js';
import { AppError } from '#shared/errors.js';
import type { ExternalPluginSource, ExternalPluginInstallRequest } from '#shared/plugins/index.js';
import type { GithubRead } from '../orca/github-read.js';
import { previewGithubPlugin, downloadGithubPluginFiles } from './github-installer.js';

export function githubUrlFromSource(
  source: Extract<ExternalPluginSource, { kind: 'github' }>,
): string {
  const base = `${source.orca ? 'orca:' : ''}https://github.com/${source.owner}/${source.repo}`;
  if (source.ref === 'HEAD' && !source.subdir) return base;
  const suffix = source.subdir ? `${source.ref}/${source.subdir}` : source.ref;
  return `${base}/tree/${suffix}`;
}

export async function previewRemotePackage(
  url: string,
  request: typeof fetch,
  signal?: AbortSignal,
  pinnedCommitSha?: string,
  orcaRead?: GithubRead,
) {
  if (url.startsWith('orca:')) {
    const { previewDerivedPackage } = await import('../orca/derived-package.js');
    return previewDerivedPackage(
      url.slice(5),
      signal ?? new AbortController().signal,
      pinnedCommitSha,
      orcaRead,
    );
  }
  const loaded = await previewGithubPlugin(url, request, { signal, pinnedCommitSha });
  return { ...loaded, download: () => downloadGithubPluginFiles(loaded, request, signal) };
}

export function checkOrcaIdentity(
  id: string,
  incoming: ExternalPluginSource,
  existing?: ExternalPluginSource,
  manifest?: ExternalPluginManifestFile,
) {
  if (
    manifest?.contributes.orcaEditor &&
    !reviewedOrcaEditor({
      id,
      manifest,
      source: incoming,
      trustLevel: manifest.trustLevel,
      grantedPermissions: manifest.permissions,
    })
  )
    throw new AppError(
      'PLUGIN_SOURCE_CONFLICT',
      'Editor contribution requires a reviewed Orca release',
      409,
    );
  const converted = incoming.kind === 'github' && incoming.orca;
  if (!converted && id.startsWith('orca-converted.'))
    throw new AppError('PLUGIN_SOURCE_CONFLICT', 'Plugin id belongs to the Orca converter', 409);
  if (!existing || (!converted && !(existing.kind === 'github' && existing.orca))) return;
  if (
    incoming.kind !== 'github' ||
    !incoming.orca ||
    existing.kind !== 'github' ||
    !existing.orca ||
    incoming.owner.toLowerCase() !== existing.owner.toLowerCase() ||
    incoming.repo.toLowerCase() !== existing.repo.toLowerCase() ||
    incoming.subdir !== existing.subdir
  )
    throw new AppError(
      'PLUGIN_SOURCE_CONFLICT',
      'Plugin id is already used by another source',
      409,
    );
}

export async function confirmedRemotePackage(
  input: ExternalPluginInstallRequest,
  request: typeof fetch,
  signal?: AbortSignal,
  orcaRead?: GithubRead,
) {
  if (!input.expectedCommitSha)
    throw new AppError(
      'PLUGIN_COMMIT_SHA_REQUIRED',
      '安装 GitHub 插件必须提供预览阶段锁定的 40 位 Commit SHA。',
      400,
    );
  const loaded = await previewRemotePackage(
    input.source,
    request,
    signal,
    input.expectedCommitSha,
    orcaRead,
  );
  if (
    loaded.source.commitSha !== input.expectedCommitSha ||
    loaded.packageDigest !== input.expectedDigest
  )
    throw new AppError('PLUGIN_SOURCE_CHANGED', '远端插件提交或文件摘要已变化，请重新预览。', 409);
  return loaded;
}
