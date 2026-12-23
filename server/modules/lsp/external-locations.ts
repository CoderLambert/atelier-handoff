/**
 * @file 提供 @external/ 虚拟路径编解码、外部只读依赖白名单守卫与安全受控读取。
 * @implementation 强制 realpath 校验命中项目已登记的工具链只读根目录，无条件拒绝凭证文件/目录与宿主 $ATELIER_DATA_DIR，限制单文件 1 MB 并拦截二进制文件。
 * @updated 2026-12-22T04:10:00-08:00
 */
import { constants as fsConstants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';

export const EXTERNAL_VIRTUAL_PATH_PREFIX = '@external/';
export const MAX_EXTERNAL_FILE_BYTES = 1024 * 1024;
const BINARY_SNIFF_BYTES = 8192;

const DENIED_SEGMENT_NAMES = new Set([
  '.ssh',
  '.aws',
  '.gnupg',
  '.config',
  '.npmrc',
  '.netrc',
  '.pypirc',
]);

export function isExternalVirtualPath(filePath: string | null | undefined): boolean {
  return typeof filePath === 'string' && filePath.startsWith(EXTERNAL_VIRTUAL_PATH_PREFIX);
}

export function encodeExternalVirtualPath(absolutePath: string): string {
  const posix = absolutePath.replace(/\\/gu, '/');
  const winDrive = /^([A-Za-z]):\/(.*)$/u.exec(posix);
  if (winDrive && winDrive[1]) {
    return `${EXTERNAL_VIRTUAL_PATH_PREFIX}${winDrive[1].toLowerCase()}:/${winDrive[2] ?? ''}`;
  }
  const stripped = posix.replace(/^\/+/u, '');
  return `${EXTERNAL_VIRTUAL_PATH_PREFIX}${stripped}`;
}

export function decodeExternalVirtualPath(virtualPath: string): string | null {
  if (!isExternalVirtualPath(virtualPath)) return null;
  const rest = virtualPath.slice(EXTERNAL_VIRTUAL_PATH_PREFIX.length);
  if (!rest || rest.includes('\0')) return null;
  const normalized = rest.replace(/\\/gu, '/');
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '..')) return null;

  const winDrive = /^([A-Za-z]):\/(.*)$/u.exec(normalized);
  if (winDrive && winDrive[1]) {
    return `${winDrive[1].toLowerCase()}:/${winDrive[2] ?? ''}`;
  }
  return `/${normalized.replace(/^\/+/u, '')}`;
}

export function formatExternalDisplayPath(virtualPath: string): string {
  if (!isExternalVirtualPath(virtualPath)) return virtualPath;
  const decoded = decodeExternalVirtualPath(virtualPath);
  return decoded ?? virtualPath.slice(EXTERNAL_VIRTUAL_PATH_PREFIX.length);
}

export function isDeniedCredentialOrDataPath(targetPath: string, dataDir?: string): boolean {
  const normalizedTarget = resolve(targetPath);
  if (dataDir) {
    const normalizedDataDir = resolve(dataDir);
    if (
      pathsEqual(normalizedTarget, normalizedDataDir) ||
      isPathInside(normalizedDataDir, normalizedTarget)
    ) {
      return true;
    }
  }

  const posix = normalizedTarget.replace(/\\/gu, '/');
  const segments = posix.split('/').filter(Boolean);
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (DENIED_SEGMENT_NAMES.has(lower)) return true;
    if (lower === '.env' || lower.startsWith('.env.')) return true;
  }

  const fileLower = basename(normalizedTarget).toLowerCase();
  if (fileLower.endsWith('.pem') || fileLower.endsWith('.key')) {
    return true;
  }
  return false;
}

export function collectAllowedExternalReadRoots(options: {
  readonly serverId: string;
  readonly root: string;
  readonly projectRoot: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
}): string[] {
  const { serverId, root, projectRoot } = options;
  const env = options.env ?? process.env;
  const home = options.homeDir ?? homedir();
  const platform = options.platform ?? process.platform;
  const sep = platform === 'win32' ? ';' : ':';
  const roots: string[] = [];

  const push = (dir?: string) => {
    if (dir && dir.trim()) roots.push(resolve(dir));
  };

  if (serverId === 'go') {
    push(env.GOROOT);
    push(env.GOMODCACHE);
    for (const gp of (env.GOPATH ?? '').split(sep).filter(Boolean)) {
      push(join(gp, 'pkg', 'mod'));
    }
    if (home) push(join(home, 'go', 'pkg', 'mod'));
  } else if (serverId === 'rust') {
    push(env.CARGO_HOME ? join(env.CARGO_HOME, 'registry') : undefined);
    push(env.RUSTUP_HOME ? join(env.RUSTUP_HOME, 'toolchains') : undefined);
    if (home) {
      push(join(home, '.cargo', 'registry'));
      push(join(home, '.rustup', 'toolchains'));
    }
  } else if (serverId === 'python' || serverId === 'ruff') {
    push(env.VIRTUAL_ENV);
    for (const base of [root, projectRoot]) {
      push(join(base, '.venv'));
      push(join(base, 'venv'));
    }
  } else if (serverId === 'clangd') {
    if (platform !== 'win32') {
      push('/usr/include');
      push('/usr/local/include');
    }
    if (platform === 'darwin') {
      push('/Library/Developer/CommandLineTools/SDKs');
    }
  } else if (
    serverId === 'typescript' ||
    serverId === 'html' ||
    serverId === 'css' ||
    serverId === 'json' ||
    serverId === 'yaml' ||
    serverId === 'tailwindcss'
  ) {
    push(join(root, 'node_modules'));
    push(join(projectRoot, 'node_modules'));
  }

  return Array.from(new Set(roots));
}

export interface ExternalReadResult {
  readonly path: string;
  readonly text: string;
  readonly mtimeMs: 0;
  readonly readOnly: true;
}

export interface ExternalReadRootRegistry {
  registerRoots(projectId: string, roots: readonly string[]): void;
  clearProject(projectId: string): void;
  clearAll(): void;
  isAllowedExternalFile(projectId: string, absolutePath: string): Promise<string | null>;
  readExternalFile(projectId: string, virtualPath: string): Promise<ExternalReadResult>;
}

export function createExternalReadRootRegistry(options?: {
  readonly dataDir?: string;
}): ExternalReadRootRegistry {
  const rootsByProject = new Map<string, Set<string>>();
  const dataDir = options?.dataDir;

  const resolveDataDirReal = async (): Promise<string | undefined> => {
    if (!dataDir) return undefined;
    try {
      return await realpath(dataDir);
    } catch {
      return resolve(dataDir);
    }
  };

  const isAllowedExternalFile = async (
    projectId: string,
    absolutePath: string,
  ): Promise<string | null> => {
    const allowedRoots = rootsByProject.get(projectId);
    if (!allowedRoots || allowedRoots.size === 0) return null;

    const realDataDir = await resolveDataDirReal();
    if (isDeniedCredentialOrDataPath(absolutePath, realDataDir)) {
      return null;
    }

    let realTarget: string;
    try {
      realTarget = await realpath(absolutePath);
    } catch {
      return null;
    }

    if (isDeniedCredentialOrDataPath(realTarget, realDataDir)) {
      return null;
    }

    for (const candidateRoot of allowedRoots) {
      let realRoot: string;
      try {
        realRoot = await realpath(candidateRoot);
      } catch {
        continue;
      }
      if (!pathsEqual(realRoot, realTarget) && isPathInside(realRoot, realTarget)) {
        return realTarget;
      }
    }
    return null;
  };

  return {
    registerRoots(projectId, roots) {
      if (!projectId || roots.length === 0) return;
      let set = rootsByProject.get(projectId);
      if (!set) {
        set = new Set<string>();
        rootsByProject.set(projectId, set);
      }
      for (const rootDir of roots) {
        if (rootDir && rootDir.trim()) {
          set.add(resolve(rootDir));
        }
      }
    },

    clearProject(projectId) {
      rootsByProject.delete(projectId);
    },

    clearAll() {
      rootsByProject.clear();
    },

    isAllowedExternalFile,

    async readExternalFile(projectId, virtualPath): Promise<ExternalReadResult> {
      const decoded = decodeExternalVirtualPath(virtualPath);
      if (!decoded) {
        throw new AppError('PATH_DENIED', '非法的外部只读依赖路径。', 403);
      }
      const allowedRealPath = await isAllowedExternalFile(projectId, decoded);
      if (!allowedRealPath) {
        throw new AppError(
          'PATH_DENIED',
          '目标外部文件不在当前项目允许的标准库或依赖只读白名单内。',
          403,
        );
      }

      const openFlags =
        process.platform !== 'win32' && typeof fsConstants.O_NOFOLLOW === 'number'
          ? fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW
          : fsConstants.O_RDONLY;
      const handle = await open(allowedRealPath, openFlags);
      try {
        const info = await handle.stat();
        if (!info.isFile()) {
          throw new AppError('PATH_DENIED', '目标路径不是普通文件。', 403);
        }
        if (info.size > MAX_EXTERNAL_FILE_BYTES) {
          throw new AppError(
            'FILE_TOO_LARGE',
            `外部只读文件大小为 ${info.size} 字节，超过 1 MB 限制。`,
            413,
          );
        }
        const readCap = MAX_EXTERNAL_FILE_BYTES + 1;
        const raw = Buffer.allocUnsafe(readCap);
        let totalRead = 0;
        while (totalRead < readCap) {
          const { bytesRead } = await handle.read(raw, totalRead, readCap - totalRead, null);
          if (bytesRead === 0) break;
          totalRead += bytesRead;
        }
        if (totalRead > MAX_EXTERNAL_FILE_BYTES) {
          throw new AppError('FILE_TOO_LARGE', '外部只读文件超过 1 MB 限制。', 413);
        }
        const buf = raw.subarray(0, totalRead);
        const sample = buf.subarray(0, Math.min(buf.length, BINARY_SNIFF_BYTES));
        if (sample.includes(0)) {
          throw new AppError('PATH_DENIED', '外部二进制文件不支持以文本方式打开。', 403);
        }
        return {
          path: virtualPath,
          text: buf.toString('utf8'),
          mtimeMs: 0,
          readOnly: true,
        };
      } finally {
        await handle.close();
      }
    },
  };
}
