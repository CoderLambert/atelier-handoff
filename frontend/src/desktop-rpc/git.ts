/**
 * @file 封装桌面端 Git 操作域的前端传输适配器。
 * @implementation 优先通过 Typed RPC 暴露 DesktopGitBridge 接口，未注入时兼容旧 window.atelierGit，纯 Web 模式返回 undefined。
 * @updated 2026-12-11T08:43:00-08:00
 */
import type { DesktopGitBridge } from '@shared/desktop/git';
import { callDesktopRpc, isDesktopRpcAvailable } from './client';

function legacyBridge(): DesktopGitBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierGit : undefined;
}

const rpcGitBridge: DesktopGitBridge = {
  getStatus: (cwd) => callDesktopRpc('git.status', { cwd }),
  getCommitStats: (cwd, hash) => callDesktopRpc('git.commitStats', { cwd, hash }),
  fetch: (cwd, options) => callDesktopRpc('git.fetch', { cwd, ...options }),
  pull: (cwd, options) => callDesktopRpc('git.pull', { cwd, ...options }),
  push: (cwd, options) => callDesktopRpc('git.push', { cwd, ...options }),
  createBranch: (cwd, name, startPoint) =>
    callDesktopRpc('git.createBranch', { cwd, name, startPoint }),
  checkoutBranch: (cwd, name, autoStash, startPoint) =>
    callDesktopRpc('git.checkoutBranch', { cwd, name, autoStash, startPoint }),
  renameBranch: (cwd, oldName, newName) =>
    callDesktopRpc('git.renameBranch', { cwd, oldName, newName }),
  deleteBranch: (cwd, name, force) => callDesktopRpc('git.deleteBranch', { cwd, name, force }),
  deleteRemoteBranch: (request) => callDesktopRpc('git.deleteRemoteBranch', request),
  mergeBranch: (request) => callDesktopRpc('git.mergeBranch', request),
  reset: (cwd, hash, mode) => callDesktopRpc('git.reset', { cwd, hash, mode }),
  revert: (cwd, hash) => callDesktopRpc('git.revert', { cwd, hash }),
  cherryPick: (cwd, hash) => callDesktopRpc('git.cherryPick', { cwd, hash }),
  commit: (cwd, message, stageAll) => callDesktopRpc('git.commit', { cwd, message, stageAll }),
  amendCommit: (cwd, message, stageAll) =>
    callDesktopRpc('git.amendCommit', { cwd, message, stageAll }),
  stashList: (cwd) => callDesktopRpc('git.stashList', { cwd }),
  stashPush: (cwd, message) => callDesktopRpc('git.stashPush', { cwd, message }),
  stashPop: (cwd, index) => callDesktopRpc('git.stashPop', { cwd, index }),
  stashApply: (cwd, index) => callDesktopRpc('git.stashApply', { cwd, index }),
  stashDrop: (cwd, index) => callDesktopRpc('git.stashDrop', { cwd, index }),
  continueOp: (cwd) => callDesktopRpc('git.continueOp', { cwd }),
  abortOp: (cwd) => callDesktopRpc('git.abortOp', { cwd }),
};

export function isDesktopGitAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge());
}

export function resolveDesktopGitBridge(): DesktopGitBridge | undefined {
  if (isDesktopRpcAvailable()) return rpcGitBridge;
  return legacyBridge();
}
