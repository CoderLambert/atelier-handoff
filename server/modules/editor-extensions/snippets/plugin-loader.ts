/**
 * @file 安全加载已安装外部插件声明的代码片段包（Plugin 层，位于 Project/User 与 Builtin 之间）。
 * @implementation 扫描外部插件目录中的 atelier-plugin.json（contributes.editorExtensions），对内联或 ./snippets/*.json 路径均执行祖先 Symlink 防护、readRegularFileNoFollow 256 KiB 预算与 Schema v2 校验。
 * @updated 2026-12-30T18:05:00+08:00
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_SNIPPET_PACK_FILE_BYTES,
  snippetPackFileSchema,
  type SnippetPackFile,
} from '#shared/editor-extensions/index.js';
import { readRegularFileNoFollow } from '#server/infra/platform/fs-safe.js';
import { assertSafeAncestorDirsNoSymlink, computeSha256 } from './fs-safety.js';
import type { LoadedSnippetPackRecord } from './merge.js';

interface ExternalManifestEditorExt {
  readonly kind?: string;
  readonly id?: string;
  readonly name?: string;
  readonly description?: string;
  readonly languages?: readonly string[];
  readonly path?: string;
  readonly snippets?: unknown;
}

interface MinimalExternalManifest {
  readonly id?: string;
  readonly contributes?: {
    readonly editorExtensions?: readonly ExternalManifestEditorExt[];
  };
}

async function readSafePluginFileUtf8(
  pluginDir: string,
  relPath: string,
): Promise<{ readonly raw: string; readonly sha256: string } | null> {
  const normalized = relPath.replace(/^\.\//, '');
  if (!normalized || normalized.startsWith('/') || normalized.includes('..')) return null;
  const fullPath = path.resolve(pluginDir, normalized);
  const relCheck = path.relative(pluginDir, fullPath);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) return null;
  await assertSafeAncestorDirsNoSymlink(pluginDir, fullPath);
  const buf = await readRegularFileNoFollow(fullPath, {
    maxBytes: MAX_SNIPPET_PACK_FILE_BYTES,
  });
  const raw = buf.toString('utf8');
  return { raw, sha256: computeSha256(buf) };
}

export async function loadInstalledPluginSnippetPacks(
  dataDir: string,
): Promise<readonly LoadedSnippetPackRecord[]> {
  const externalRoot = path.resolve(dataDir, 'plugins', 'external');
  let entries: readonly string[];
  try {
    entries = await fs.readdir(externalRoot);
  } catch {
    return [];
  }

  const results: LoadedSnippetPackRecord[] = [];
  for (const dirName of [...entries].sort()) {
    const pluginDir = path.join(externalRoot, dirName);
    let stat: Awaited<ReturnType<typeof fs.lstat>>;
    try {
      stat = await fs.lstat(pluginDir);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) continue;

    let manifestRaw: { readonly raw: string; readonly sha256: string } | null;
    try {
      manifestRaw = await readSafePluginFileUtf8(pluginDir, 'atelier-plugin.json');
    } catch {
      continue;
    }
    if (!manifestRaw) continue;

    let manifest: MinimalExternalManifest;
    try {
      manifest = JSON.parse(manifestRaw.raw) as MinimalExternalManifest;
    } catch {
      continue;
    }
    const editorExtensions = manifest.contributes?.editorExtensions;
    if (typeof manifest.id !== 'string' || !Array.isArray(editorExtensions)) continue;

    for (const ext of editorExtensions) {
      if (ext.kind !== 'snippet-pack') continue;
      let pack: SnippetPackFile | null = null;
      let sha256 = manifestRaw.sha256;

      if (typeof ext.path === 'string') {
        try {
          const loaded = await readSafePluginFileUtf8(pluginDir, ext.path);
          if (!loaded) continue;
          const parsed = snippetPackFileSchema.safeParse(JSON.parse(loaded.raw));
          if (!parsed.success) continue;
          pack = parsed.data;
          sha256 = loaded.sha256;
        } catch {
          continue;
        }
      } else if (Array.isArray(ext.snippets) && typeof ext.id === 'string') {
        const parsed = snippetPackFileSchema.safeParse({
          schemaVersion: 2,
          id: ext.id,
          name: typeof ext.name === 'string' ? ext.name : ext.id,
          description: ext.description,
          languages: Array.isArray(ext.languages) ? ext.languages : [],
          enabled: true,
          snippets: ext.snippets,
        });
        if (!parsed.success) continue;
        pack = parsed.data;
        sha256 = computeSha256(JSON.stringify(pack));
      }

      if (pack && pack.enabled !== false) {
        results.push({
          layer: 'plugin',
          readonly: true,
          pack,
          sha256,
          pluginId: manifest.id,
        });
      }
    }
  }

  return results;
}
