/**
 * @file 处理 Tier 2 ExtensionHost 子进程反向发起的 host-call IPC 调用、订阅句柄与 PTY 背压暂停/恢复。
 * @implementation 宿主侧强制锁定当前 Worker 实例的 (pluginId, projectId)，不采信子进程传入的作用域；对 PTY onData 施加 Credit 窗口流控（超窗口 pause、收到 ack 回落后 resume），并在子进程退出时 100% 回收其创建的监听器与 PTY。
 * @updated 2027-01-01T03:05:03+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type { HostServiceContainer } from '../host-services/index.js';
import type { WorkerHostCallMessage } from './worker-protocol.js';

interface WorkerTerminalFlowState {
  readonly terminalId: string;
  unackedBytes: number;
  paused: boolean;
}

export interface WorkerHostCallSession {
  handleCall(message: WorkerHostCallMessage): Promise<void>;
  hasActiveResources(): boolean;
  dispose(): void;
}

function asObject(params: unknown): Record<string, unknown> {
  return typeof params === 'object' && params !== null && !Array.isArray(params)
    ? (params as Record<string, unknown>)
    : {};
}

function requireStringField(obj: Record<string, unknown>, field: string): string {
  const val = obj[field];
  if (typeof val !== 'string') {
    throw new AppError('INVALID_INPUT', `参数 "${field}" 必须为字符串。`, 400);
  }
  return val;
}

function optionalStringField(obj: Record<string, unknown>, field: string): string | undefined {
  const val = obj[field];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'string') {
    throw new AppError('INVALID_INPUT', `参数 "${field}" 必须为字符串。`, 400);
  }
  return val;
}

function optionalNumberField(obj: Record<string, unknown>, field: string): number | undefined {
  const val = obj[field];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new AppError('INVALID_INPUT', `参数 "${field}" 必须为有限数字。`, 400);
  }
  return val;
}

function optionalBooleanField(obj: Record<string, unknown>, field: string): boolean | undefined {
  const val = obj[field];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'boolean') {
    throw new AppError('INVALID_INPUT', `参数 "${field}" 必须为布尔值。`, 400);
  }
  return val;
}

export function createWorkerHostCallSession(options: {
  pluginId: string;
  projectId: string | null;
  getHostServices: () => HostServiceContainer | undefined;
  sendToWorker: (payload: Record<string, unknown>) => void;
  streamWindowBytes: number;
}): WorkerHostCallSession {
  const { pluginId, projectId, getHostServices, sendToWorker, streamWindowBytes } = options;
  const subscriptions = new Map<string, () => void>();
  const ownedTerminals = new Map<string, WorkerTerminalFlowState>();
  let disposed = false;

  function requireScopedServices() {
    const container = getHostServices();
    if (!container) {
      throw new AppError('PLUGIN_HOST_SERVICES_UNAVAILABLE', '当前运行时未装配宿主能力容器。', 503);
    }
    if (!projectId) {
      throw new AppError(
        'PROJECT_REQUIRED',
        '调用项目级宿主服务必须绑定具体项目作用域 Worker。',
        400,
      );
    }
    return container.forPlugin(pluginId, projectId);
  }

  async function dispatchCall(
    service: string,
    method: string,
    rawParams: unknown,
  ): Promise<unknown> {
    const scoped = requireScopedServices();
    const params = asObject(rawParams);

    if (service === 'fs') {
      if (method === 'readFile') return scoped.fs.readFile(requireStringField(params, 'path'));
      if (method === 'readdir') return scoped.fs.readdir(optionalStringField(params, 'path'));
      if (method === 'stat') return scoped.fs.stat(requireStringField(params, 'path'));
      if (method === 'search') {
        if (!scoped.fs.search) return null;
        return scoped.fs.search({
          query: requireStringField(params, 'query'),
          caseSensitive: optionalBooleanField(params, 'caseSensitive'),
          regex: optionalBooleanField(params, 'regex'),
          wholeWord: optionalBooleanField(params, 'wholeWord'),
          include: optionalStringField(params, 'include'),
          exclude: optionalStringField(params, 'exclude'),
          maxMatches: optionalNumberField(params, 'maxMatches'),
        });
      }
      if (method === 'listAllFiles') {
        if (!scoped.fs.listAllFiles) return null;
        return scoped.fs.listAllFiles({
          maxFiles: optionalNumberField(params, 'maxFiles'),
        });
      }
      if (method === 'reveal') {
        if (!scoped.fs.reveal) {
          throw new AppError('FILE_UNAVAILABLE', '当前宿主环境不支持在文件管理器中显示。', 501);
        }
        await scoped.fs.reveal(optionalStringField(params, 'path'));
        return { ok: true };
      }
      if (method === 'writeFile') {
        const rawEncoding = optionalStringField(params, 'encoding');
        const encoding = rawEncoding === 'base64' ? 'base64' : 'utf8';
        return scoped.fs.writeFile(
          requireStringField(params, 'path'),
          requireStringField(params, 'content'),
          encoding,
          params.createOnly === true,
        );
      }
      if (method === 'mkdir') {
        await scoped.fs.mkdir(requireStringField(params, 'path'));
        return { ok: true };
      }
      if (method === 'rename') {
        await scoped.fs.rename(
          requireStringField(params, 'fromPath'),
          requireStringField(params, 'toPath'),
        );
        return { ok: true };
      }
      if (method === 'copy') {
        if (!scoped.fs.copy) {
          throw new AppError('FILE_UNAVAILABLE', '当前宿主环境不支持原生文件复制。', 501);
        }
        return scoped.fs.copy(
          requireStringField(params, 'fromPath'),
          requireStringField(params, 'toPath'),
        );
      }
      if (method === 'unlink') {
        await scoped.fs.unlink(requireStringField(params, 'path'));
        return { ok: true };
      }
      if (method === 'rm') {
        const recursive = optionalBooleanField(params, 'recursive');
        await scoped.fs.rm(
          requireStringField(params, 'path'),
          recursive === undefined ? undefined : { recursive },
        );
        return { ok: true };
      }
      if (method === 'watch') {
        const subId = `watch-${randomUUID()}`;
        const handle = await scoped.fs.watch(requireStringField(params, 'path'), (event) => {
          if (disposed || !subscriptions.has(subId)) return;
          sendToWorker({
            kind: 'host-event',
            subscriptionId: subId,
            service: 'fs.watch',
            data: event,
          });
        });
        if (disposed) {
          handle.close();
          throw new AppError('PLUGIN_WORKER_TERMINATED', '插件进程已终止。', 503);
        }
        subscriptions.set(subId, () => handle.close());
        return { subscriptionId: subId };
      }
      if (method === 'unwatch') {
        const subId = requireStringField(params, 'subscriptionId');
        const close = subscriptions.get(subId);
        subscriptions.delete(subId);
        close?.();
        return { closed: Boolean(close) };
      }
    }

    if (service === 'git') {
      if (method === 'status') return scoped.git.status();
      if (method === 'diff') return scoped.git.diff(optionalStringField(params, 'path'));
      if (method === 'log') {
        const path = optionalStringField(params, 'path');
        const skip = optionalNumberField(params, 'skip');
        return scoped.git.log(
          optionalNumberField(params, 'limit'),
          path || skip !== undefined ? { path, skip } : undefined,
        );
      }
      if (method === 'commitDiff') {
        if (!scoped.git.commitDiff) {
          throw new AppError('NOT_SUPPORTED', '当前宿主未启用 git.commitDiff 服务。', 501);
        }
        const oid = requireStringField(params, 'oid');
        const path = optionalStringField(params, 'path');
        const compareWithWorkingTree = optionalBooleanField(params, 'compareWithWorkingTree');
        return scoped.git.commitDiff(oid, { path, compareWithWorkingTree });
      }
      if (method === 'stage') {
        const rawPaths = params.paths;
        if (!Array.isArray(rawPaths) || !rawPaths.every((item) => typeof item === 'string')) {
          throw new AppError('INVALID_INPUT', '参数 "paths" 必须为字符串数组。', 400);
        }
        await scoped.git.stage(rawPaths);
        return { ok: true };
      }
      if (method === 'commit') {
        return scoped.git.commit(requireStringField(params, 'message'));
      }
    }

    if (service === 'pluginData') {
      if (method === 'getInfo') return scoped.pluginData.getInfo();
      if (method === 'readFile')
        return scoped.pluginData.readFile(requireStringField(params, 'path'));
      if (method === 'writeFileAtomic') {
        return scoped.pluginData.writeFileAtomic(
          requireStringField(params, 'path'),
          requireStringField(params, 'content'),
        );
      }
      if (method === 'deleteFile') {
        return scoped.pluginData.deleteFile(requireStringField(params, 'path'));
      }
      if (method === 'listFiles') {
        return scoped.pluginData.listFiles(optionalStringField(params, 'path'));
      }
    }

    if (service === 'credentials') {
      if (method === 'get') return scoped.credentials.get(requireStringField(params, 'key'));
      if (method === 'set') {
        await scoped.credentials.set(
          requireStringField(params, 'key'),
          requireStringField(params, 'value'),
        );
        return { ok: true };
      }
      if (method === 'delete') {
        const deleted = await scoped.credentials.delete(requireStringField(params, 'key'));
        return { deleted };
      }
      if (method === 'listKeys') return scoped.credentials.listKeys();
    }

    if (service === 'workspace') {
      if (method === 'getActiveProject') return scoped.workspace.getActiveProject();
      if (method === 'subscribeEvents') {
        const subId = `ws-ev-${randomUUID()}`;
        const unsub = scoped.workspace.onEvent((event) => {
          if (disposed || !subscriptions.has(subId)) return;
          sendToWorker({
            kind: 'host-event',
            subscriptionId: subId,
            service: 'workspace.events',
            data: event,
          });
        });
        if (disposed) {
          unsub();
          throw new AppError('PLUGIN_WORKER_TERMINATED', '插件进程已终止。', 503);
        }
        subscriptions.set(subId, unsub);
        return { subscriptionId: subId };
      }
      if (method === 'unsubscribeEvents') {
        const subId = requireStringField(params, 'subscriptionId');
        const unsub = subscriptions.get(subId);
        subscriptions.delete(subId);
        unsub?.();
        return { closed: Boolean(unsub) };
      }
    }

    if (service === 'terminal') {
      if (method === 'create') {
        let flowState: WorkerTerminalFlowState | undefined;
        const earlyChunks: string[] = [];
        let earlyExit: { exitCode: number; signal: number | null } | undefined;

        const emitTerminalChunk = (state: WorkerTerminalFlowState, chunk: string) => {
          if (disposed) return;
          const bytes = Math.max(1, Buffer.byteLength(chunk, 'utf8'));
          state.unackedBytes += bytes;
          sendToWorker({
            kind: 'host-stream.chunk',
            streamId: state.terminalId,
            source: 'terminal',
            data: chunk,
            bytes,
          });
          if (!state.paused && state.unackedBytes >= streamWindowBytes) {
            state.paused = true;
            try {
              scoped.terminal.pause(state.terminalId);
            } catch {
              /* Terminal may have exited concurrently. */
            }
          }
        };

        const created = await scoped.terminal.create({
          cwd: optionalStringField(params, 'cwd'),
          cols: optionalNumberField(params, 'cols'),
          rows: optionalNumberField(params, 'rows'),
          onData: (chunk) => {
            if (disposed) return;
            if (!flowState) {
              earlyChunks.push(chunk);
              return;
            }
            emitTerminalChunk(flowState, chunk);
          },
          onExit: (exit) => {
            if (!flowState) {
              earlyExit = exit;
              return;
            }
            ownedTerminals.delete(flowState.terminalId);
            if (disposed) return;
            sendToWorker({
              kind: 'host-stream.end',
              streamId: flowState.terminalId,
              source: 'terminal',
              result: exit,
            });
          },
        });
        if (disposed) {
          if (projectId) {
            await getHostServices()
              ?.closePluginTerminalDirect(pluginId, projectId, created.terminalId)
              .catch(() => undefined);
          }
          throw new AppError('PLUGIN_WORKER_TERMINATED', '插件进程已终止。', 503);
        }
        flowState = { terminalId: created.terminalId, unackedBytes: 0, paused: false };
        if (!earlyExit) {
          ownedTerminals.set(created.terminalId, flowState);
        }
        for (const chunk of earlyChunks) {
          emitTerminalChunk(flowState, chunk);
        }
        if (earlyExit) {
          sendToWorker({
            kind: 'host-stream.end',
            streamId: created.terminalId,
            source: 'terminal',
            result: earlyExit,
          });
        }
        return created;
      }
      if (method === 'write') {
        scoped.terminal.write(
          requireStringField(params, 'terminalId'),
          requireStringField(params, 'data'),
        );
        return { ok: true };
      }
      if (method === 'resize') {
        scoped.terminal.resize(
          requireStringField(params, 'terminalId'),
          optionalNumberField(params, 'cols') ?? 80,
          optionalNumberField(params, 'rows') ?? 24,
        );
        return { ok: true };
      }
      if (method === 'ack') {
        const terminalId = requireStringField(params, 'terminalId');
        const ackBytes = Math.max(0, Math.trunc(optionalNumberField(params, 'bytes') ?? 0));
        const flow = ownedTerminals.get(terminalId);
        if (flow && ackBytes > 0) {
          flow.unackedBytes = Math.max(0, flow.unackedBytes - ackBytes);
          if (flow.paused && flow.unackedBytes <= Math.floor(streamWindowBytes / 2)) {
            flow.paused = false;
            try {
              scoped.terminal.resume(terminalId);
            } catch {
              /* Terminal may have exited concurrently. */
            }
          }
        }
        return { ok: true };
      }
      if (method === 'close') {
        const terminalId = requireStringField(params, 'terminalId');
        ownedTerminals.delete(terminalId);
        return scoped.terminal.close(terminalId);
      }
    }

    throw new AppError(
      'PLUGIN_HOST_METHOD_UNKNOWN',
      `未知宿主服务方法 "${service}.${method}"。`,
      404,
    );
  }

  return {
    async handleCall(message) {
      if (disposed) return;
      try {
        const result = await dispatchCall(message.service, message.method, message.params);
        if (disposed) return;
        sendToWorker({
          kind: 'host-result',
          id: message.id,
          ok: true,
          result: result ?? null,
        });
      } catch (error) {
        if (disposed) return;
        const code = error instanceof AppError ? error.code : 'PLUGIN_HOST_CALL_FAILED';
        const errMessage = error instanceof Error ? error.message : '宿主服务调用失败。';
        sendToWorker({
          kind: 'host-result',
          id: message.id,
          ok: false,
          error: { code, message: errMessage },
        });
      }
    },

    hasActiveResources() {
      return subscriptions.size > 0 || ownedTerminals.size > 0;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const close of subscriptions.values()) {
        try {
          close();
        } catch {
          /* Ignore idempotent subscription close errors. */
        }
      }
      subscriptions.clear();

      const termIds = [...ownedTerminals.keys()];
      ownedTerminals.clear();
      if (termIds.length > 0 && projectId) {
        const container = getHostServices();
        if (container) {
          container.disposePluginResources(pluginId, projectId);
        }
      }
    },
  };
}
