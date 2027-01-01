/**
 * @file Builds the reviewed Atelier package from immutable Orca inputs.
 * @implementation Revalidates generated files and separates derived digests by conversion protocol, repository, path and locked commit.
 * @updated 2027-01-01T02:49:00+08:00
 */
import { createHash } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  assertUniqueCaseInsensitivePaths,
  computePackageDigest,
  gitBlobSha1,
  parseAndValidatePluginManifest,
  EXTERNAL_PLUGIN_LIMITS,
} from '../external/package-validator.js';
import { convertOrca } from './conversion/convert.js';
import { fetchOrcaSources } from './source-files.js';
import type { GithubRead } from './github-read.js';
export function conversionFor(
  data: Pick<Awaited<ReturnType<typeof fetchOrcaSources>>, 'files' | 'url' | 'warnings'>,
) {
  if (data.warnings.length) return { kind: 'unsupported' as const, reason: 'incomplete_source' };
  return convertOrca(data.files, data.url);
}
export async function previewDerivedPackage(
  input: string,
  signal: AbortSignal,
  pinnedSha?: string,
  read?: GithubRead,
) {
  const data = await fetchOrcaSources(input, signal, read);
  if (pinnedSha && data.commit !== pinnedSha)
    throw new AppError('PLUGIN_SOURCE_CHANGED', 'Orca source commit changed; preview again', 409);
  const result = conversionFor(data);
  if (result.kind === 'unsupported' || result.kind === 'mcp')
    throw new AppError(
      'ORCA_NOT_INSTALLABLE',
      result.kind === 'mcp' ? 'Use the MCP import preview' : result.reason,
      422,
    );
  const { contents } = result;
  const files = contents.map((f) => ({
    path: f.path,
    size: f.bytes.length,
    sha: gitBlobSha1(f.bytes),
  }));
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (
    files.length > EXTERNAL_PLUGIN_LIMITS.maxEntries ||
    totalBytes > EXTERNAL_PLUGIN_LIMITS.maxTotalBytes ||
    files.some((f) => f.size > EXTERNAL_PLUGIN_LIMITS.maxFileBytes)
  )
    throw new AppError('ORCA_BUDGET', 'Converted package exceeds installation budget', 413);
  assertUniqueCaseInsensitivePaths(files.map((f) => f.path));
  const manifestBytes = contents.find((f) => f.path === 'atelier-plugin.json')?.bytes;
  if (!manifestBytes || manifestBytes.length > EXTERNAL_PLUGIN_LIMITS.maxManifestBytes)
    throw new AppError('ORCA_BAD_CONVERSION', 'Missing or oversized converted manifest', 422);
  const manifest = parseAndValidatePluginManifest(
    manifestBytes.toString('utf8'),
    new Set(files.map((f) => f.path)),
  );
  if (manifest.id !== result.manifest.id || !manifest.id.startsWith('orca-converted.'))
    throw new AppError('ORCA_BAD_CONVERSION', 'Invalid converted plugin identity', 422);
  const packageDigest = createHash('sha256')
    .update(
      JSON.stringify([
        'atelier-orca-v1',
        data.source.owner.toLowerCase(),
        data.source.repo.toLowerCase(),
        data.source.subdir,
        data.commit,
        computePackageDigest(files),
      ]),
    )
    .digest('hex');
  return {
    manifest,
    source: data.source,
    files,
    totalBytes,
    packageDigest,
    download: async () => contents,
  };
}
