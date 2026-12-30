/**
 * @file 为 L2 组件浏览器测试提供剪贴板与 Desktop RPC 受控替身。
 * @implementation 通过 page.addInitScript 在组件加载前注入受控 navigator.clipboard 与 window.atelierRpc 初始状态，并提供类型安全的调用记录读取与运行时失败模式切换。
 * @updated 2026-12-30T23:59:00+08:00
 */
import type { Page } from '@playwright/test';

interface ClipboardStubOptions {
  readonly initialText?: string;
  readonly rejectWrite?: boolean;
}

interface DesktopRpcCallRecord {
  readonly method: string;
  readonly input: unknown;
}

interface DesktopRpcStubOptions {
  readonly results?: Record<string, unknown>;
  readonly rejectMethods?: readonly string[];
}

interface AtelierTestStubState {
  clipboardWrites: string[];
  clipboardRejectWrite: boolean;
  clipboardText: string;
  rpcCalls: DesktopRpcCallRecord[];
  rpcResults: Record<string, unknown>;
  rpcRejectMethods: string[];
}

declare global {
  interface Window {
    __atelierE2EStubs?: AtelierTestStubState;
  }
}

export async function installClipboardStub(
  page: Page,
  options: ClipboardStubOptions = {},
): Promise<void> {
  await page.addInitScript(
    (init: { initialText: string; rejectWrite: boolean }) => {
      const state: AtelierTestStubState = (window.__atelierE2EStubs ??= {
        clipboardWrites: [],
        clipboardRejectWrite: false,
        clipboardText: '',
        rpcCalls: [],
        rpcResults: {},
        rpcRejectMethods: [],
      });
      state.clipboardText = init.initialText;
      state.clipboardRejectWrite = init.rejectWrite;

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string): Promise<void> => {
            if (state.clipboardRejectWrite) {
              throw new Error('Clipboard write rejected by test stub');
            }
            state.clipboardWrites.push(text);
            state.clipboardText = text;
          },
          readText: async (): Promise<string> => state.clipboardText,
        },
      });
    },
    {
      initialText: options.initialText ?? '',
      rejectWrite: options.rejectWrite ?? false,
    },
  );
}

export async function readClipboardWrites(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => [...(window.__atelierE2EStubs?.clipboardWrites ?? [])]);
}

export async function installDesktopRpcStub(
  page: Page,
  options: DesktopRpcStubOptions = {},
): Promise<void> {
  await page.addInitScript(
    (init: { results: Record<string, unknown>; rejectMethods: string[] }) => {
      const state: AtelierTestStubState = (window.__atelierE2EStubs ??= {
        clipboardWrites: [],
        clipboardRejectWrite: false,
        clipboardText: '',
        rpcCalls: [],
        rpcResults: {},
        rpcRejectMethods: [],
      });
      state.rpcResults = { ...init.results };
      state.rpcRejectMethods = [...init.rejectMethods];

      Object.defineProperty(window, 'atelierRpc', {
        configurable: true,
        writable: true,
        value: {
          invoke: async (method: string, input?: unknown): Promise<unknown> => {
            if (state.rpcRejectMethods.includes(method)) {
              throw new Error(`Desktop RPC unavailable for ${method}`);
            }
            state.rpcCalls.push({ method, input });
            if (method in state.rpcResults) {
              return state.rpcResults[method];
            }
            return undefined;
          },
          subscribe: (): (() => void) => () => {},
        },
      });
    },
    {
      results: options.results ?? {},
      rejectMethods: [...(options.rejectMethods ?? [])],
    },
  );
}

export async function setDesktopRpcRejectMethods(
  page: Page,
  rejectMethods: readonly string[],
): Promise<void> {
  await page.evaluate(
    (methods: string[]) => {
      if (window.__atelierE2EStubs) {
        window.__atelierE2EStubs.rpcRejectMethods = [...methods];
      }
    },
    [...rejectMethods],
  );
}

export async function readDesktopRpcCalls(
  page: Page,
  method?: string,
): Promise<readonly DesktopRpcCallRecord[]> {
  return page.evaluate((targetMethod: string | undefined) => {
    const calls = window.__atelierE2EStubs?.rpcCalls ?? [];
    if (!targetMethod) {
      return [...calls];
    }
    return calls.filter((entry) => entry.method === targetMethod);
  }, method);
}
