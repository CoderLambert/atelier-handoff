/**
 * @file Project-scoped RPC transport for the local Orca panel adapters.
 * @implementation Routes requests and terminal events over the installed worker host bridge.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { createWorkerHostBridge, normalizeHostCallResult } from '@atelier/plugin-sdk/worker';
import { z } from 'zod';
import { framePolicy } from './policy.js';
import { orcaAgentTools } from '#shared/plugins/orca-tools.js';
import { orcaPackages } from '#shared/plugins/orca-catalog.js';

const envelope = z.record(z.string(), z.unknown());
const request = z.object({ id: z.string(), method: z.string(), params: z.unknown().optional() });
export const bridge = createWorkerHostBridge();
async function lookupProject() {
  return z
    .object({ id: z.string(), name: z.string() })
    .nullable()
    .parse(await bridge.hostCall('workspace', 'getActiveProject'));
}
export async function project() {
  const workspace = await lookupProject();
  if (!workspace) throw new Error('Project unavailable / 项目不可用');
  return workspace;
}
async function readContext(
  input: unknown,
  terminalIds: () => readonly string[],
  readBranch?: () => Promise<string>,
) {
  z.strictObject({}).parse(input ?? {});
  const workspace = await lookupProject();
  if (!workspace) return null;
  const { id, name } = workspace;
  return {
    workspaceId: id,
    displayName: name,
    branch: (await readBranch?.().catch(() => '')) ?? '',
    terminals: terminalIds().map((terminalId) => ({ id: terminalId })),
  };
}

export function serve(
  directory: (typeof orcaPackages)[number]['directory'],
  handle: (method: string, input: unknown) => Promise<unknown>,
  options: {
    agent?: (method: string, input: unknown, signal: AbortSignal) => Promise<unknown>;
    event?: (message: Record<string, unknown>) => void;
    terminalIds?: () => readonly string[];
    readBranch?: () => Promise<string>;
  } = {},
) {
  const pkg = orcaPackages.find((p) => p.directory === directory);
  if (!pkg) throw new Error('Unknown Orca worker');
  const policy = framePolicy(pkg.id);
  const active = new Map<string, AbortController>();
  const tools = new Set<string>(orcaAgentTools[directory].map((t) => t.method));
  function dispatch(method: string, input: unknown, signal: AbortSignal) {
    signal.throwIfAborted();
    if (tools.has(method) && options.agent) return options.agent(method, input, signal);
    if (policy.host.get(method) === 'workspace')
      return readContext(input, options.terminalIds ?? (() => []), options.readBranch);
    if (!policy.bridge.has(method)) throw new Error('Read-only or unavailable worker operation');
    return handle(method, input);
  }
  process.on('message', (raw: unknown) => {
    const parsed = envelope.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.kind === 'rpc.cancel' && typeof message.id === 'string') {
      active.get(message.id)?.abort();
      return;
    }
    if (message.kind === 'host-result') {
      const result = normalizeHostCallResult(message);
      if (result) bridge.handleHostResult(result);
      return;
    }
    if (message.kind) {
      options.event?.(message);
      return;
    }
    const rpc = request.safeParse(message);
    if (!rpc.success) return;
    const { id, method, params } = rpc.data;
    if (active.has(id)) return;
    const controller = new AbortController();
    active.set(id, controller);
    void Promise.resolve()
      .then(() => dispatch(method, params, controller.signal))
      .then(
        (result) => process.send?.({ id, ok: true, result }),
        (error) =>
          process.send?.({
            id,
            ok: false,
            error: {
              code: 'ORCA_REQUEST_FAILED',
              message: error instanceof Error ? error.message : String(error),
            },
          }),
      )
      .finally(() => active.delete(id));
  });
}
