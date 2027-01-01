/**
 * @file 为单个外部引擎运行开放已验收的 MCP 工具。
 * @implementation 逐项限制终端输入、插件和协作工具，强制 Codex 主线程核销，连接到期时统一取消。
 * @updated 2027-01-01T03:21:00+08:00
 */
import { collaborationAction } from '#server/modules/runs/mcp-tools/collaboration/policy.js';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import { listenOnce } from '#server/infra/agent/interop-channel/listener.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { checkGrant } from '../authorization/check.js';
import { createToolDispatch } from '../dispatch/index.js';
import { connectionSchema, type Binding, type DispatchHost } from '../dispatch/types.js';
import { SessionTransport } from './transport.js';

const callSchema = CallToolRequestSchema.extend({
  params: CallToolRequestSchema.shape.params.omit({ task: true }).strict(),
});

export async function openStdioBridge(options: {
  engine: ChildProcess;
  host: DispatchHost;
  /** Only select tools safe for all callers sharing the engine's native MCP session. */
  allow: (descriptor: ToolDescriptor) => boolean;
  ttlMs: number;
  /** Verify each call against an independently approved main-thread item. */
  claim?: (params: unknown) => boolean;
  /** Absolute entry in the trusted installed runtime, never supplied by the project. */
  proxyEntry?: string;
}) {
  const { host, ttlMs } = options;
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 3600000)
    throw new RangeError('interop_invalid_ttl');
  host.signal.throwIfAborted();
  const expires = performance.now() + ttlMs;
  const bound = connectionSchema.parse(host.resolve());
  if (bound.engine === 'claude' || bound.actor.kind === 'unknown')
    throw new Error('interop_not_authorized');
  const scope = new ResourceScope();
  const close = () => scope.dispose();
  const closed = new Promise<void>((resolve) => {
    scope.add(resolve);
  });
  scope.setTimeout(close, ttlMs);
  host.signal.addEventListener('abort', close, { once: true });
  scope.add(() => host.signal.removeEventListener('abort', close));
  const descriptors: ToolDescriptor[] = [];
  const active = () => !scope.isDisposed && performance.now() < expires;
  try {
    const dispatch = createToolDispatch({
      ...host,
      resolve: () => (active() && isDeepStrictEqual(bound, host.resolve()) ? bound : undefined),
      tools(approve) {
        const entries = host.tools(approve);
        const selected = new Map<string, Binding>();
        for (const [name, binding] of entries) {
          const tool = structuredClone(binding.descriptor);
          if (
            name !== tool.publicName ||
            ((collaborationAction(tool) || tool.source.sourceKind.startsWith('plugin-')) &&
              (!options.claim || bound.engine !== 'codex' || bound.actor.kind !== 'main')) ||
            (tool.access !== 'read' &&
              !(
                options.claim &&
                bound.engine === 'codex' &&
                bound.actor.kind === 'main' &&
                tool.access === 'approval' &&
                (collaborationAction(tool) ||
                  (tool.source.sourceKind === 'builtin' &&
                    tool.source.ownerId === 'atelier.terminal' &&
                    tool.source.localName === 'terminal_input' &&
                    name === 'terminal_input' &&
                    tool.revision === '1'))
              )) ||
            !options.allow(structuredClone(tool))
          )
            continue;
          descriptors.push(tool);
          selected.set(name, binding);
        }
        return selected;
      },
    });
    scope.add(() => dispatch.close());
    if (!isDeepStrictEqual(bound, host.resolve()) || !active()) throw new Error('interop_expired');
    const config = await listenOnce({
      scope,
      engine: options.engine,
      proxyEntry: options.proxyEntry,
      async accept(socket) {
        const server = new Server(
          { name: 'atelier', version: '1' },
          { capabilities: { tools: {} } },
        );
        const transport = new SessionTransport(socket, dispatch.cancel);
        let ready = false;
        server.oninitialized = () => {
          ready = Boolean(server.getClientVersion());
        };
        server.onerror = close;
        server.onclose = close;
        scope.add(() => {
          void server.close();
        });
        server.setRequestHandler(ListToolsRequestSchema, async () => {
          if (!ready || !active()) return { tools: [] };
          const context = { ...bound, toolCallId: randomUUID(), signal: host.signal };
          const tools = descriptors.flatMap((tool) => {
            try {
              checkGrant(host, bound, tool, context);
              return [
                {
                  name: tool.publicName,
                  description: tool.description,
                  inputSchema: tool.inputSchema,
                },
              ];
            } catch {
              return [];
            }
          });
          return { tools };
        });
        server.setRequestHandler(callSchema, async ({ params }, { requestId, signal }) => {
          if (
            !ready ||
            !active() ||
            !transport.accepts(requestId) ||
            signal.aborted ||
            (options.claim && !options.claim(params))
          )
            return { isError: true, content: [{ type: 'text', text: 'denied' }] };
          const receipt = await dispatch.call(
            { requestId, name: params.name, arguments: params.arguments ?? {} },
            signal,
          );
          return {
            isError: receipt.status !== 'succeeded',
            content: [{ type: 'text', text: receipt.summary }],
            structuredContent: receipt,
          };
        });
        await server.connect(transport);
      },
    });
    if (!active()) throw new Error('interop_expired');
    return { ...config, close, closed };
  } catch (error) {
    close();
    throw error;
  }
}
