/**
 * @file 消费插件工作台终端执行总线中的待执行任务，在原生 xterm.js PTY 标签页中完成创建/复用、等待可写握手与命令注入。
 * @implementation 仅复用同一 pluginId 拥有的运行中同名标签（绝不复用用户手动创建的终端、已退出标签或指定不同 cwdRelative 的标签），等待 TerminalClientSession 进入 connected+writable 态后再幂等写入命令，并在超时/切换会话/卸载时中止在途写入。
 * @updated 2026-12-18T16:10:00+08:00
 */
import { useEffect, useRef } from 'react';
import type { TerminalRecord } from '@shared/terminal';
import type { WorkbenchActionFailureReason } from '@shared/plugins';
import { ApiError } from '@/api/client';
import {
  findReusablePluginTerminal,
  workbenchTerminalRunBus,
  type PendingTerminalRunRequest,
} from '@/app/plugins/host-sdk/terminal-run-bus';
import { getTerminalClient, type TerminalClientCallbacks } from '../terminal-client';

const MAX_TERMINAL_TITLE_LENGTH = 128;

export interface UseTerminalRunConsumerOptions {
  readonly sessionId: string;
  readonly projectId: string;
  readonly runtimeId: string | undefined;
  readonly ready: boolean;
  readonly canCreate: boolean;
  readonly records: readonly TerminalRecord[];
  readonly cache: TerminalClientCallbacks;
  readonly choose: (terminal: TerminalRecord, options?: { readonly focus?: boolean }) => void;
  readonly createCustomTerminal: (options: {
    readonly title?: string;
    readonly cwdRelative?: string;
    readonly ownerPluginId: string;
    readonly focus?: boolean;
  }) => Promise<TerminalRecord>;
}

function mapCreateErrorToReason(error: unknown): {
  readonly reason: WorkbenchActionFailureReason;
  readonly message: string;
} {
  if (error instanceof ApiError) {
    if (error.code === 'TERMINAL_LIMIT') {
      return { reason: 'limit-reached', message: error.message };
    }
    if (error.code === 'PLUGIN_DISABLED') {
      return { reason: 'module-disabled', message: error.message };
    }
    if (
      error.code === 'PATH_DENIED' ||
      error.code === 'FILE_UNAVAILABLE' ||
      error.code === 'INVALID_INPUT'
    ) {
      return { reason: 'invalid-target', message: error.message };
    }
    if (error.code === 'TERMINAL_UNAVAILABLE') {
      return { reason: 'module-unavailable', message: error.message };
    }
    return { reason: 'module-unavailable', message: error.message };
  }
  return {
    reason: 'module-unavailable',
    message: error instanceof Error ? error.message : 'Failed to launch terminal.',
  };
}

function createLinkedAbortController(
  first: AbortSignal,
  second: AbortSignal,
): { readonly signal: AbortSignal; readonly dispose: () => void } {
  const controller = new AbortController();
  if (first.aborted || second.aborted) {
    controller.abort();
    return { signal: controller.signal, dispose: () => undefined };
  }
  const onAbort = () => controller.abort();
  first.addEventListener('abort', onAbort, { once: true });
  second.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    dispose: () => {
      first.removeEventListener('abort', onAbort);
      second.removeEventListener('abort', onAbort);
    },
  };
}

export function useTerminalRunConsumer(options: UseTerminalRunConsumerOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  useEffect(() => {
    const scopeAbort = new AbortController();
    let draining = false;

    const drain = async () => {
      if (draining || scopeAbort.signal.aborted) return;
      const current = optionsRef.current;
      if (!current.ready || !current.runtimeId) return;

      const next: PendingTerminalRunRequest | null = workbenchTerminalRunBus.takeNextForSession(
        current.sessionId,
        current.projectId,
      );
      if (!next) return;

      draining = true;
      try {
        await executeRequest(next, optionsRef, scopeAbort.signal);
      } catch (error) {
        next.resolve({
          ok: false,
          reason: 'module-unavailable',
          message: error instanceof Error ? error.message : 'Unexpected terminal execution error.',
        });
      } finally {
        draining = false;
        if (
          !scopeAbort.signal.aborted &&
          workbenchTerminalRunBus.hasPendingForSession(
            optionsRef.current.sessionId,
            optionsRef.current.projectId,
          )
        ) {
          void drain();
        }
      }
    };

    const unsubscribe = workbenchTerminalRunBus.subscribe(() => {
      void drain();
    });
    void drain();
    return () => {
      scopeAbort.abort();
      unsubscribe();
    };
  }, [options.sessionId, options.projectId, options.runtimeId, options.ready]);
}

async function executeRequest(
  entry: PendingTerminalRunRequest,
  optionsRef: { readonly current: UseTerminalRunConsumerOptions },
  scopeSignal: AbortSignal,
): Promise<void> {
  const linked = createLinkedAbortController(entry.signal, scopeSignal);
  try {
    if (linked.signal.aborted) {
      entry.resolve({ ok: false, reason: 'aborted' });
      return;
    }

    const current = optionsRef.current;
    const { request, pluginId } = entry;
    const normalizedTitle = request.title?.trim().slice(0, MAX_TERMINAL_TITLE_LENGTH) || undefined;
    const reuseByTitle = request.reuseByTitle !== false;
    const shouldFocus = request.focus !== false;

    let targetRecord: TerminalRecord | undefined = reuseByTitle
      ? findReusablePluginTerminal(current.records, pluginId, normalizedTitle, request.cwdRelative)
      : undefined;
    let reused = Boolean(targetRecord);

    if (!targetRecord) {
      if (!current.canCreate) {
        entry.resolve({
          ok: false,
          reason: 'module-unavailable',
          message: 'Terminal creation is not available in the current session state.',
        });
        return;
      }
      try {
        targetRecord = await current.createCustomTerminal({
          title: normalizedTitle,
          cwdRelative: request.cwdRelative,
          ownerPluginId: pluginId,
          focus: shouldFocus,
        });
        reused = false;
      } catch (error) {
        const mapped = mapCreateErrorToReason(error);
        entry.resolve({ ok: false, reason: mapped.reason, message: mapped.message });
        return;
      }
    }

    if (
      linked.signal.aborted ||
      optionsRef.current.sessionId !== entry.sessionId ||
      optionsRef.current.projectId !== entry.projectId
    ) {
      entry.resolve({ ok: false, reason: 'aborted' });
      return;
    }

    // Select the terminal so TerminalViewport attaches to the visible DOM container.
    optionsRef.current.choose(targetRecord, { focus: shouldFocus });

    let client;
    try {
      client = getTerminalClient(targetRecord, optionsRef.current.cache);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      entry.resolve({
        ok: false,
        reason: code === 'TERMINAL_LIMIT' ? 'limit-reached' : 'module-unavailable',
        message: error instanceof Error ? error.message : 'Terminal client unavailable.',
      });
      return;
    }

    const status = await client.waitUntilWritable(linked.signal, 15_000);

    if (
      status === 'aborted' ||
      linked.signal.aborted ||
      optionsRef.current.sessionId !== entry.sessionId ||
      optionsRef.current.projectId !== entry.projectId
    ) {
      entry.resolve({ ok: false, reason: 'aborted' });
      return;
    }
    if (status === 'timeout') {
      entry.resolve({
        ok: false,
        reason: 'timeout',
        message: 'Terminal did not become writable before timing out.',
      });
      return;
    }
    if (status !== 'writable') {
      entry.resolve({
        ok: false,
        reason: 'module-unavailable',
        message: 'Terminal session failed or exited before accepting input.',
      });
      return;
    }

    if (request.clearBeforeRun) {
      client.clear();
    }
    const wrote = client.writeInput(`${request.command}\r`);
    if (!wrote) {
      entry.resolve({
        ok: false,
        reason: 'module-unavailable',
        message: 'Could not write command to terminal.',
      });
      return;
    }

    if (shouldFocus) {
      client.focus();
    }

    entry.resolve({
      ok: true,
      data: {
        terminalId: targetRecord.terminalId,
        reused,
      },
    });
  } finally {
    linked.dispose();
  }
}
