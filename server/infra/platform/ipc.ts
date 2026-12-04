/**
 * @file 提供跨平台本地 IPC 端点生成、准备与权限收敛原语。
 * @implementation Linux/macOS 生成受 sun_path 长度约束（108/104 字节）的 Unix Domain Socket，Windows 生成基于路径哈希的 Named Pipe。
 * @updated 2026-12-04T19:40:00+08:00
 */
import { createHash } from 'node:crypto';
import { chmod, mkdir, rm } from 'node:fs/promises';
import { posix } from 'node:path';
import { normalizePath } from './path.js';

export const LINUX_UNIX_SOCKET_MAX_BYTES = 108;
export const MACOS_UNIX_SOCKET_MAX_BYTES = 104;

export interface IpcEndpoint {
  readonly kind: 'unix-socket' | 'named-pipe';
  readonly path: string;
  readonly directory: string;
}

export function unixSocketMaxBytes(platform: NodeJS.Platform = process.platform): number {
  return platform === 'darwin' ? MACOS_UNIX_SOCKET_MAX_BYTES : LINUX_UNIX_SOCKET_MAX_BYTES;
}

export function createIpcEndpoint(
  directory: string,
  name: string,
  platform: NodeJS.Platform = process.platform,
): IpcEndpoint {
  const normalizedDir = normalizePath(directory, platform);
  if (platform === 'win32') {
    const hash = createHash('sha256')
      .update(`${normalizedDir.toLowerCase()}:${name}`)
      .digest('hex')
      .slice(0, 24);
    return {
      kind: 'named-pipe',
      path: `\\\\.\\pipe\\atelier-${hash}`,
      directory: normalizedDir,
    };
  }
  const socketPath = posix.join(normalizedDir, name);
  const limit = unixSocketMaxBytes(platform);
  if (Buffer.byteLength(socketPath, 'utf8') >= limit) {
    throw new Error(
      `Unix domain socket path exceeds ${limit - 1}-byte limit on ${platform}: ${socketPath}`,
    );
  }
  return {
    kind: 'unix-socket',
    path: socketPath,
    directory: normalizedDir,
  };
}

export async function prepareIpcEndpoint(endpoint: IpcEndpoint): Promise<void> {
  if (endpoint.kind === 'named-pipe') return;
  await mkdir(endpoint.directory, { recursive: true, mode: 0o700 });
  await rm(endpoint.path, { force: true });
}

export async function secureIpcEndpoint(endpoint: IpcEndpoint): Promise<void> {
  if (endpoint.kind === 'named-pipe') return;
  await chmod(endpoint.path, 0o600);
}

export async function cleanupIpcEndpoint(endpoint: IpcEndpoint): Promise<void> {
  if (endpoint.kind === 'named-pipe') return;
  await rm(endpoint.path, { force: true });
}
