/**
 * @file 将已安装并启用的外部插件声明式 workerTools 自动映射为当前会话的受控 MCP 工具。
 * @implementation 注册期按项目启用态、serverEntry 与权限（backend-worker + mcp-tools）裁剪且禁止覆盖内置或 storageTools 同名工具，执行期复检启用态并通过隔离 Node.js Worker 执行自定义业务逻辑。
 * @updated 2026-12-17T23:59:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  RESERVED_WORKER_TOOL_PARAM_NAMES,
  type InstalledExternalPlugin,
  type PluginWorkerToolParamSpec,
} from '#shared/plugins/index.js';
import type { PluginLifecycleService } from '../types.js';
import type { ExternalPluginWorkerHost } from './worker-host.js';

export interface ExternalWorkerToolRegistrationHost {
  readonly projectId?: string | null;
  readonly pluginLifecycle?: PluginLifecycleService;
  readonly pluginWorkerHost?: Pick<ExternalPluginWorkerHost, 'call'>;
  verifyCurrent(): void;
}

export interface ExternalWorkerToolRegistrar {
  custom<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: Shape,
    handler: (args: z.infer<z.ZodObject<Shape>>) => Promise<unknown>,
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

export function registerExternalPluginWorkerTools(
  host: ExternalWorkerToolRegistrationHost,
  registration: ExternalWorkerToolRegistrar,
): void {
  const { pluginLifecycle, pluginWorkerHost, projectId, verifyCurrent } = host;
  if (!pluginLifecycle || !pluginWorkerHost) return;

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

  for (const plugin of pluginLifecycle.listInstalled()) {
    if (!canExposeWorkerTools(plugin, pluginLifecycle, projectId)) continue;
    const tools = plugin.manifest.contributes.workerTools ?? [];

    for (const tool of tools) {
      if (seenNames.has(tool.name)) continue;
      seenNames.add(tool.name);

      const inputShape = buildToolInputShape(tool.parameters);
      registration.mcpTools.push(
        registration.custom(tool.name, tool.description, inputShape, async (args) => {
          verifyCurrent();
          if (!pluginLifecycle.isEnabled(plugin.id, projectId)) {
            throw new AppError('PLUGIN_DISABLED', `插件「${plugin.id}」当前已停用。`, 403);
          }
          const latest = pluginLifecycle.getInstalledRecord(plugin.id);
          if (
            !latest ||
            !latest.grantedPermissions.includes('backend-worker') ||
            !latest.grantedPermissions.includes('mcp-tools')
          ) {
            throw new AppError(
              'PLUGIN_PERMISSION_DENIED',
              `插件「${plugin.id}」缺少执行 workerTools 所需的 backend-worker / mcp-tools 权限。`,
              403,
            );
          }
          const result = await pluginWorkerHost.call(plugin.id, tool.method, args, { projectId });
          return result === undefined ? null : result;
        }),
      );
    }
  }
}
