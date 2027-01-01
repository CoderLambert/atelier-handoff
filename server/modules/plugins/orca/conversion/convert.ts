/**
 * @file Converts supported Orca packages into deterministic Atelier artifacts or MCP import text.
 * @implementation Classifies complete single-purpose manifests, validates pinned source identity and emits only validated static resources.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { createHash } from 'node:crypto';
import {
  externalPluginManifestSchema,
  type ExternalPluginManifestFile,
} from '#shared/plugins/external-manifest.js';
import {
  EXTERNAL_PLUGIN_MANIFEST_FILE,
  type ExternalPackageFileContent,
} from '#server/modules/plugins/external/package-validator.js';
import { readJson, spec } from './input.js';
import { convertThemes } from './theme.js';
import { convertPanel } from './panel.js';
import { convertMcp } from './mcp.js';
type Result =
  | {
      kind: 'theme' | 'panel';
      manifest: ExternalPluginManifestFile;
      contents: ExternalPackageFileContent[];
    }
  | { kind: 'mcp'; text: string }
  | { kind: 'unsupported'; reason: string };
function identity(url: string, id: string) {
  const u = new URL(url);
  const parts = /^\/([a-z\d_.-]+)\/([a-z\d_.-]+)\/tree\/([a-f\d]{40})(\/.*)?$/iu.exec(u.pathname);
  if (u.origin !== 'https://github.com' || u.username || u.password || u.search || u.hash || !parts)
    throw new Error('invalid_source');
  const repo = (parts[1] + '/' + parts[2]).toLowerCase();
  const scope = [repo, parts[4] ?? '', id];
  if (repo === 'stablyai/orca-community-mirror') scope.push(parts[3] ?? '');
  const suffix = createHash('sha256').update(JSON.stringify(scope)).digest('hex').slice(0, 20);
  const slug =
    id
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 55) || 'plugin';
  return 'orca-converted.' + slug + '-' + suffix;
}
export function convertOrca(files: ReadonlyMap<string, Buffer>, url: string): Result {
  let reason = 'unsupported_manifest';
  try {
    const m = spec.parse(readJson(files, 'orca-plugin.json', 128 * 1024));
    const id = identity(url, m.id);
    const keys = Object.keys(m.contributes);
    const only = (key: string) => keys.length === 1 && keys[0] === key;
    if (m.execution === 'declarative' && only('mcpServers')) {
      reason = 'unsupported_mcp';
      for (const path of files.keys())
        if (/(?:^|\/)native(?:\/|$)/iu.test(path)) return { kind: 'unsupported', reason };
      return { kind: 'mcp', text: convertMcp(m.contributes.mcpServers) };
    }
    const theme =
      m.execution === 'data' &&
      keys.length > 0 &&
      keys.every((k) => k === 'themes' || k === 'terminalThemes');
    const panel = m.execution === 'sandboxed-ui' && only('panels');
    if (!theme && !panel) return { kind: 'unsupported', reason: 'unsupported_contributions' };
    reason = theme ? 'unsupported_theme' : 'unsupported_panel';
    const contributes = theme
      ? { orcaThemes: convertThemes(files, m.contributes) }
      : { rail: { group: 'tools' }, panel: { scope: 'workspace' } };
    const html = theme
      ? '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'
      : convertPanel(files, m.contributes.panels);
    const manifest = externalPluginManifestSchema.parse({
      id,
      name: m.name,
      description: m.description?.trim().slice(0, 400) || m.name,
      version: m.version,
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: [],
      contributes,
    });
    return {
      kind: theme ? 'theme' : 'panel',
      manifest,
      contents: [
        {
          path: EXTERNAL_PLUGIN_MANIFEST_FILE,
          bytes: Buffer.from(JSON.stringify(manifest, null, 2) + '\n'),
        },
        { path: manifest.uiEntry, bytes: Buffer.from(html) },
      ],
    };
  } catch {
    return { kind: 'unsupported', reason };
  }
}
