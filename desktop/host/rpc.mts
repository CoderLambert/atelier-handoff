/**
 * @file 将声明式 Typed RPC 引擎装配到 Electron ipcMain。
 * @implementation 极薄适配层，默认注入 Electron ipcMain，保留 rpc-core 的全部安全守卫与对称清理能力。
 * @updated 2026-12-03T22:08:00-06:00
 */
import { ipcMain } from 'electron';
import type { RpcContract } from '../../shared/desktop-rpc/types.js';
import {
  bindRpcProcedures,
  type BindRpcProceduresOptions,
  type TrustedRpcContext,
  type TrustedRpcErrorMessages,
  type TrustedRpcHandlers,
} from './rpc-core.mjs';

export type { TrustedRpcContext, TrustedRpcErrorMessages, TrustedRpcHandlers };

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
