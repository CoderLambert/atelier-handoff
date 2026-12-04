/**
 * @file 实现无 Electron 运行期依赖的主进程声明式 Typed RPC 绑定引擎。
 * @implementation 统一收口来源校验、异步连接稳定性复核、Zod 入参出参校验、双语错误文案及幂等对称 unbind()，支持纯 Node 单测。
 * @updated 2026-12-03T22:08:00-06:00
 */
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import type {
  RpcContract,
  RpcInput,
  RpcMethodName,
  RpcOutput,
} from '../../shared/desktop-rpc/types.js';
import { desktopT } from './i18n.mjs';
import { createTrustedIpcGuard } from './trusted-ipc-guard.mjs';

export interface TrustedRpcIpcAdapter {
  handle(
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown> | unknown,
  ): void;
  removeHandler(channel: string): void;
}

export interface TrustedRpcContext<Connection extends { origin: string }> {
  readonly event: IpcMainInvokeEvent;
  readonly owner: BrowserWindow;
  readonly connection: Connection;
  assertCurrentConnection(): void;
}

export type TrustedRpcHandlers<
  TContract extends RpcContract,
  Connection extends { origin: string },
> = {
  [TMethod in RpcMethodName<TContract>]: (
    input: RpcInput<TContract, TMethod>,
    context: TrustedRpcContext<Connection>,
  ) => Promise<RpcOutput<TContract, TMethod>> | RpcOutput<TContract, TMethod>;
};

export interface TrustedRpcErrorMessages {
  readonly invalidSource?: () => string;
  readonly connectionChanged?: () => string;
  readonly invalidInput?: () => string;
  readonly invalidOutput?: () => string;
}

export interface BindRpcProceduresOptions<
  TContract extends RpcContract,
  Connection extends { origin: string },
> {
  ipc: TrustedRpcIpcAdapter;
  contract: TContract;
  handlers: TrustedRpcHandlers<TContract, Connection>;
  getWindow: () => BrowserWindow | undefined;
  getConnection: () => Connection | undefined;
  isStopping: () => boolean;
  messages?: TrustedRpcErrorMessages;
}

export function bindRpcProcedures<
  TContract extends RpcContract,
  Connection extends { origin: string },
>({
  ipc,
  contract,
  handlers,
  getWindow,
  getConnection,
  isStopping,
  messages,
}: BindRpcProceduresOptions<TContract, Connection>): {
  assertTrustedIpc: ReturnType<typeof createTrustedIpcGuard<Connection>>;
  unbind: () => void;
} {
  const invalidSource = messages?.invalidSource ?? (() => desktopT('host.rpc.invalidSource'));
  const connectionChanged =
    messages?.connectionChanged ?? (() => desktopT('host.rpc.connectionChanged'));
  const invalidInput = messages?.invalidInput ?? (() => desktopT('host.rpc.invalidInput'));
  const invalidOutput = messages?.invalidOutput ?? (() => desktopT('host.rpc.invalidOutput'));

  const assertTrustedIpc = createTrustedIpcGuard(
    getWindow,
    getConnection,
    isStopping,
    invalidSource,
  );

  const registeredChannels: string[] = [];

  for (const method of Object.keys(contract) as RpcMethodName<TContract>[]) {
    const procedure = contract[method];
    const handler = handlers[method];
    if (!procedure || !handler) continue;

    ipc.handle(procedure.channel, async (event, rawInput?: unknown) => {
      const { owner, connection } = assertTrustedIpc(event);
      const assertCurrentConnection = () => {
        if (assertTrustedIpc(event).connection !== connection) {
          throw new Error(connectionChanged());
        }
      };

      const parsedInput = procedure.input.safeParse(rawInput);
      if (!parsedInput.success) {
        throw new Error(invalidInput());
      }

      const result = await handler(parsedInput.data as RpcInput<TContract, typeof method>, {
        event,
        owner,
        connection,
        assertCurrentConnection,
      });

      assertCurrentConnection();

      const parsedOutput = procedure.output.safeParse(result);
      if (!parsedOutput.success) {
        throw new Error(invalidOutput());
      }

      return parsedOutput.data;
    });

    registeredChannels.push(procedure.channel);
  }

  let unbound = false;
  return {
    assertTrustedIpc,
    unbind: () => {
      if (unbound) return;
      unbound = true;
      for (const channel of registeredChannels) {
        ipc.removeHandler(channel);
      }
    },
  };
}
