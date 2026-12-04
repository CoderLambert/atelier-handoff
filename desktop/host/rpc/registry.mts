/**
 * @file 将声明式 Typed RPC 引擎装配到 Electron ipcMain。
 * @implementation 极薄适配层，提供 bindTrustedRpcProcedures 与可跨子模块注入的 createTrustedRpcBinder。
 * @updated 2026-12-03T22:31:00-06:00
 */
import { ipcMain, type BrowserWindow } from 'electron';
import type { RpcContract } from '../../../shared/desktop-rpc/types.js';
import type {
  TrustedRpcBinder,
  TrustedRpcContext,
  TrustedRpcErrorMessages,
  TrustedRpcHandlers,
} from '../../rpc-types.mjs';
import { bindRpcProcedures, type BindRpcProceduresOptions } from './core.mjs';

export type { TrustedRpcBinder, TrustedRpcContext, TrustedRpcErrorMessages, TrustedRpcHandlers };

export type BindTrustedRpcProceduresOptions<
  TContract extends RpcContract,
  Connection extends { origin: string },
> = Omit<BindRpcProceduresOptions<TContract, Connection>, 'ipc'>;

export function bindTrustedRpcProcedures<
  TContract extends RpcContract,
  Connection extends { origin: string },
>(options: BindTrustedRpcProceduresOptions<TContract, Connection>) {
  return bindRpcProcedures({
    ...options,
    ipc: ipcMain,
  });
}

export function createTrustedRpcBinder<Connection extends { origin: string }>(host: {
  getWindow: () => BrowserWindow | undefined;
  getConnection: () => Connection | undefined;
  isStopping: () => boolean;
}): TrustedRpcBinder<Connection> {
  return (options) =>
    bindTrustedRpcProcedures({
      ...host,
      ...options,
    });
}
