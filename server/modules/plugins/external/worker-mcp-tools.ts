/**
 * @file 将已安装并启用的外部插件声明式 workerTools 自动映射为当前会话的受控 MCP 工具。
 * @implementation 注册期保留来源与包摘要，按 run.mode 与 access（默认 approval）裁剪并为 read 工具透传 readOnlyHint；执行期统一 64 KiB 入参校验与返回值封顶、host.approve 审批、TOCTOU 二次复检（启用态/权限/packageDigest）、toolSignal 取消绑定与 mcp.call_started/finished 审计事件。
 * @updated 2027-01-01T03:05:03+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import {
  RESERVED_WORKER_TOOL_PARAM_NAMES,
  type InstalledExternalPlugin,
  type PluginToolAccess,
  type PluginWorkerToolParamSpec,
} from '#shared/plugins/index.js';
import type { PluginLifecycleService } from '../types.js';
import {
  READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS,
  assertEditModeForPluginMcp,
  encodeAndCheckPluginMcpArgs,
  formatPluginMcpCommand,
  runWithPluginMcpAudit,
  type ExternalPluginMcpHost,
  type ExternalPluginMcpToolExtras,
} from './mcp-governance.js';
import { MCP_WORKER_TOOL_ORIGIN } from './worker-host/types.js';
import type { ExternalPluginWorkerHost } from './worker-host.js';

export interface ExternalWorkerToolRegistrationHost extends ExternalPluginMcpHost {
  readonly pluginLifecycle?: PluginLifecycleService;
  readonly pluginWorkerHost?: Pick<ExternalPluginWorkerHost, 'call'>;
}

export interface ExternalWorkerToolRegistrar {
  custom<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: Shape,
    handler: (args: z.infer<z.ZodObject<Shape>>, id: string) => Promise<unknown>,
    extras?: ExternalPluginMcpToolExtras,
    metadata?: Pick<ToolDescriptor, 'source' | 'revision' | 'access'>,
  ): unknown;
  mcpTools: unknown[];
}

function buildParamZodType(spec: PluginWorkerToolParamSpec): z.ZodTypeAny {
  let schema: z.ZodTypeAny;
  switch (spec.type) {
    case 'string':
      schema =
        spec.enum && spec.enum.length > 0 ? z.enum(spec.enum as [string, ...string[]]) : z.string();
      break;
    case 'number':
      schema = z.number();
      break;
    case 'boolean':
      schema = z.boolean();
      break;
    case 'object':
      schema = z.record(z.string(), z.unknown());
      break;
    case 'array':
      schema = z.array(z.unknown());
      break;
  }
  if (spec.description) {
    schema = schema.describe(spec.description);
  }
  return spec.required ? schema : schema.optional();
}

function buildToolInputShape(
  parameters?: Readonly<Record<string, PluginWorkerToolParamSpec>>,
): z.ZodRawShape {
  const shape: Record<string, z.ZodTypeAny> = {};
  if (!parameters) return shape;
  for (const [paramName, spec] of Object.entries(parameters)) {
    if (RESERVED_WORKER_TOOL_PARAM_NAMES.has(paramName)) continue;
    Object.defineProperty(shape, paramName, {
      value: buildParamZodType(spec),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return shape;
}

function canExposeWorkerTools(
  plugin: InstalledExternalPlugin,
  lifecycle: PluginLifecycleService,
  projectId?: string | null,
): boolean {
  if (!lifecycle.isEnabled(plugin.id, projectId)) return false;
  if (!plugin.manifest.serverEntry) return false;
  if (!plugin.grantedPermissions.includes('backend-worker')) return false;
  if (!plugin.grantedPermissions.includes('mcp-tools')) return false;
  return Boolean(plugin.manifest.contributes.workerTools?.length);
}

function assertWorkerPluginAuthorized(
  lifecycle: PluginLifecycleService,
  pluginId: string,
  expectedDigest: string,
  projectId?: string | null,
): void {
  if (!lifecycle.isEnabled(pluginId, projectId)) {
    throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前已停用。`, 403);
  }
  const latest = lifecycle.getInstalledRecord(pluginId);
  if (
    !latest ||
    !latest.grantedPermissions.includes('backend-worker') ||
    !latest.grantedPermissions.includes('mcp-tools')
  ) {
    throw new AppError(
      'PLUGIN_PERMISSION_DENIED',
      `插件「${pluginId}」缺少执行 workerTools 所需的 backend-worker / mcp-tools 权限。`,
      403,
    );
  }
  if (latest.packageDigest !== expectedDigest) {
    throw new AppError(
      'PLUGIN_PACKAGE_CHANGED',
      `插件「${pluginId}」包摘要已变更，当前调用已中止。`,
      409,
    );
  }
}

export function registerExternalPluginWorkerTools(
  host: ExternalWorkerToolRegistrationHost,
  registration: ExternalWorkerToolRegistrar,
  installed?: readonly InstalledExternalPlugin[],
): void {
  const { pluginLifecycle, pluginWorkerHost, projectId } = host;
  if (!pluginLifecycle || !pluginWorkerHost) return;

  const isEditMode = host.run.mode === 'edit';
  const seenNames = new Set<string>();
  for (const existing of registration.mcpTools) {
    if (
      typeof existing === 'object' &&
      existing !== null &&
      'name' in existing &&
      typeof existing.name === 'string'
    ) {
      seenNames.add(existing.name);
    }
  }

  for (const plugin of installed ?? pluginLifecycle.listInstalled()) {
    if (!canExposeWorkerTools(plugin, pluginLifecycle, projectId)) continue;
    const tools = plugin.manifest.contributes.workerTools ?? [];
    const expectedDigest = plugin.packageDigest;

    for (const tool of tools) {
      // Legacy direct registrars can arrive with a pre-populated array. Catalog batches
      // start empty and resolve the complete set of eligible declarations together.
      if (!installed && seenNames.has(tool.name)) {
        host.event('mcp.registration_conflict', { pluginId: plugin.id, name: tool.name });
        continue;
      }

      const access: PluginToolAccess = tool.access ?? 'approval';
      if (!isEditMode && access === 'approval') continue;

      if (!installed) seenNames.add(tool.name);

      const metadata = {
        source: { sourceKind: 'plugin-worker', ownerId: plugin.id, localName: tool.name },
        revision: plugin.packageDigest,
        access,
      } as const;
      const extras = {
        ...(access === 'read' ? READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS : {}),
        searchHint: `plugin ${plugin.id} ${tool.name} worker 插件能力`,
      };
      const inputShape = buildToolInputShape(tool.parameters);
      registration.mcpTools.push(
        registration.custom(
          tool.name,
          tool.description,
          inputShape,
          async (args, toolCallId) => {
            const resolvedToolCallId = toolCallId || randomUUID();
            encodeAndCheckPluginMcpArgs(args);
            host.verifyCurrent();
            assertWorkerPluginAuthorized(pluginLifecycle, plugin.id, expectedDigest, projectId);

            if (access === 'approval') {
              assertEditModeForPluginMcp(host);
              await host.approve(
                {
                  toolCallId: resolvedToolCallId,
                  kind: 'mcp',
                  command: formatPluginMcpCommand(plugin.id, tool.name, args),
                  reason: `通过插件 ${plugin.id} 的 Worker 工具 ${tool.name} 调用方法 ${tool.method}。`,
                },
                host.toolSignal(),
              );
              host.verifyCurrent();
              await host.verifyDispatch();
              assertEditModeForPluginMcp(host);
              assertWorkerPluginAuthorized(pluginLifecycle, plugin.id, expectedDigest, projectId);
            } else {
              await host.verifyDispatch();
              assertWorkerPluginAuthorized(pluginLifecycle, plugin.id, expectedDigest, projectId);
            }

            return runWithPluginMcpAudit({
              host,
              pluginId: plugin.id,
              source: 'plugin-worker',
              toolName: tool.name,
              toolCallId: resolvedToolCallId,
              execute: async () => {
                const result = await pluginWorkerHost.call(plugin.id, tool.method, args, {
                  projectId,
                  signal: host.toolSignal(),
                  expectedDigest,
                  ...(tool.mcpOnly ? { origin: MCP_WORKER_TOOL_ORIGIN } : {}),
                });
                return result === undefined ? null : result;
              },
            });
          },
          extras,
          metadata,
        ),
      );
    }
  }
}
