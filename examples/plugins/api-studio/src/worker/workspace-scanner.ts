/**
 * @file 扫描工作区内的 OpenAPI / Swagger / Postman 规范文件以及 Bruno（.bru）/ Apifox CLI 配置。
 * @implementation 经由宿主 workspace-fs:read（hostCall fs.readdir / fs.readFile）有界递归扫描（最大深度 3、跳过 node_modules/.git/dist），自动导入集合并发现可在内置 Terminal 一键运行的 CLI 工具。
 * @updated 2026-12-18T12:27:00-08:00
 */
import {
  importOpenApiDocument,
  importPostmanCollection,
  parseStructuredDocument,
} from '../shared/importers.js';
import { shellQuote } from '../shared/redaction.js';
import type { ApiCollection, WorkspaceCliTool } from '../shared/types.js';

export interface WorkspaceFsReader {
  readdir(path?: string): Promise<Array<{ name: string; type?: string; isDirectory?: boolean }>>;
  readFile(path: string): Promise<string>;
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'coverage',
  'target',
  'vendor',
  '.venv',
  '__pycache__',
]);

const SPEC_FILENAME_REGEX =
  /(?:openapi|swagger|api-?spec|postman_collection).*\.(?:json|ya?ml)$/iu;
const APIFOX_CONFIG_REGEX = /^apifox(?:-cli)?\.(?:json|ya?ml)$/iu;

export interface WorkspaceScanResult {
  collections: ApiCollection[];
  discoveredFiles: string[];
  cliTools: WorkspaceCliTool[];
  errors: Array<{ file: string; message: string }>;
}

function isDirEntry(entry: { name: string; type?: string; isDirectory?: boolean }): boolean {
  if (typeof entry.isDirectory === 'boolean') return entry.isDirectory;
  return entry.type === 'directory' || entry.type === 'dir';
}

export async function scanWorkspaceSpecs(fs: WorkspaceFsReader): Promise<WorkspaceScanResult> {
  const collections: ApiCollection[] = [];
  const discoveredFiles: string[] = [];
  const cliTools: WorkspaceCliTool[] = [];
  const errors: Array<{ file: string; message: string }> = [];
  const brunoDirs = new Set<string>();

  async function walk(relDir: string, depth: number): Promise<void> {
    if (depth > 3) return;
    let entries: Array<{ name: string; type?: string; isDirectory?: boolean }>;
    try {
      const raw = await fs.readdir(relDir || undefined);
      entries = Array.isArray(raw) ? raw : [];
    } catch {
      return;
    }

    for (const entry of entries) {
      const name = typeof entry === 'string' ? entry : entry?.name;
      if (!name || name.startsWith('.') && name !== '.apifox') continue;
      const relPath = relDir ? `${relDir}/${name}` : name;

      if (typeof entry !== 'string' && isDirEntry(entry)) {
        if (IGNORED_DIRS.has(name)) continue;
        await walk(relPath, depth + 1);
        continue;
      }

      // Bruno collection detection
      if (name === 'bruno.json' || name.endsWith('.bru')) {
        const dirKey = relDir || '.';
        if (!brunoDirs.has(dirKey)) {
          brunoDirs.add(dirKey);
          cliTools.push({
            kind: 'bruno',
            label: dirKey === '.' ? 'Bruno Collection (root)' : `Bruno: ${dirKey}`,
            configPath: relPath,
            cwdRelative: dirKey === '.' ? undefined : dirKey,
            command: 'npx --yes @usebruno/cli run --recursive',
          });
        }
        continue;
      }

      // Apifox CLI config detection
      if (APIFOX_CONFIG_REGEX.test(name)) {
        cliTools.push({
          kind: 'apifox',
          label: `Apifox CLI: ${relPath}`,
          configPath: relPath,
          command: `npx --yes apifox-cli run ${shellQuote(relPath)}`,
        });
        continue;
      }

      // OpenAPI / Swagger / Postman spec files
      if (SPEC_FILENAME_REGEX.test(name)) {
        discoveredFiles.push(relPath);
        try {
          const content = await fs.readFile(relPath);
          const doc = parseStructuredDocument(content);
          if (typeof doc.openapi === 'string' || typeof doc.swagger === 'string') {
            collections.push(importOpenApiDocument(doc, relPath, 'workspace-scan'));
          } else if (Array.isArray(doc.item) && doc.info && typeof doc.info === 'object') {
            collections.push(importPostmanCollection(doc, relPath));
          }
        } catch (err) {
          errors.push({
            file: relPath,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }

  await walk('', 0);

  return {
    collections,
    discoveredFiles,
    cliTools,
    errors,
  };
}
