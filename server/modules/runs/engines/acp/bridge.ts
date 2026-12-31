/**
 * @file 为单轮 ACP 提供一项只读诊断与独立的宿主授权校验。
 * @implementation 在受监督代理的 tools/list 中确认匹配来源和修订。人工单次批准绑定原参数，实际调用仍由 IA06 再授权。
 * @updated 2027-01-01T03:05:05+08:00
 */
import { randomUUID } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import { checkGrant, denied } from '#server/modules/runs/capabilities/authorization/check.js';
import {
  connectionSchema,
  type Binding,
  type DispatchHost,
} from '#server/modules/runs/capabilities/dispatch/types.js';
import { openStdioBridge } from '#server/modules/runs/capabilities/stdio/index.js';
import type { EngineContext } from '../router/types.js';
import { AcpError, diagnostic } from './profile.js';

function permitted(tool: ToolDescriptor) {
  const { source } = tool;
  return (
    source.sourceKind === 'builtin' &&
    source.ownerId === 'atelier.lsp' &&
    source.localName === diagnostic &&
    tool.publicName === diagnostic &&
    tool.revision === '1' &&
    tool.scope === 'workspace' &&
    tool.access === 'read'
  );
}

export async function connectBridge(
  engine: ChildProcess,
  context: EngineContext,
  host: DispatchHost,
  proxyEntry?: string,
) {
  const bound = connectionSchema.parse(host.resolve());
  const { sessionId, engine: kind, scope, generation } = context.binding;
  if (
    !isDeepStrictEqual(bound, {
      sessionId,
      engine: kind,
      scope,
      generation,
      runId: context.run.id,
      actor: { kind: 'main' },
    }) ||
    host.signal !== context.signal ||
    host.workingDirectory !== context.workingDirectory
  )
    denied();
  let tool: Binding | undefined;
  let listed = false;
  let ready = () => {};
  const listing = new Promise<void>((resolve) => {
    ready = resolve;
  });
  let grant: { id: string; args: unknown } | undefined;
  const verify = () => {
    context.verifyCurrent();
    if (!tool || !listed) denied();
    checkGrant(host, bound, tool.descriptor, {
      ...bound,
      signal: host.signal,
      toolCallId: randomUUID(),
    });
    return tool;
  };
  const bridge = await openStdioBridge({
    engine,
    proxyEntry,
    allow: permitted,
    ttlMs: 3600000,
    host: {
      ...host,
      authorize(descriptor, execution) {
        const value = host.authorize(descriptor, execution);
        if (permitted(descriptor) && isDeepStrictEqual(value, descriptor)) {
          listed = true;
          ready();
        }
        return value;
      },
      tools(approve) {
        const candidate = host.tools(approve).get(diagnostic);
        if (!candidate || !permitted(candidate.descriptor)) throw new AcpError('mcp_unavailable');
        tool = candidate;
        return new Map([
          [
            diagnostic,
            {
              ...candidate,
              parseArguments(value: unknown) {
                const current = grant;
                grant = undefined;
                if (!current || !isDeepStrictEqual(current.args, value)) denied();
                return candidate.parseArguments(value);
              },
            },
          ],
        ]);
      },
    },
  });
  return {
    ...bridge,
    listing,
    authorize(id: string, args: unknown) {
      if (grant) denied();
      verify().parseArguments(args);
      grant = { id, args: structuredClone(args) };
    },
    release(id: string) {
      if (grant?.id === id) grant = undefined;
    },
    check(args: unknown) {
      verify().parseArguments(args);
    },
  };
}
export type Bridge = Awaited<ReturnType<typeof connectBridge>>;
