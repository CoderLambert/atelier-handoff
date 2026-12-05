/**
 * @file 聚合导出 server/infra/platform 跨平台底层原语。
 * @implementation 供上层基础设施与业务模块统一引用 OS 能力、路径、进程树、IPC、文件安全、链接及 Shell 原语。
 * @updated 2026-12-05T15:55:00+08:00
 */
export {
  currentPlatformOs,
  getPlatformCapabilities,
  isLinux,
  isMacOs,
  isWindows,
  type IpcTransportKind,
  type PathProtectionLevel,
  type PlatformCapabilities,
  type PlatformOs,
  type SandboxBackendKind,
} from './capabilities.js';
export {
  ensurePrivateMode,
  ensurePrivateModeSync,
  isExecutableFile,
  openReadOnly,
  openReadOnlySync,
  readOnlyOpenFlags,
  readRegularFileNoFollow,
  renameWithRetry,
  rmWithRetry,
  type OpenReadOnlyOptions,
} from './fs-safe.js';
export {
  LINUX_UNIX_SOCKET_MAX_BYTES,
  MACOS_UNIX_SOCKET_MAX_BYTES,
  cleanupIpcEndpoint,
  createIpcEndpoint,
  prepareIpcEndpoint,
  secureIpcEndpoint,
  unixSocketMaxBytes,
  type IpcEndpoint,
} from './ipc.js';
export { atomicPublishNewFile, linkOrCopy, type LinkFallbackResult } from './link.js';
export {
  canonicalPath,
  canonicalPathAsync,
  gitNullDevice,
  isPathInside,
  normalizePath,
  pathsEqual,
  toPosixRelative,
} from './path.js';
export {
  buildWindowsTaskkillArgs,
  isProcessAlive,
  killProcessTree,
  killProcessTreeAsync,
  spawnDetachedOption,
  type ProcessSignal,
  type SpawnDetachedOptions,
} from './process.js';
export {
  isValidGitBashPath,
  resolveBashExecutable,
  resolveInteractiveShell,
  sanitizeTerminalEnv,
  type ResolvedShell,
  type ShellKind,
} from './shell.js';
