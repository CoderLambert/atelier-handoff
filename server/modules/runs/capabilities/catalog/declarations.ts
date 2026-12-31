/**
 * @file 将各域的注册操作收集为中立工具声明。
 * @implementation 与名称保留策略共享 LSP 只读名单，向最终注册的处理器传递宿主执行上下文，Claude 保留旧调用方式。
 * @updated 2027-01-01T02:44:48+08:00
 */
import { z } from 'zod';
import { allWorkbenchActions } from '#shared/actions/index.js';
import type {
  CustomToolExtras,
  CustomToolRegistrar,
  McpTools,
  ToolRegistration,
} from '#server/modules/runs/mcp-tools/types.js';
import type { ToolExecutionContext } from '../contract/types.js';
import type { Declaration } from './types.js';

export const readOnlyBuiltins: ReadonlySet<string> = new Set([
  'lsp_definition',
  'lsp_references',
  'lsp_hover',
  'lsp_document_symbols',
  'list_tickets',
  'list_scheduled_tasks',
  'get_scheduled_task_run',
  'list_cross_project_scheduled_tasks',
  'read_skill_resource',
  'browser_snapshot',
  'browser_wait_for',
]);

function builtin(
  ownerId: string,
  name: string,
  extras?: CustomToolExtras,
): Pick<Declaration, 'source' | 'access' | 'revision'> {
  const action =
    ownerId === 'atelier.workbench' && allWorkbenchActions.find((a) => a.llmToolName === name);
  if (action)
    return {
      source: { sourceKind: 'workbench', ownerId: action.id, localName: name },
      access: action.riskLevel === 'ui' || action.riskLevel === 'read' ? 'ui' : 'approval',
      revision: '1',
    };
  return {
    source: { sourceKind: 'builtin', ownerId, localName: name },
    access:
      name === 'render_ui' || name === 'request_clarification'
        ? 'ui'
        : extras?.annotations?.readOnlyHint || readOnlyBuiltins.has(name)
          ? 'read'
          : 'approval',
    revision: '1',
  };
}

export function createCollector() {
  const mcpTools: McpTools = [];
  const declarations = new WeakMap<McpTools[number], Declaration>();
  const path = z.string().min(1).max(1000);
  const reason = z.string().min(1).max(1000);
  function registration(ownerId: string): ToolRegistration {
    const custom: CustomToolRegistrar = <S extends z.ZodRawShape>(
      name: string,
      description: string,
      schema: S,
      handler: (
        args: z.infer<z.ZodObject<S>>,
        id: string,
        sdkPromptId?: string,
        context?: ToolExecutionContext,
      ) => Promise<unknown>,
      extras?: CustomToolExtras,
      metadata?: Parameters<CustomToolRegistrar>[5],
    ) => {
      if (typeof handler !== 'function') throw new Error('Missing tool handler');
      const handle = { name };
      declarations.set(handle, {
        name,
        description,
        schema,
        extras,
        ...(metadata ?? builtin(ownerId, name, extras)),
        // Both transports parse this same shape before entering the domain handler.
        handler: (args, id, sdkPromptId, context) =>
          handler(args as z.infer<z.ZodObject<S>>, id, sdkPromptId, context),
      });
      return handle;
    };
    return { custom, path, reason, mcpTools };
  }
  function selected() {
    return mcpTools.map((handle) => {
      const declaration = declarations.get(handle);
      if (!declaration) throw new Error('Missing tool declaration');
      return declaration;
    });
  }
  function append(declaration: Declaration) {
    const handle = { name: declaration.name };
    declarations.set(handle, declaration);
    mcpTools.push(handle);
  }
  return { registration, selected, mcpTools, append };
}
