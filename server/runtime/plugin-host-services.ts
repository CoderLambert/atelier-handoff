/**
 * @file 组合根装配 Tier 2 受信宿主插件的能力服务适配器（fs / git / credentials / workspace / terminal）。
 * @implementation 复用 resolveProjectPath + isSensitiveProjectParts 防误用护栏、DevelopmentWorktrees.writeCheckout 的 inUse/ownerPluginId/released 写租约、按插件分文件 AES-256-GCM 串行加密凭据库、secret-redaction 脱敏注册与编程式插件 PTY 管理器，保持 server/modules/plugins 零跨模块环依赖。
 * @updated 2026-12-26T01:19:00-06:00
 */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { watch as chokidarWatch, type FSWatcher } from 'chokidar';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { runRipgrepListFiles, runRipgrepSearch } from './ripgrep-search.js';

const execFileAsync = promisify(execFile);

export interface FileManagerRevealCommand {
  readonly command: string;
  readonly args: readonly string[];
}

export function buildFileManagerRevealCommand(
  platform: NodeJS.Platform,
  targetPath: string,
  isDirectory: boolean,
): FileManagerRevealCommand {
  if (platform === 'darwin') {
    return isDirectory
      ? { command: 'open', args: [targetPath] }
      : { command: 'open', args: ['-R', targetPath] };
  }
  if (platform === 'win32') {
    return isDirectory
      ? { command: 'explorer.exe', args: [targetPath] }
      : { command: 'explorer.exe', args: [`/select,${targetPath}`] };
  }
  return {
    command: 'xdg-open',
    args: [isDirectory ? targetPath : dirname(targetPath)],
  };
}

function launchFileManagerReveal(targetPath: string, isDirectory: boolean): Promise<void> {
  const spec = buildFileManagerRevealCommand(process.platform, targetPath, isDirectory);
  return new Promise<void>((resolveLaunch, rejectLaunch) => {
    let child;
    try {
      child = spawn(spec.command, [...spec.args], {
        detached: true,
        stdio: 'ignore',
        shell: false,
      });
    } catch (err) {
      rejectLaunch(
        new AppError(
          'FILE_UNAVAILABLE',
          err instanceof Error ? err.message : '无法打开系统文件管理器。',
          500,
        ),
      );
      return;
    }
    child.once('error', (err) => {
      rejectLaunch(
        new AppError(
          'FILE_UNAVAILABLE',
          err instanceof Error ? err.message : '无法打开系统文件管理器。',
          500,
        ),
      );
    });
    child.once('spawn', () => {
      child.unref();
      resolveLaunch();
    });
  });
}

import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rm,
  rmdir,
  unlink,
} from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import { DEFAULT_PLUGIN_EXECUTION_POLICY, pluginIdSchema } from '#shared/plugins/index.js';
import type { Project } from '#shared/types.js';
import {
  isSensitiveProjectParts,
  resolveProjectPath,
  resolveProjectReadTarget,
} from '#server/infra/attachments/files.js';
import { openReadOnly, renameWithRetry } from '#server/infra/platform/fs-safe.js';
import { canonicalPathAsync, isPathInside } from '#server/infra/platform/path.js';
import { registerSecretSource } from '#server/infra/tools/secret-redaction.js';
import {
  gitDiffDisplayOptions,
  gitLogRecordFormat,
  LocalGit,
  parseGitLogRecords,
  readableDiff,
  readGitStatus,
  type DevelopmentWorktrees,
} from '#server/modules/git/index.js';
import {
  createHostServiceContainer,
  type HostServiceContainer,
  type PluginFsDirEntry,
  type PluginFsListFilesOptions,
  type PluginFsListFilesResult,
  type PluginFsSearchOptions,
  type PluginFsSearchResult,
  type PluginFsStatResult,
  type PluginFsWatchEvent,
  type PluginFsWatchHandle,
  type PluginHostCredentialsPort,
  type PluginHostFsPort,
  type PluginHostGitPort,
  type PluginHostWorkspacePort,
  type PluginLifecycleService,
  type PluginResourceScope,
  type PluginWorkspaceEvent,
} from '#server/modules/plugins/index.js';
import type { TerminalProcessProvider } from '#server/modules/terminal/index.js';
import { createPluginHostTerminalAdapter } from './plugin-terminal-manager.js';
import { createPluginHostPluginDataAdapter } from './plugin-data-adapter.js';

export const MAX_PLUGIN_FS_READ_BYTES = 2 * 1024 * 1024;
export const MAX_PLUGIN_FS_RM_ENTRIES = 10_000;
export const MAX_PLUGIN_FS_RM_DEPTH = 64;
export const MAX_PLUGIN_WATCHERS_PER_PLUGIN = 16;
export const PLUGIN_MASTER_KEY_ENV = 'ATELIER_PLUGIN_MASTER_KEY';
const SECRET_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const MASTER_KEY_64_HEX = /^[a-f0-9]{64}$/iu;

export interface PluginHostProjectLookup {
  getProject(projectId: string): Project | undefined;
}

export interface PluginHostFsAuditEntry {
  pluginId: string;
  projectId: string;
  operation: 'writeFile' | 'mkdir' | 'rename' | 'unlink' | 'rm' | 'copy';
  path: string;
  bytesWritten?: number;
}

const matchesResourceScope = (projectId: string, scope?: PluginResourceScope): boolean =>
  !scope
    ? true
    : scope.projectId
      ? projectId === scope.projectId
      : scope.shouldAffectProject
        ? scope.shouldAffectProject(projectId)
        : true;

async function resolveProjectRoot(
  projects: PluginHostProjectLookup,
  projectId: string,
): Promise<{ project: Project; root: string }> {
  const project = projects.getProject(projectId);
  if (!project) {
    throw new AppError('PROJECT_NOT_FOUND', `未找到项目「${projectId}」。`, 404);
  }
  const root = await realpath(project.path).catch(() => {
    throw new AppError('PROJECT_UNAVAILABLE', '绑定项目目录不存在或不可访问。', 409);
  });
  return { project, root };
}

function assertNonRootPath(root: string, targetPath: string): string {
  const rel = relative(root, targetPath);
  if (!rel) {
    throw new AppError('PATH_DENIED', '禁止对项目根目录执行此操作。', 403);
  }
  return rel;
}

function assertNotTopLevelClaudeDir(relPath: string): void {
  const parts = relPath.split(sep).filter(Boolean);
  if (parts.length === 1 && parts[0]?.toLowerCase() === '.claude') {
    throw new AppError('PATH_DENIED', '禁止重命名、替换或删除 .claude 敏感配置目录。', 403);
  }
}

async function atomicWriteNoFollow(targetPath: string, payload: Buffer): Promise<void> {
  const dir = dirname(targetPath);
  const tmpPath = join(dir, `.atelier-plugin-tmp-${process.pid}-${randomUUID()}`);
  const flags =
    constants.O_CREAT |
    constants.O_EXCL |
    constants.O_WRONLY |
    (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);
  const handle = await open(tmpPath, flags, 0o600);
  try {
    await handle.writeFile(payload);
    await handle.close();
    await chmod(tmpPath, 0o600).catch(() => undefined);
    await renameWithRetry(tmpPath, targetPath);
  } catch (error) {
    await handle.close().catch(() => undefined);
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

export function createPluginHostFsAdapter(options: {
  projects: PluginHostProjectLookup;
  dataDir: string;
  onAudit?: (entry: PluginHostFsAuditEntry) => void;
}): PluginHostFsPort {
  const { projects, dataDir, onAudit } = options;
  const resolvedDataDir = resolve(dataDir);
  const watchersByPlugin = new Map<string, Set<{ projectId: string; watcher: FSWatcher }>>();

  async function assertNotInDataDir(targetPath: string): Promise<void> {
    const [canonicalDataDir, canonicalTarget] = await Promise.all([
      canonicalPathAsync(dataDir),
      canonicalPathAsync(targetPath),
    ]);
    if (
      isPathInside(resolvedDataDir, targetPath) ||
      isPathInside(canonicalDataDir, targetPath) ||
      isPathInside(resolvedDataDir, canonicalTarget) ||
      isPathInside(canonicalDataDir, canonicalTarget)
    ) {
      throw new AppError('PATH_DENIED', '禁止插件写入应用内部数据目录。', 403);
    }
  }

  async function assertTargetDoesNotContainDataDir(targetPath: string): Promise<void> {
    const [canonicalDataDir, canonicalTarget] = await Promise.all([
      canonicalPathAsync(dataDir),
      canonicalPathAsync(targetPath),
    ]);
    if (
      isPathInside(targetPath, resolvedDataDir) ||
      isPathInside(targetPath, canonicalDataDir) ||
      isPathInside(canonicalTarget, resolvedDataDir) ||
      isPathInside(canonicalTarget, canonicalDataDir)
    ) {
      throw new AppError('PATH_DENIED', '目标目录包含应用内部数据目录，已拒绝删除。', 403);
    }
  }

  async function assertSafeRecursiveDeleteTree(root: string, targetDir: string): Promise<void> {
    const stack: Array<{ dir: string; depth: number }> = [{ dir: targetDir, depth: 0 }];
    let visited = 0;
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      if (current.depth > MAX_PLUGIN_FS_RM_DEPTH) {
        throw new AppError('INVALID_INPUT', '待删除目录层级过深，超过安全递归上限。', 400);
      }
      const entries = await readdir(current.dir, { withFileTypes: true });
      for (const entry of entries) {
        visited += 1;
        if (visited > MAX_PLUGIN_FS_RM_ENTRIES) {
          throw new AppError(
            'INVALID_INPUT',
            '待删除目录包含过多条目，超过单次递归删除上限。',
            400,
          );
        }
        const childPath = join(current.dir, entry.name);
        if (!isPathInside(root, childPath)) {
          throw new AppError('PATH_DENIED', '待删除子树路径超出授权项目范围。', 403);
        }
        const info = await lstat(childPath);
        if (info.isSymbolicLink()) {
          throw new AppError('PATH_DENIED', '禁止递归删除包含符号链接的目录。', 403);
        }
        if (info.isFile() && info.nlink !== 1) {
          throw new AppError('PATH_DENIED', '禁止删除包含多硬链接文件的目录。', 403);
        }
        if (!info.isFile() && !info.isDirectory()) {
          throw new AppError('PATH_DENIED', '禁止删除包含特殊文件的目录。', 403);
        }
        const childRel = relative(root, childPath);
        const childParts = childRel.split(sep).filter(Boolean);
        if (isSensitiveProjectParts(childParts, { directory: info.isDirectory() })) {
          throw new AppError(
            'PATH_DENIED',
            '目录内包含凭据、内部数据或受保护子目录，已拒绝删除。',
            403,
          );
        }
        if (info.isDirectory()) {
          stack.push({ dir: childPath, depth: current.depth + 1 });
        }
      }
    }
  }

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
      options: PluginFsSearchOptions,
    ): Promise<PluginFsSearchResult | null> {
      const { root } = await resolveProjectRoot(projects, projectId);
      return runRipgrepSearch({
        projectRoot: root,
        query: options.query,
        caseSensitive: options.caseSensitive,
        regex: options.regex,
        wholeWord: options.wholeWord,
        include: options.include,
        exclude: options.exclude,
        maxMatches: options.maxMatches,
        isPathAllowed: (relPath) =>
          !isSensitiveProjectParts(relPath.split('/').filter(Boolean), { directory: false }),
      });
    },

    async listAllFiles(
      projectId: string,
      options?: PluginFsListFilesOptions,
    ): Promise<PluginFsListFilesResult> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const maxFiles = Math.max(1, Math.min(20_000, Math.floor(options?.maxFiles ?? 5_000)));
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

    async watch(
      pluginId: string,
      projectId: string,
      relativePath: string,
      onEvent: (event: PluginFsWatchEvent) => void,
    ): Promise<PluginFsWatchHandle> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { anyType: true });
      const targetInfo = await lstat(target);
      const targetIsFile = targetInfo.isFile();

      let bucket = watchersByPlugin.get(pluginId);
      if (!bucket) {
        bucket = new Set();
        watchersByPlugin.set(pluginId, bucket);
      }
      if (bucket.size >= MAX_PLUGIN_WATCHERS_PER_PLUGIN) {
        throw new AppError(
          'PLUGIN_WATCHER_LIMIT',
          `插件「${pluginId}」已达到文件监听句柄上限（${MAX_PLUGIN_WATCHERS_PER_PLUGIN}）。`,
          429,
        );
      }

      // Reuse chokidar@4 to handle cross-platform atomic save-and-rename without losing inodes.
      const watcher = chokidarWatch(target, {
        persistent: false,
        followSymlinks: false,
        ignoreInitial: true,
        depth: 0,
        atomic: 120,
        awaitWriteFinish: { stabilityThreshold: 60, pollInterval: 20 },
        ignored: (candidatePath) => {
          if (candidatePath === target) return false;
          const relCandidate = relative(root, candidatePath);
          const candidateParts = relCandidate.split(sep).filter(Boolean);
          return (
            candidateParts.includes('.git') ||
            candidateParts.includes('node_modules') ||
            isSensitiveProjectParts(candidateParts)
          );
        },
      });

      const emitIfAllowed = (changedPath: string, eventType: 'change' | 'rename') => {
        const changedAbs = targetIsFile ? target : resolve(changedPath);
        const rel = relative(root, changedAbs);
        if (!isPathInside(root, changedAbs)) return;
        const parts = rel.split(sep).filter(Boolean);
        if (parts.length === 0 || isSensitiveProjectParts(parts)) return;
        onEvent({ eventType, path: parts.join('/') });
      };

      watcher.on('change', (changedPath) => emitIfAllowed(changedPath, 'change'));
      watcher.on('add', (changedPath) => emitIfAllowed(changedPath, 'rename'));
      watcher.on('unlink', (changedPath) => emitIfAllowed(changedPath, 'rename'));

      const entry = { projectId, watcher };
      bucket.add(entry);

      let closed = false;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        void watcher.close();
        bucket?.delete(entry);
        if (bucket && bucket.size === 0 && watchersByPlugin.get(pluginId) === bucket) {
          watchersByPlugin.delete(pluginId);
        }
      };

      watcher.on('error', () => {
        cleanup();
      });

      return { close: cleanup };
    },

    async writeFile(
      pluginId: string,
      projectId: string,
      relativePath: string,
      content: string,
    ): Promise<{ bytesWritten: number }> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { create: true });
      await assertNotInDataDir(target);
      const parentRel = relative(root, dirname(target));
      if (parentRel) {
        await resolveProjectPath(root, parentRel, { directory: true });
      }
      const bytes = Buffer.from(content, 'utf8');
      if (bytes.length > MAX_PLUGIN_FS_READ_BYTES) {
        throw new AppError(
          'FILE_TOO_LARGE',
          `写入内容超过单文件大小上限（${MAX_PLUGIN_FS_READ_BYTES} 字节）。`,
          413,
        );
      }
      await atomicWriteNoFollow(target, bytes);
      onAudit?.({
        pluginId,
        projectId,
        operation: 'writeFile',
        path: relative(root, target),
        bytesWritten: bytes.length,
      });
      return { bytesWritten: bytes.length };
    },

    async mkdir(pluginId: string, projectId: string, relativePath: string): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, {
        directory: true,
        create: true,
      });
      const rel = assertNonRootPath(root, target);
      await assertNotInDataDir(target);
      await mkdir(target, { recursive: true });
      onAudit?.({
        pluginId,
        projectId,
        operation: 'mkdir',
        path: rel,
      });
    },

    async rename(
      pluginId: string,
      projectId: string,
      fromPath: string,
      toPath: string,
    ): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const source = await resolveProjectPath(root, fromPath, { anyType: true });
      const target = await resolveProjectPath(root, toPath, { anyType: true, create: true });
      const sourceRel = assertNonRootPath(root, source);
      const targetRel = assertNonRootPath(root, target);
      assertNotTopLevelClaudeDir(sourceRel);
      assertNotTopLevelClaudeDir(targetRel);
      const targetParentRel = relative(root, dirname(target));
      if (targetParentRel) {
        await resolveProjectPath(root, targetParentRel, { directory: true });
      }
      await assertNotInDataDir(source);
      await assertNotInDataDir(target);
      await assertTargetDoesNotContainDataDir(source);
      await assertTargetDoesNotContainDataDir(target);
      await renameWithRetry(source, target);
      onAudit?.({
        pluginId,
        projectId,
        operation: 'rename',
        path: `${sourceRel} -> ${targetRel}`,
      });
    },

    async copy(
      pluginId: string,
      projectId: string,
      fromPath: string,
      toPath: string,
    ): Promise<{ readonly kind: 'file' | 'directory'; readonly copiedCount: number }> {
      const MAX_COPY_ENTRIES = 500;
      const MAX_COPY_DEPTH = 32;
      const MAX_COPY_BYTES = 100 * 1024 * 1024;
      const { root } = await resolveProjectRoot(projects, projectId);
      const source = await resolveProjectPath(root, fromPath, { anyType: true });
      const target = await resolveProjectPath(root, toPath, { anyType: true, create: true });
      const sourceRel = assertNonRootPath(root, source);
      const targetRel = assertNonRootPath(root, target);
      assertNotTopLevelClaudeDir(sourceRel);
      assertNotTopLevelClaudeDir(targetRel);
      if (source === target || isPathInside(source, target)) {
        throw new AppError('INVALID_INPUT', '不能将目录复制到自身或其子目录中。', 400);
      }
      const targetParentRel = relative(root, dirname(target));
      if (targetParentRel) {
        await resolveProjectPath(root, targetParentRel, { directory: true });
      }
      await assertNotInDataDir(source);
      await assertNotInDataDir(target);

      const sourceInfo = await lstat(source);
      if (sourceInfo.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', '不支持复制符号链接。', 403);
      }
      let targetExists = false;
      try {
        await lstat(target);
        targetExists = true;
      } catch (err) {
        if (!isErrnoException(err) || err.code !== 'ENOENT') throw err;
      }
      if (targetExists) {
        throw new AppError('ALREADY_EXISTS', '目标路径已存在。', 409);
      }

      if (sourceInfo.isFile()) {
        if (sourceInfo.size > MAX_COPY_BYTES) {
          throw new AppError(
            'FILE_TOO_LARGE',
            `待复制文件大小超过单次复制上限（${MAX_COPY_BYTES} 字节）。`,
            413,
          );
        }
        await copyFile(source, target, constants.COPYFILE_EXCL);
        onAudit?.({
          pluginId,
          projectId,
          operation: 'copy',
          path: `${sourceRel} -> ${targetRel}`,
        });
        return { kind: 'file', copiedCount: 1 };
      }

      if (!sourceInfo.isDirectory()) {
        throw new AppError('INVALID_INPUT', '仅支持复制普通文件或目录。', 400);
      }

      // Pre-scan entire tree before mutating disk so limits & security violations fail atomically.
      const dirsToCreate: string[] = [];
      const filesToCopy: Array<{ readonly src: string; readonly dst: string }> = [];
      const stack: Array<{
        readonly srcDir: string;
        readonly dstDir: string;
        readonly depth: number;
      }> = [{ srcDir: source, dstDir: target, depth: 0 }];
      let scannedEntries = 0;
      let scannedBytes = 0;

      while (stack.length > 0) {
        const current = stack.pop();
        if (!current) continue;
        if (current.depth > MAX_COPY_DEPTH) {
          throw new AppError('PATH_DENIED', '目录层级过深，已拒绝复制。', 400);
        }
        const entries = await readdir(current.srcDir, { withFileTypes: true });
        for (const entry of entries) {
          scannedEntries += 1;
          if (scannedEntries > MAX_COPY_ENTRIES) {
            throw new AppError(
              'INVALID_INPUT',
              `目录内条目数超过单次复制上限（最多 ${MAX_COPY_ENTRIES} 项）。`,
              413,
            );
          }
          const srcChild = join(current.srcDir, entry.name);
          const dstChild = join(current.dstDir, entry.name);
          const srcChildRel = relative(root, srcChild);
          const srcParts = srcChildRel ? srcChildRel.split(sep).filter(Boolean) : [];
          if (entry.isSymbolicLink()) {
            throw new AppError('PATH_DENIED', '目录内包含符号链接，已拒绝复制。', 403);
          }
          if (isSensitiveProjectParts(srcParts, { directory: entry.isDirectory() })) {
            throw new AppError('PATH_DENIED', '目录内包含受保护或敏感路径，已拒绝复制。', 403);
          }
          await assertNotInDataDir(srcChild);
          if (entry.isDirectory()) {
            dirsToCreate.push(dstChild);
            stack.push({ srcDir: srcChild, dstDir: dstChild, depth: current.depth + 1 });
          } else if (entry.isFile()) {
            const fileInfo = await lstat(srcChild);
            scannedBytes += fileInfo.size;
            if (scannedBytes > MAX_COPY_BYTES) {
              throw new AppError(
                'FILE_TOO_LARGE',
                `目录内文件总大小超过单次复制上限（${MAX_COPY_BYTES} 字节）。`,
                413,
              );
            }
            filesToCopy.push({ src: srcChild, dst: dstChild });
          }
        }
      }

      await mkdir(target);
      try {
        for (const dirPath of dirsToCreate) {
          await mkdir(dirPath);
        }
        for (const pair of filesToCopy) {
          await copyFile(pair.src, pair.dst, constants.COPYFILE_EXCL);
        }
      } catch (err) {
        await rm(target, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }

      onAudit?.({
        pluginId,
        projectId,
        operation: 'copy',
        path: `${sourceRel} -> ${targetRel}`,
      });
      return { kind: 'directory', copiedCount: filesToCopy.length };
    },

    async unlink(pluginId: string, projectId: string, relativePath: string): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath);
      await assertNotInDataDir(target);
      await unlink(target);
      onAudit?.({
        pluginId,
        projectId,
        operation: 'unlink',
        path: relative(root, target),
      });
    },

    async rm(
      pluginId: string,
      projectId: string,
      relativePath: string,
      rmOptions?: { readonly recursive?: boolean },
    ): Promise<void> {
      const { root } = await resolveProjectRoot(projects, projectId);
      const target = await resolveProjectPath(root, relativePath, { anyType: true });
      const rel = assertNonRootPath(root, target);
      assertNotTopLevelClaudeDir(rel);
      await assertNotInDataDir(target);
      await assertTargetDoesNotContainDataDir(target);
      const info = await lstat(target);
      if (info.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', '禁止删除符号链接。', 403);
      }
      if (info.isFile()) {
        await unlink(target);
      } else if (info.isDirectory()) {
        if (rmOptions?.recursive) {
          await assertSafeRecursiveDeleteTree(root, target);
          await rm(target, { recursive: true, force: false });
        } else {
          try {
            await rmdir(target);
          } catch (error) {
            if (
              isErrnoException(error) &&
              (error.code === 'ENOTEMPTY' || error.code === 'EEXIST')
            ) {
              throw new AppError('DIR_NOT_EMPTY', '目录非空，需启用递归删除后再执行。', 409);
            }
            throw error;
          }
        }
      } else {
        throw new AppError('PATH_DENIED', '不支持删除特殊文件。', 403);
      }
      onAudit?.({
        pluginId,
        projectId,
        operation: 'rm',
        path: rel,
      });
    },

    closeWatchersForPlugin(pluginId: string, scope?: PluginResourceScope): void {
      const bucket = watchersByPlugin.get(pluginId);
      if (!bucket) return;
      for (const entry of [...bucket]) {
        if (!matchesResourceScope(entry.projectId, scope)) continue;
        entry.watcher.close();
        bucket.delete(entry);
      }
      if (bucket.size === 0) watchersByPlugin.delete(pluginId);
    },

    closeAllWatchers(): void {
      for (const bucket of watchersByPlugin.values()) {
        for (const entry of bucket) {
          entry.watcher.close();
        }
        bucket.clear();
      }
      watchersByPlugin.clear();
    },
  };
}

export function createPluginHostGitAdapter(options: {
  projects: PluginHostProjectLookup;
  worktrees: Pick<DevelopmentWorktrees, 'activeWriteSummary' | 'writeCheckout'>;
}): PluginHostGitPort {
  const { projects, worktrees } = options;

  return {
    async status(projectId: string) {
      const { root } = await resolveProjectRoot(projects, projectId);
      let git: LocalGit;
      try {
        git = await LocalGit.open(root);
      } catch (error) {
        if (error instanceof AppError && error.code === 'GIT_NOT_REPOSITORY') {
          return { isRepository: false, branch: '', files: [] };
        }
        throw error;
      }
      const [status, branch] = await Promise.all([
        readGitStatus(git),
        git.text(['branch', '--show-current'], { allowExit: [1] }).then((v) => v.trim()),
      ]);
      return {
        isRepository: true,
        branch,
        files: status.files.map((file) => ({
          path: file.path,
          indexStatus: file.index,
          workingTreeStatus: file.worktree,
        })),
      };
    },

    async diff(projectId: string, relativePath?: string) {
      const { root } = await resolveProjectRoot(projects, projectId);
      const git = await LocalGit.open(root);
      if (relativePath) {
        const target = await resolveProjectPath(root, relativePath, { anyType: true });
        const rel = relative(root, target);
        return git.text(['diff', '--', rel]);
      }
      return git.text(['diff']);
    },

    async log(
      projectId: string,
      limit = 20,
      options?: { readonly path?: string; readonly skip?: number },
    ) {
      const { root } = await resolveProjectRoot(projects, projectId);
      let git: LocalGit;
      try {
        git = await LocalGit.open(root);
      } catch (error) {
        if (error instanceof AppError && error.code === 'GIT_NOT_REPOSITORY') {
          return [];
        }
        throw error;
      }
      const head = await git.oid('HEAD');
      if (!head) return [];
      const bounded = Math.min(Math.max(Math.trunc(limit), 1), 100);
      const skip = Math.max(0, Math.trunc(options?.skip ?? 0));
      const logArgs = [
        'log',
        gitLogRecordFormat,
        '-z',
        `--max-count=${bounded}`,
        ...(skip > 0 ? [`--skip=${skip}`] : []),
      ];
      if (options?.path && options.path.trim()) {
        const target = await resolveProjectPath(root, options.path.trim(), { anyType: true });
        const rel = relative(root, target);
        logArgs.push('--follow', head, '--', rel);
      } else {
        logArgs.push(head, '--');
      }
      const raw = await git.text(logArgs, { allowExit: [1] });
      if (!raw) return [];
      return parseGitLogRecords(raw).map((commit) => ({
        oid: commit.oid,
        summary: commit.subject,
        author: commit.author,
        authoredAt: commit.date,
      }));
    },

    async commitDiff(
      projectId: string,
      oid: string,
      options?: { readonly path?: string; readonly compareWithWorkingTree?: boolean },
    ) {
      const trimmedOid = typeof oid === 'string' ? oid.trim() : '';
      if (!/^[0-9a-f]{4,40}$/iu.test(trimmedOid)) {
        throw new AppError('INVALID_INPUT', '无效的提交 OID。', 400);
      }
      const { root } = await resolveProjectRoot(projects, projectId);
      const git = await LocalGit.open(root);
      const resolvedOid = await git.oid(trimmedOid);
      if (!resolvedOid) {
        throw new AppError('NOT_FOUND', '未找到对应的 Git 提交。', 404);
      }

      const parseNameStatusZ = (raw: string): { status: string; path: string }[] => {
        const tokens = raw.split('\0');
        const out: { status: string; path: string }[] = [];
        const seen = new Set<string>();
        let i = 0;
        while (i < tokens.length) {
          const statusToken = (tokens[i++] ?? '').trim();
          if (!statusToken) continue;
          const statusCode = statusToken.slice(0, 1) || 'M';
          if (statusCode === 'R' || statusCode === 'C') {
            i += 1; // skip oldPath
            const newPath = (tokens[i++] ?? '').replace(/\\/gu, '/');
            if (newPath && !seen.has(newPath)) {
              seen.add(newPath);
              out.push({ status: statusCode, path: newPath });
            }
          } else {
            const filePath = (tokens[i++] ?? '').replace(/\\/gu, '/');
            if (filePath && !seen.has(filePath)) {
              seen.add(filePath);
              out.push({ status: statusCode, path: filePath });
            }
          }
        }
        return out;
      };

      if (options?.path && options.path.trim()) {
        const target = await resolveProjectPath(root, options.path.trim(), { anyType: true });
        const rel = relative(root, target).replace(/\\/gu, '/');
        let historicalPath = rel;
        let fileStatus = 'M';

        const directStatusRaw = await git.text(
          [
            'show',
            '--format=',
            '--name-status',
            '-z',
            '--diff-merges=first-parent',
            '-M',
            resolvedOid,
            '--',
            rel,
          ],
          { allowExit: [1] },
        );
        const directEntries = parseNameStatusZ(directStatusRaw);
        if (directEntries.length > 0 && directEntries[0]) {
          fileStatus = directEntries[0].status;
          historicalPath = directEntries[0].path;
        } else {
          // Resolve pre-rename historical path via --follow when viewing an older commit of a renamed file.
          const head = await git.oid('HEAD');
          if (head) {
            const followRaw = await git.text(
              [
                'log',
                '--follow',
                '--format=%H',
                '--name-status',
                '-z',
                '--max-count=500',
                head,
                '--',
                rel,
              ],
              { allowExit: [1] },
            );
            const tokens = followRaw.split('\0');
            for (let idx = 0; idx < tokens.length; idx += 1) {
              const token = (tokens[idx] ?? '').trim();
              if (token === resolvedOid) {
                const statusToken = (tokens[idx + 1] ?? '').trim();
                const code = statusToken.slice(0, 1) || 'M';
                if (code === 'R' || code === 'C') {
                  const newPath = (tokens[idx + 3] ?? '').replace(/\\/gu, '/');
                  if (newPath) historicalPath = newPath;
                } else {
                  const pth = (tokens[idx + 2] ?? '').replace(/\\/gu, '/');
                  if (pth) historicalPath = pth;
                }
                fileStatus = code;
                break;
              }
            }
          }
        }

        const rawDiff = options.compareWithWorkingTree
          ? await git.text(
              [
                'diff',
                ...gitDiffDisplayOptions,
                '-M',
                resolvedOid,
                '--',
                ...(historicalPath !== rel ? [historicalPath, rel] : [rel]),
              ],
              { allowExit: [1] },
            )
          : await git.text(
              [
                'show',
                '--format=',
                '--diff-merges=first-parent',
                ...gitDiffDisplayOptions,
                '-M',
                resolvedOid,
                '--',
                historicalPath,
              ],
              { allowExit: [1] },
            );
        const parsed = readableDiff(rawDiff);
        return {
          oid: resolvedOid,
          diff: parsed.text,
          binary: parsed.binary,
          files: [{ status: fileStatus, path: historicalPath }],
        };
      }

      const [rawDiff, nameStatusRaw] = await Promise.all([
        git.text(
          [
            'show',
            '--format=',
            '--diff-merges=first-parent',
            ...gitDiffDisplayOptions,
            '-M',
            resolvedOid,
            '--',
          ],
          { allowExit: [1] },
        ),
        git.text(
          [
            'show',
            '--format=',
            '--name-status',
            '-z',
            '--diff-merges=first-parent',
            '-M',
            resolvedOid,
            '--',
          ],
          { allowExit: [1] },
        ),
      ]);
      const parsed = readableDiff(rawDiff);
      return {
        oid: resolvedOid,
        diff: parsed.text,
        binary: parsed.binary,
        files: parseNameStatusZ(nameStatusRaw),
      };
    },

    async stage(pluginId: string, projectId: string, paths: readonly string[]) {
      if (paths.length === 0) {
        throw new AppError('INVALID_INPUT', '请至少提供一个要暂存的文件路径。', 400);
      }
      const { project, root } = await resolveProjectRoot(projects, projectId);
      const safeRelPaths: string[] = [];
      for (const path of paths) {
        const target = await resolveProjectPath(root, path, { anyType: true, create: true });
        safeRelPaths.push(assertNonRootPath(root, target));
      }
      await worktrees.writeCheckout(
        project,
        project.id,
        async (git) => {
          await git.run(['add', '--', ...safeRelPaths]);
        },
        pluginId,
      );
    },

    async commit(pluginId: string, projectId: string, message: string) {
      const trimmed = message.trim();
      if (!trimmed) {
        throw new AppError('INVALID_INPUT', '提交说明不能为空。', 400);
      }
      const { project } = await resolveProjectRoot(projects, projectId);
      return worktrees.writeCheckout(
        project,
        project.id,
        async (git) => {
          await git.run(['commit', '-m', trimmed]);
          const oid = (await git.text(['rev-parse', 'HEAD'])).trim();
          return { oid };
        },
        pluginId,
      );
    },

    activeWriteCount(pluginId, scope) {
      return worktrees.activeWriteSummary({
        ...scope,
        ownerPluginId: pluginId,
      }).activeCount;
    },
  };
}

export function createPluginHostCredentialsAdapter(options: {
  dataDir: string;
  masterKey?: Buffer;
  env?: NodeJS.ProcessEnv;
}): PluginHostCredentialsPort & { dispose(): void; keySource: 'desktop-memory' | 'web-file' } {
  const secretsDir = join(options.dataDir, 'plugin-secrets');
  const webKeyFile = join(options.dataDir, '.plugin-master.key');
  const envRef = options.env ?? process.env;

  let cachedMasterKey: Buffer | undefined = options.masterKey;
  let keySource: 'desktop-memory' | 'web-file' = options.masterKey ? 'desktop-memory' : 'web-file';
  if (!cachedMasterKey && Object.hasOwn(envRef, PLUGIN_MASTER_KEY_ENV)) {
    const rawHex = envRef[PLUGIN_MASTER_KEY_ENV] ?? '';
    delete envRef[PLUGIN_MASTER_KEY_ENV];
    if (!MASTER_KEY_64_HEX.test(rawHex)) {
      throw new AppError(
        'PLUGIN_CREDENTIAL_CONFIG_INVALID',
        `${PLUGIN_MASTER_KEY_ENV} 必须为 64 位十六进制密钥。`,
        500,
      );
    }
    cachedMasterKey = Buffer.from(rawHex, 'hex');
    keySource = 'desktop-memory';
  }

  let masterKeyPromise: Promise<Buffer> | undefined;
  const pluginLocks = new Map<string, Promise<unknown>>();

  function withPluginLock<T>(pluginId: string, work: () => Promise<T>): Promise<T> {
    const previous = pluginLocks.get(pluginId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(work);
    const tracked = run
      .catch(() => undefined)
      .finally(() => {
        if (pluginLocks.get(pluginId) === tracked) {
          pluginLocks.delete(pluginId);
        }
      });
    pluginLocks.set(pluginId, tracked);
    return run;
  }

  // Track active secret values per plugin for mandatory log/output redaction.
  const redactionValuesByPlugin = new Map<string, Map<string, string>>();
  const unregisterRedaction = registerSecretSource(() => {
    const values: string[] = [];
    for (const entries of redactionValuesByPlugin.values()) {
      for (const value of entries.values()) {
        if (value.length >= 4) values.push(value);
      }
    }
    return values;
  });

  const assertSafePluginId = (pluginId: string): string => {
    const parsed = pluginIdSchema.safeParse(pluginId);
    if (!parsed.success) throw new AppError('INVALID_INPUT', `非法插件标识：${pluginId}`, 400);
    return parsed.data;
  };
  const assertSafeSecretKey = (key: string): string => {
    if (!SECRET_KEY_PATTERN.test(key))
      throw new AppError('INVALID_INPUT', `非法凭据键名：${key}`, 400);
    return key;
  };

  async function resolveMasterKey(): Promise<Buffer> {
    if (cachedMasterKey) return cachedMasterKey;
    if (!masterKeyPromise) {
      masterKeyPromise = (async () => {
        await mkdir(options.dataDir, { recursive: true, mode: 0o700 });
        try {
          const existing = (await readFile(webKeyFile, 'utf8')).trim();
          if (!MASTER_KEY_64_HEX.test(existing)) {
            throw new AppError(
              'PLUGIN_CREDENTIAL_CONFIG_INVALID',
              '本地插件主密钥文件已损坏，拒绝覆盖以免破坏已有凭据。',
              500,
            );
          }
          cachedMasterKey = Buffer.from(existing, 'hex');
          return cachedMasterKey;
        } catch (error) {
          if (!isErrnoException(error) || error.code !== 'ENOENT') throw error;
        }
        const generated = randomBytes(32);
        await atomicWriteNoFollow(webKeyFile, Buffer.from(generated.toString('hex'), 'utf8'));
        await chmod(webKeyFile, 0o600).catch(() => undefined);
        cachedMasterKey = generated;
        return cachedMasterKey;
      })().finally(() => {
        masterKeyPromise = undefined;
      });
    }
    return masterKeyPromise;
  }

  function secretFilePath(pluginId: string): string {
    return join(secretsDir, `${assertSafePluginId(pluginId)}.enc`);
  }

  async function readStoreMap(pluginId: string): Promise<Record<string, string>> {
    const filePath = secretFilePath(pluginId);
    let raw: Buffer;
    try {
      raw = await readFile(filePath);
    } catch (error) {
      if (isErrnoException(error) && error.code === 'ENOENT') return {};
      throw error;
    }
    if (raw.length < 28) {
      throw new AppError('PLUGIN_CREDENTIAL_CORRUPT', '插件凭据文件已损坏。', 500);
    }
    const key = await resolveMasterKey();
    const [iv, authTag, ciphertext] = [raw.subarray(0, 12), raw.subarray(12, 28), raw.subarray(28)];
    const aad = Buffer.from(`${DEFAULT_PLUGIN_EXECUTION_POLICY.aadPrefix}:${pluginId}`, 'utf8');
    const decrypt = (useAad: boolean): Record<string, string> => {
      const d = createDecipheriv('aes-256-gcm', key, iv).setAuthTag(authTag);
      if (useAad) d.setAAD(aad);
      return JSON.parse(
        Buffer.concat([d.update(ciphertext), d.final()]).toString('utf8'),
      ) as Record<string, string>;
    };
    let parsed: Record<string, string>;
    let migrated = false;
    try {
      parsed = decrypt(true);
    } catch {
      try {
        parsed = decrypt(false);
        migrated = true;
      } catch {
        throw new AppError('PLUGIN_CREDENTIAL_CORRUPT', '插件凭据文件已损坏或主密钥不匹配。', 500);
      }
    }
    if (migrated) await writeStoreMap(pluginId, parsed);
    redactionValuesByPlugin.set(pluginId, new Map<string, string>(Object.entries(parsed)));
    return parsed;
  }

  async function writeStoreMap(pluginId: string, map: Record<string, string>): Promise<void> {
    const filePath = secretFilePath(pluginId);
    await mkdir(secretsDir, { recursive: true, mode: 0o700 });
    await chmod(secretsDir, 0o700).catch(() => undefined);
    const key = await resolveMasterKey();
    const iv = randomBytes(12);
    const aad = Buffer.from(`${DEFAULT_PLUGIN_EXECUTION_POLICY.aadPrefix}:${pluginId}`, 'utf8');
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(map), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const payload = Buffer.concat([iv, authTag, ciphertext]);
    await atomicWriteNoFollow(filePath, payload);
    await chmod(filePath, 0o600).catch(() => undefined);
    redactionValuesByPlugin.set(pluginId, new Map(Object.entries(map)));
  }

  return {
    keySource,
    get: (pluginId: string, key: string) => {
      const [id, k] = [assertSafePluginId(pluginId), assertSafeSecretKey(key)];
      return withPluginLock(id, async () => {
        const map = await readStoreMap(id);
        return Object.hasOwn(map, k) ? (map[k] ?? null) : null;
      });
    },
    set: (pluginId: string, key: string, value: string) => {
      const [id, k] = [assertSafePluginId(pluginId), assertSafeSecretKey(key)];
      return withPluginLock(id, async () => {
        const map = await readStoreMap(id);
        map[k] = value;
        await writeStoreMap(id, map);
      });
    },
    delete: (pluginId: string, key: string) => {
      const [id, k] = [assertSafePluginId(pluginId), assertSafeSecretKey(key)];
      return withPluginLock(id, async () => {
        const map = await readStoreMap(id);
        if (!Object.hasOwn(map, k)) return false;
        delete map[k];
        await writeStoreMap(id, map);
        return true;
      });
    },
    listKeys: (pluginId: string) => {
      const id = assertSafePluginId(pluginId);
      return withPluginLock(id, async () => Object.keys(await readStoreMap(id)).sort());
    },
    clearPlugin: (pluginId: string) => {
      const id = assertSafePluginId(pluginId);
      return withPluginLock(id, () => {
        redactionValuesByPlugin.delete(id);
        return rm(secretFilePath(id), { force: true }).catch(() => undefined);
      });
    },

    dispose() {
      unregisterRedaction();
      redactionValuesByPlugin.clear();
    },
  };
}

export function createPluginHostWorkspaceAdapter(options: {
  projects: PluginHostProjectLookup;
}): PluginHostWorkspacePort & { emit(event: PluginWorkspaceEvent): void } {
  const listenersByProject = new Map<
    string,
    Set<{ pluginId: string; listener: (event: PluginWorkspaceEvent) => void }>
  >();

  return {
    async getActiveProject(projectId: string) {
      const p = options.projects.getProject(projectId);
      return p ? { id: p.id, name: p.name } : null;
    },

    onEvent(pluginId: string, projectId: string, listener: (event: PluginWorkspaceEvent) => void) {
      const bucket = listenersByProject.get(projectId) ?? new Set();
      listenersByProject.set(projectId, bucket);
      const entry = { pluginId, listener };
      bucket.add(entry);
      let removed = false;
      return () => {
        if (removed) return;
        removed = true;
        bucket.delete(entry);
        if (bucket.size === 0 && listenersByProject.get(projectId) === bucket)
          listenersByProject.delete(projectId);
      };
    },
    clearListenersForPlugin(pluginId: string, scope?: PluginResourceScope) {
      for (const [projectId, bucket] of [...listenersByProject.entries()]) {
        if (!matchesResourceScope(projectId, scope)) continue;
        for (const entry of [...bucket]) if (entry.pluginId === pluginId) bucket.delete(entry);
        if (bucket.size === 0) listenersByProject.delete(projectId);
      }
    },
    clearAllListeners() {
      for (const bucket of listenersByProject.values()) bucket.clear();
      listenersByProject.clear();
    },

    emit(event: PluginWorkspaceEvent) {
      const bucket = listenersByProject.get(event.projectId);
      if (!bucket) return;
      for (const entry of [...bucket]) {
        try {
          entry.listener(event);
        } catch (err) {
          console.warn(`[plugin-host-services] listener failed (${entry.pluginId}):`, err);
        }
      }
    },
  };
}

export interface PluginHostServicesRuntime {
  readonly container: HostServiceContainer;
  readonly credentials: ReturnType<typeof createPluginHostCredentialsAdapter>;
  readonly workspace: ReturnType<typeof createPluginHostWorkspaceAdapter>;
  readonly terminal: ReturnType<typeof createPluginHostTerminalAdapter>;
  readonly pluginData: ReturnType<typeof createPluginHostPluginDataAdapter>;
  dispose(): void;
}

export function createPluginHostServicesRuntime(options: {
  dataDir: string;
  lifecycle: PluginLifecycleService;
  projects: PluginHostProjectLookup;
  worktrees: Pick<DevelopmentWorktrees, 'activeWriteSummary' | 'writeCheckout'> & {
    reserveTerminal?: (path: string) => { isActive(): boolean; release(): void };
  };
  terminalSupported?: boolean;
  terminalProcessProvider?: TerminalProcessProvider;
  masterKey?: Buffer;
  onFsAudit?: (entry: PluginHostFsAuditEntry) => void;
}): PluginHostServicesRuntime {
  const fs = createPluginHostFsAdapter({
    projects: options.projects,
    dataDir: options.dataDir,
    onAudit: options.onFsAudit,
  });
  const git = createPluginHostGitAdapter({
    projects: options.projects,
    worktrees: options.worktrees,
  });
  const credentials = createPluginHostCredentialsAdapter({
    dataDir: options.dataDir,
    masterKey: options.masterKey,
  });
  const workspace = createPluginHostWorkspaceAdapter({
    projects: options.projects,
  });
  const terminal = createPluginHostTerminalAdapter({
    projects: options.projects,
    worktrees: options.worktrees.reserveTerminal
      ? { reserveTerminal: options.worktrees.reserveTerminal }
      : undefined,
    supported: options.terminalSupported,
    processProvider: options.terminalProcessProvider,
  });
  const pluginData = createPluginHostPluginDataAdapter({
    dataDir: options.dataDir,
  });
  const container = createHostServiceContainer({
    lifecycle: options.lifecycle,
    bindings: { fs, git, credentials, workspace, terminal, pluginData },
  });

  return {
    container,
    credentials,
    workspace,
    terminal,
    pluginData,
    dispose() {
      container.disposeAll();
      credentials.dispose();
    },
  };
}
