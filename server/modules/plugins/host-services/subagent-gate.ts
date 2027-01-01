/**
 * @file 为项目插件的只读业务预览绑定一次性前台动作、独立授权与逐次确认。
 * @implementation 仅接收宿主注入的权威端口；按插件与项目撤销旧门面，在确认、执行和结果交付之间复核摘要、权限与目标版本。
 * @updated 2026-12-31T23:00:00+08:00
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ExternalPluginPermission } from '#shared/plugins/types.js';
import {
  subagentOperationInputSchema,
  subagentOperationResultSchema,
  type SubagentOperationInput,
} from '#shared/subagents/operations.js';
import type { InstalledExternalPluginRecord } from '../types.js';
import { matchesResourceScope } from './shared.js';
import type {
  PluginHostServiceBindings,
  PluginResourceScope,
  ScopedPluginHostServices,
} from './types.js';

const permissions = {
  'review-diff': 'git:read',
  'generate-snippet': 'workspace-fs:read',
} as const satisfies Record<SubagentOperationInput['operationId'], ExternalPluginPermission>;
const denied = Object.freeze({ ok: false, reason: 'permission-denied' } as const);
const aborted = Object.freeze({ ok: false, reason: 'aborted' } as const);
const timeout = Object.freeze({ ok: false, reason: 'timeout' } as const);
const nested = new AsyncLocalStorage<boolean>();
type Api = NonNullable<ScopedPluginHostServices['subagents']>;

export function createPluginOperationGate(
  port: NonNullable<PluginHostServiceBindings['subagents']>,
  authorize: (
    pluginId: string,
    projectId: string,
    permission: ExternalPluginPermission,
  ) => InstalledExternalPluginRecord,
) {
  const leases = new Map<string, Map<string, AbortController>>();
  const consumed = new WeakSet<object>();
  let disposed = false;
  let busy = false;

  function revoke(pluginId?: string, scope?: PluginResourceScope) {
    for (const [id, projects] of leases) {
      if (pluginId !== undefined && id !== pluginId) continue;
      for (const [project, lease] of projects) {
        if (!matchesResourceScope(project, scope)) continue;
        projects.delete(project);
        lease.abort();
      }
      if (!projects.size) leases.delete(id);
    }
  }

  function bind(pluginId: string, projectId: string, packageDigest?: string): Api | undefined {
    if (disposed || !packageDigest) return undefined;
    const projects = leases.get(pluginId) ?? new Map<string, AbortController>();
    leases.set(pluginId, projects);
    const lease = projects.get(projectId) ?? new AbortController();
    projects.set(projectId, lease);

    const invoke: Api['invoke'] = async (raw: unknown) => {
      if (disposed || lease.signal.aborted) return aborted;
      if (nested.getStore() || busy) return { ok: false, reason: 'busy' };
      busy = true;
      try {
        return await nested.run(true, async (): ReturnType<Api['invoke']> => {
          const parsed = subagentOperationInputSchema.safeParse(raw);
          if (!parsed.success) return { ok: false, reason: 'invalid-target' };
          const request = parsed.data;
          Object.freeze(request.input);
          Object.freeze(request);
          const scope = Object.freeze({ pluginId, projectId, packageDigest, request });
          const permission = permissions[request.operationId];
          function allowed() {
            try {
              const record = authorize(pluginId, projectId, permission);
              return (
                record.id === pluginId &&
                record.manifest.id === pluginId &&
                record.packageDigest === packageDigest &&
                record.manifest.permissions.includes(permission) &&
                port.isAllowed(scope) === true &&
                !lease.signal.aborted
              );
            } catch {
              return false;
            }
          }
          if (!allowed()) return denied;
          const action = port.consumeUserAction(scope);
          if (!action || consumed.has(action)) return denied;
          consumed.add(action);
          if (
            action.source !== 'foreground-user' ||
            action.pluginId !== pluginId ||
            action.projectId !== projectId ||
            action.packageDigest !== packageDigest ||
            action.operationId !== request.operationId ||
            action.objectVersion !== request.objectVersion ||
            !(action.signal instanceof AbortSignal)
          )
            return denied;

          const deadline = new AbortController();
          const signal = AbortSignal.any([lease.signal, action.signal, deadline.signal]);
          const current = () => allowed() && action.isCurrent() === true && !signal.aborted;
          if (!current()) return denied;
          const timer = setTimeout(() => deadline.abort(), 180_000);
          const cancelled = Symbol('cancelled');
          let cancel = () => {};
          const stop = new Promise<typeof cancelled>((resolve) => {
            cancel = () => resolve(cancelled);
            signal.addEventListener('abort', cancel, { once: true });
          });
          try {
            const confirmed = await Promise.race([stop, port.confirm(scope, signal)]);
            if (confirmed === cancelled) return deadline.signal.aborted ? timeout : aborted;
            if (confirmed !== true || !current()) return denied;
            const response = await Promise.race([stop, port.invoke(scope, signal)]);
            if (response === cancelled) return deadline.signal.aborted ? timeout : aborted;
            const result = subagentOperationResultSchema.safeParse(response);
            if (!current()) return aborted;
            if (
              !result.success ||
              result.data.operationId !== request.operationId ||
              result.data.objectVersion !== request.objectVersion
            ) {
              return { ok: false, reason: 'invalid-target' };
            }
            return { ok: true, data: result.data };
          } catch {
            if (deadline.signal.aborted) return timeout;
            return signal.aborted ? aborted : { ok: false, reason: 'module-unavailable' };
          } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', cancel);
          }
        });
      } catch {
        return denied;
      } finally {
        busy = false;
      }
    };
    return Object.freeze({ invoke });
  }

  return {
    bind,
    revoke,
    dispose() {
      disposed = true;
      revoke();
    },
  };
}
