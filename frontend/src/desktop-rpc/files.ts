/**
 * @file 封装桌面原生文件操作域的前端传输适配器。
 * @implementation 优先通过 Typed RPC 暴露 DesktopFilesBridge 形态接口，未注入时兼容旧 window.atelierDesktopFiles，纯 Web 模式返回 undefined。
 * @updated 2026-12-16T05:53:00-08:00
 */
import type { DesktopFilesBridge, DesktopGitFile, DesktopGitWorktree } from '@shared/desktop/files';
import { callDesktopRpc, isDesktopRpcAvailable } from './client';

function legacyBridge(): DesktopFilesBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierDesktopFiles : undefined;
}

const rpcFilesBridge: DesktopFilesBridge = {
  pickDirectory: () => callDesktopRpc('files.pickDirectory'),
  saveArtifact: (artifactId: string, name: string) =>
    callDesktopRpc('files.saveArtifact', { id: artifactId, name }),
  revealArtifact: (artifactId: string) => callDesktopRpc('files.revealArtifact', artifactId),
  revealGitFile: (file: DesktopGitFile) => callDesktopRpc('files.revealGitFile', file),
  openGitWorktree: (worktree: DesktopGitWorktree) =>
    callDesktopRpc('files.openGitWorktree', worktree),
  exportDiagnostics: () => callDesktopRpc('files.exportDiagnostics'),
};

export function isDesktopFilesAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge());
}

export function resolveDesktopFilesBridge(): DesktopFilesBridge | undefined {
  if (isDesktopRpcAvailable()) return rpcFilesBridge;
  return legacyBridge();
}
