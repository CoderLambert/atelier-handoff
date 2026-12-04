/**
 * @file 校验工作台主进程 IPC 的发送来源并统一可信偏好通道绑定。
 * @implementation 复导出纯来源守卫原语，提供既有偏好读写模板并在退出或解绑时对称注销 IPC。
 * @updated 2026-12-03T22:08:00-06:00
 */
import { ipcMain, type BrowserWindow } from 'electron';
import type { z } from 'zod';
import { createTrustedIpcGuard, createTrustedSenderPredicate } from './trusted-ipc-guard.mjs';

export { createTrustedIpcGuard, createTrustedSenderPredicate };

export interface TrustedPreferenceIpcOptions<
  TGet,
  TSet,
  TResult,
  Connection extends { origin: string },
> {
  channels: { readonly get: string; readonly set: string };
  getSchema: z.ZodType<TGet>;
  setSchema: z.ZodType<TSet>;
  resultSchema: z.ZodType<TResult>;
  preferences: {
    get(): TResult;
    set(value: TSet, assertReady: () => void): Promise<TResult>;
  };
  getWindow: () => BrowserWindow | undefined;
  getConnection: () => Connection | undefined;
  isStopping: () => boolean;
  messages: {
    invalidSource: string;
    connectionChanged: string;
  };
  afterSet?: (result: TResult, owner: BrowserWindow) => void;
}

export function bindTrustedPreferenceIpc<
  TGet,
  TSet,
  TResult,
  Connection extends { origin: string },
>({
  channels,
  getSchema,
  setSchema,
  resultSchema,
  preferences,
  getWindow,
  getConnection,
  isStopping,
  messages,
  afterSet,
}: TrustedPreferenceIpcOptions<TGet, TSet, TResult, Connection>): {
  assertTrustedIpc: ReturnType<typeof createTrustedIpcGuard<Connection>>;
  unbind: () => void;
} {
  const assertTrustedIpc = createTrustedIpcGuard(
    getWindow,
    getConnection,
    isStopping,
    () => messages.invalidSource,
  );

  ipcMain.handle(channels.get, (event, input: unknown) => {
    assertTrustedIpc(event);
    getSchema.parse(input);
    return resultSchema.parse(preferences.get());
  });

  ipcMain.handle(channels.set, async (event, input: unknown) => {
    const { connection } = assertTrustedIpc(event);
    const parsed = setSchema.parse(input);
    const result = await preferences.set(parsed, () => {
      if (assertTrustedIpc(event).connection !== connection) {
        throw new Error(messages.connectionChanged);
      }
    });
    const { owner } = assertTrustedIpc(event);
    afterSet?.(result, owner);
    return resultSchema.parse(result);
  });

  return {
    assertTrustedIpc,
    unbind: () => {
      ipcMain.removeHandler(channels.get);
      ipcMain.removeHandler(channels.set);
    },
  };
}
