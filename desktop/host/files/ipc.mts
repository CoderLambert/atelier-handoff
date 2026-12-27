/**
 * @file 绑定可信工作台窗口的原生文件操作声明式 Typed RPC 路由。
 * @implementation 将 filesRpcContract 映射到 file-actions-service，统一来源与连接稳定性校验、目录选择授权回调与对称 unbind() 清理。
 * @updated 2026-12-27T05:22:00-08:00
 */
import type { BrowserWindow } from 'electron';
import { filesRpcContract } from '#shared/desktop-rpc/domains/files.js';
import {
  createNativeFileActionsService,
  type NativeFileActionsOptions,
  type NativeFileRuntimeConnection,
} from './service.mjs';
import { desktopT } from '../i18n.mjs';
import { bindTrustedRpcProcedures } from '../rpc/registry.mjs';

export function createNativeFileActions(
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => NativeFileRuntimeConnection | undefined,
  isStopping: () => boolean,
  options?: NativeFileActionsOptions,
) {
  const service = createNativeFileActionsService(options);
  const { unbind } = bindTrustedRpcProcedures({
    contract: filesRpcContract,
    getWindow,
    getConnection,
    isStopping,
    messages: {
      invalidSource: () => desktopT('host.files.invalidSource'),
      connectionChanged: () => desktopT('host.files.connectionChanged'),
    },
    handlers: {
      'files.pickDirectory': (_input, { owner, assertCurrentConnection }) =>
        service.pickDirectory(owner, assertCurrentConnection),
      'files.saveArtifact': (input, { owner, connection, assertCurrentConnection }) =>
        service.saveArtifact(owner, connection, input, assertCurrentConnection),
      'files.revealArtifact': (id, { assertCurrentConnection }) =>
        service.revealArtifact(id, assertCurrentConnection),
      'files.revealGitFile': (input, { connection, assertCurrentConnection }) =>
        service.revealGitFile(connection, input, assertCurrentConnection),
      'files.openGitWorktree': (input, { connection, assertCurrentConnection }) =>
        service.openGitWorktree(connection, input, assertCurrentConnection),
      'files.exportDiagnostics': (_input, { owner, assertCurrentConnection }) =>
        service.exportDiagnostics(owner, assertCurrentConnection),
    },
  });

  return {
    reset: service.reset,
    unbind,
  };
}
