/**
 * @file 提供单个可信连接的工具调用、重放保护、取消和断开入口。
 * @implementation 固定可调用目录，以类型敏感的请求 ID 绑定参数摘要，将存量工具的审批回调隔离到对应执行上下文。
 * @updated 2027-01-01T02:24:43+08:00
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { toolRequestSchema } from '#shared/tools/interop/types.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { CONTROLLED_MCP_TOOL_TIMEOUT_MS } from '#server/modules/runs/execution-policy.js';
import { callHash } from '#server/modules/runs/tools/invocation-gate.js';
import { checkGrant, denied } from '../authorization/check.js';
import type { ToolExecutionContext } from '../contract/types.js';
import { execute } from './execute.js';
import {
  connectionSchema,
  type Approve,
  type Binding,
  type DispatchHost,
  type Receipt,
  type Request,
} from './types.js';

interface Pending {
  hash: string;
  result: Promise<Receipt>;
  controller?: AbortController;
  id: string;
}

export function createToolDispatch(host: DispatchHost) {
  const bound = connectionSchema.parse(host.resolve());
  const closed = new AbortController();
  const connection = AbortSignal.any([host.signal, closed.signal]);
  const active = new AsyncLocalStorage<Approve>();
  // At most 512 bounded previews per grant. Never evict an ID and allow its write to run again.
  const limit = Math.min(512, host.maxRequests ?? 512);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid request limit');
  const requests = new Map<Request['requestId'], Pending>();
  const tools = new Map(
    host.tools(async (operation, signal) => {
      const approve = active.getStore();
      if (!approve) denied();
      return approve(operation, signal);
    }),
  );
  for (const [name, binding] of tools) {
    tools.set(name, { ...binding, descriptor: structuredClone(binding.descriptor) });
  }
  const pages = new Map<string, Binding>();
  const reader = tools.get('read_tool_output');
  const cleanup = () => {
    requests.clear();
    for (const id of pages.keys()) host.recorder.pagedOutputIds.delete(id);
    pages.clear();
    tools.clear();
  };
  if (connection.aborted) cleanup();
  else connection.addEventListener('abort', cleanup, { once: true });

  function blocked(id: string): Receipt {
    if (!connection.aborted)
      host.event('tool.blocked', { toolCallId: id, code: 'MCP_TOOL_NOT_ALLOWED' });
    return {
      toolCallId: id,
      status: 'denied',
      summary: 'denied',
      truncated: false,
      sourceTruncated: false,
    };
  }

  function resolveTool(request: Request, context: ToolExecutionContext) {
    const binding = tools.get(request.name);
    if (!binding || binding.descriptor.publicName !== request.name) denied();
    checkGrant(host, bound, binding.descriptor, context);
    if (binding !== reader) return { binding };
    const id = request.arguments.toolCallId;
    const pageSource = typeof id === 'string' ? pages.get(id) : undefined;
    if (!pageSource) denied();
    checkGrant(host, bound, pageSource.descriptor, context);
    return { binding, pageSource };
  }

  async function dispatch(
    request: Request,
    context: ToolExecutionContext,
    controller: AbortController,
    signal?: AbortSignal,
  ): Promise<Receipt> {
    const id = context.toolCallId;
    const scope = new ResourceScope();
    try {
      const { binding, pageSource } = resolveTool(request, context);
      if (
        binding.descriptor.source.sourceKind.startsWith('plugin-') &&
        Buffer.byteLength(JSON.stringify(request.arguments)) > 65536
      )
        return blocked(id);
      const args = binding.parseArguments(request.arguments);
      let timeout = false;
      scope.setTimeout(() => {
        timeout = true;
        controller.abort();
      }, host.timeoutMs ?? CONTROLLED_MCP_TOOL_TIMEOUT_MS);
      const execution = {
        ...context,
        signal: AbortSignal.any([connection, controller.signal, ...(signal ? [signal] : [])]),
      };
      const receipt = await execute({
        host,
        bound,
        binding,
        pageSource,
        args,
        context: execution,
        timedOut: () => timeout,
        invoke: (approve) => active.run(approve, () => binding.handler(args, execution)),
      });
      if (receipt.page) {
        try {
          if (!reader || reader.descriptor.source.sourceKind !== 'builtin') denied();
          checkGrant(host, bound, reader.descriptor, context);
          pages.set(id, pageSource ?? binding);
          host.recorder.pagedOutputIds.add(id);
        } catch {
          delete receipt.page;
        }
      }
      return receipt;
    } catch {
      return blocked(id);
    } finally {
      scope.dispose();
      const entry = requests.get(request.requestId);
      if (entry) delete entry.controller;
    }
  }

  async function call(raw: unknown, signal?: AbortSignal): Promise<Receipt> {
    const id = randomUUID();
    if (connection.aborted) return blocked(id);
    try {
      const request = toolRequestSchema.parse(raw);
      const { name, requestId } = request;
      const hash = callHash({ name, arguments: request.arguments });
      const prior = requests.get(requestId);
      const context = {
        ...structuredClone(bound),
        toolCallId: prior?.id ?? id,
        signal: connection,
      };
      if (prior) {
        if (prior.hash !== hash) return blocked(id);
        const receipt = await prior.result;
        if (receipt.status === 'succeeded') resolveTool(request, context);
        return structuredClone(receipt);
      }
      if (requests.size >= limit) return blocked(id);
      const controller = new AbortController();
      // Publish before any reentrant callbacks, including a refusal. New grants require new IDs.
      const result = Promise.resolve().then(() => dispatch(request, context, controller, signal));
      requests.set(requestId, { hash, result, controller, id });
      return structuredClone(await result);
    } catch {
      return blocked(id);
    }
  }

  return {
    call,
    cancel(requestId: Request['requestId']) {
      requests.get(requestId)?.controller?.abort();
    },
    close() {
      closed.abort();
    },
  };
}
