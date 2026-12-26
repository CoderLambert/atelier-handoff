/**
 * @file 宿主插件文件系统只读查询与检索操作（readFile/readdir/stat/reveal/search/listAllFiles）。
 * @implementation 实现项目内安全只读文件读取、目录列举、OS 文件管理器定位、ripgrep 搜索与三级降级（ripgrep → git ls-files → 并发遍历）文件索引。
 * @updated 2026-12-26T00:48:00-08:00
 */
import { execFile } from 'node:child_process';
import { lstat, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import {
  isSensitiveProjectParts,
  resolveProjectPath,
  resolveProjectReadTarget,
} from '#server/infra/attachments/files.js';
import { openReadOnly } from '#server/infra/platform/fs-safe.js';
import type {
  PluginFsDirEntry,
  PluginFsListFilesOptions,
  PluginFsListFilesResult,
  PluginFsSearchOptions,
  PluginFsSearchResult,
  PluginFsStatResult,
  PluginHostFsPort,
} from '#server/modules/plugins/index.js';
import { runRipgrepListFiles, runRipgrepSearch } from '../ripgrep-search.js';
import { launchFileManagerReveal, MAX_PLUGIN_FS_READ_BYTES } from './fs-helpers.js';
import { resolveProjectRoot, type PluginHostProjectLookup } from './shared.js';

const execFileAsync = promisify(execFile);

export type PluginHostFsReadOps = Pick<
  PluginHostFsPort,
  'readFile' | 'readdir' | 'stat' | 'reveal' | 'search' | 'listAllFiles'
>;

export function createPluginHostFsReadOps(projects: PluginHostProjectLookup): PluginHostFsReadOps {
  return {
    async readFile(projectId: string, relativePath: string): Promise<string> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const { openPath } = await resolveProjectReadTarget(root, relativePath, {
        allowReadOnlyDependencies: true,
      });
      const handle = await openReadOnly(openPath, { noFollow: true });
      try {
        const info = await handle.stat();
        if (!info.isFile()) {
          throw new AppError('INVALID_INPUT', '请选择普通文件。', 400);
        }
        if (info.size > MAX_PLUGIN_FS_READ_BYTES) {
          throw new AppError(
            'FILE_TOO_LARGE',
            `文件大小超过插件单次读取上限（${MAX_PLUGIN_FS_READ_BYTES} 字节）。`,
            413,
          );
        }
        const bytes = await handle.readFile();
        return bytes.toString('utf8');
      } finally {
        await handle.close();
      }
    },

    async readdir(projectId: string, relativePath = ''): Promise<PluginFsDirEntry[]> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { directory: true });
      const baseRel = relative(root, target);
      const baseParts = baseRel ? baseRel.split(sep).filter(Boolean) : [];
      const entries = await readdir(target, { withFileTypes: true });
      const results: PluginFsDirEntry[] = [];
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        if (
          isSensitiveProjectParts([...baseParts, entry.name], { directory: entry.isDirectory() })
        ) {
          continue;
        }
        if (!entry.isFile() && !entry.isDirectory()) continue;
        results.push({
          name: entry.name,
          isFile: entry.isFile(),
          isDirectory: entry.isDirectory(),
        });
      }
      return results.sort((a, b) => a.name.localeCompare(b.name));
    },

    async stat(projectId: string, relativePath: string): Promise<PluginFsStatResult> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const { openPath } = await resolveProjectReadTarget(root, relativePath, {
        anyType: true,
        allowReadOnlyDependencies: true,
      });
      const info = await lstat(openPath);
      return {
        isFile: info.isFile(),
        isDirectory: info.isDirectory(),
        size: info.size,
        mtimeMs: info.mtimeMs,
      };
    },

    async reveal(projectId: string, relativePath = ''): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const trimmed = relativePath.trim();
      let targetPath = root;
      let isDirectory = true;
      if (trimmed) {
        const { openPath } = await resolveProjectReadTarget(root, trimmed, {
          anyType: true,
          allowReadOnlyDependencies: false,
        });
        const info = await lstat(openPath);
        targetPath = openPath;
        isDirectory = info.isDirectory();
      }
      await launchFileManagerReveal(targetPath, isDirectory);
    },

    async search(
      projectId: string,
      searchOptions: PluginFsSearchOptions,
    ): Promise<PluginFsSearchResult | null> {
      const { root } = await resolveProjectRoot(projects, projectId);
      return runRipgrepSearch({
        projectRoot: root,
        query: searchOptions.query,
        caseSensitive: searchOptions.caseSensitive,
        regex: searchOptions.regex,
        wholeWord: searchOptions.wholeWord,
        include: searchOptions.include,
        exclude: searchOptions.exclude,
        maxMatches: searchOptions.maxMatches,
        isPathAllowed: (relPath) =>
          !isSensitiveProjectParts(relPath.split('/').filter(Boolean), { directory: false }),
      });
    },

    async listAllFiles(
      projectId: string,
      listOptions?: PluginFsListFilesOptions,
    ): Promise<PluginFsListFilesResult> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const maxFiles = Math.max(1, Math.min(20_000, Math.floor(listOptions?.maxFiles ?? 5_000)));
      const isAllowed = (relPath: string) =>
        !isSensitiveProjectParts(relPath.split('/').filter(Boolean), { directory: false });

      // 1. Primary: ripgrep --files (native, respects .gitignore, ~15-40ms).
      const rgResult = await runRipgrepListFiles({
        projectRoot: root,
        maxFiles,
        isPathAllowed: isAllowed,
      });
      if (rgResult) return rgResult;

      // 2. Fallback: git ls-files --cached --others --exclude-standard (respects .gitignore).
      try {
        const { stdout } = await execFileAsync(
          'git',
          ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
          { cwd: root, maxBuffer: 8 * 1024 * 1024, timeout: 5_000, windowsHide: true },
        );
        const files: string[] = [];
        let truncated = false;
        for (const rawEntry of stdout.split('\0')) {
          const entry = rawEntry.trim();
          if (!entry) continue;
          const relPosix = entry.split(sep).join('/');
          if (!isAllowed(relPosix)) continue;
          if (files.length >= maxFiles) {
            truncated = true;
            break;
          }
          files.push(relPosix);
        }
        return { files, truncated, engine: 'git' };
      } catch {
        // Not a git repo or git unavailable -> parallel host-side walk.
      }

      // 3. Last resort: bounded-concurrency host-side readdir (zero per-dir IPC overhead).
      const files: string[] = [];
      let truncated = false;
      const queue: Array<{ absDir: string; relDir: string; depth: number }> = [
        { absDir: root, relDir: '', depth: 0 },
      ];
      const MAX_DEPTH = 14;
      const CONCURRENCY = 16;

      while (queue.length > 0 && !truncated) {
        const batch = queue.splice(0, CONCURRENCY);
        const settled = await Promise.all(
          batch.map(async (item) => {
            try {
              const entries = await readdir(item.absDir, { withFileTypes: true });
              return { item, entries };
            } catch {
              return { item, entries: [] };
            }
          }),
        );
        for (const { item, entries } of settled) {
          if (truncated) break;
          for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            const relPosix = item.relDir ? `${item.relDir}/${entry.name}` : entry.name;
            const parts = relPosix.split('/').filter(Boolean);
            if (isSensitiveProjectParts(parts, { directory: entry.isDirectory() })) continue;
            if (entry.isDirectory()) {
              if (item.depth < MAX_DEPTH) {
                queue.push({
                  absDir: join(item.absDir, entry.name),
                  relDir: relPosix,
                  depth: item.depth + 1,
                });
              }
            } else if (entry.isFile()) {
              if (files.length >= maxFiles) {
                truncated = true;
                break;
              }
              files.push(relPosix);
            }
          }
        }
      }
      if (!truncated && queue.length > 0 && files.length >= maxFiles) {
        truncated = true;
      }
      return { files, truncated, engine: 'walk' };
    },
  };
}
