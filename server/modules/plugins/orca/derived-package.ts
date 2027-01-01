/**
 * @file Builds the reviewed Atelier package from immutable Orca inputs.
 * @implementation Projects reviewed original editors and static conversions into source- and revision-bound installer artifacts.
 * @updated 2027-01-01T16:51:18+08:00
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
import { externalPluginManifestSchema } from '#shared/plugins/external-manifest.js';
import { spec, readJson } from './conversion/input.js';
import { convertOrca } from './conversion/convert.js';
import { fetchOrcaSources } from './source-files.js';
import type { GithubRead } from './github-read.js';
export function conversionFor(
  data: Pick<Awaited<ReturnType<typeof fetchOrcaSources>>, 'files' | 'url' | 'warnings' | 'editor'>,
) {
  if (data.warnings.length) return { kind: 'unsupported' as const, reason: 'incomplete_source' };
  if (data.editor) {
    const input = spec.parse(readJson(data.files, 'orca-plugin.json', 128 * 1024));
    const editor = data.editor;
    const manifest = externalPluginManifestSchema.parse({
      id: editor.pluginId,
      name: editor.name,
      version: editor.version,
      description: input.description,
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: [],
      uiEntry: 'editor/index.html',
      contributes: { orcaEditor: editor.kind },
    });
    const contents = [
      { path: 'atelier-plugin.json', bytes: Buffer.from(JSON.stringify(manifest, null, 2) + '\n') },
      ...Array.from(data.files, ([path, bytes]) => ({ path, bytes })),
    ];
    return { kind: 'editor' as const, editor: editor.kind, contents, manifest };
  }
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
