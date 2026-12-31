/**
 * @file 装配运行的 Atelier MCP 工具并统一处理 SDK 工具回执。
 * @implementation 从注册 schema 派生票据解析器，在取消作用域内核验执行；大工具集按单工具 alwaysLoad/searchHint 渐进式披露并附带含 mcp_discover 命名空间目录的域索引 instructions，外部 404 提示只读降级，普通项目对话支持只读子代理草稿预览，压缩轮次免挂 MCP 工具。
 * @updated 2026-12-31T21:51:00+08:00
 */
import { createSdkMcpServer, tool, type Options } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { workspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { isWorkspaceFreeScope, resolveRunScope } from '#shared/run/scope.js';
import { callMcp } from '#server/infra/skills/extension-mcp.js';
import { customOutputSummary, modelOutputSummary } from '#server/infra/tools/output-context.js';
import { registerBranchOrchestrationTools } from './branch-orchestration-tools.js';
import { registerBrowserTools } from './browser-tools.js';
import { registerBuiltinTools, registerWeatherAndCommand } from './builtin-tools.js';
import { registerExtensionTools, registerSkillBindings } from './extension-tools.js';
import { registerDiscovery } from './discovery/catalog.js';
import { registerLspTools } from './lsp-tools.js';
import { registerQuickCommandTools } from './quick-command-tools.js';
import { registerSnippetTools } from './snippet-tools.js';
import { registerSubagentPreview } from './subagent-preview.js';
import { registerTerminalTools } from './terminal-tools.js';
import { registerScheduleTools } from './schedule-tools.js';
import {
  registerExternalPluginStorageTools,
  registerExternalPluginWorkerTools,
} from '#server/modules/plugins/index.js';
import { registerTicketTools } from './ticket-tools.js';
import { registerUiTools } from './ui-tools.js';
import { registerWorkbenchActionTools } from './workbench-action-tools.js';
import { registerWorkspaceFreeTools } from './workspace-free-tools.js';
import { CONTROLLED_MCP_TOOL_TIMEOUT_MS } from '../execution-policy.js';
import {
  buildAtelierMcpInstructions,
  resolveToolDisclosureExtras,
  shouldAlwaysLoadMcpServer,
} from './disclosure-policy.js';
import type {
  CustomToolRegistrar,
  McpTools,
  ParseMcpInput,
  RunMcpToolHost,
  RunnerMcpServices,
  ToolRegistration,
} from './types.js';

export type { RunMcpToolHost, RunnerMcpServices, ToolRegistration };

export const planEditServerName = 'atelier_edit';

function runMcpServers(
  tools: McpTools,
  name = 'atelier',
  allowDeferred = true,
  mcp: ReturnType<typeof registerDiscovery> = [],
): { mcpServers: NonNullable<Options['mcpServers']>; deferredMcpTools: boolean } {
  if (!tools.length) return { mcpServers: {}, deferredMcpTools: false };
  const eager = !allowDeferred || shouldAlwaysLoadMcpServer(tools);
  return {
    mcpServers: {
      [name]: createSdkMcpServer({
        name,
        tools,
        ...(eager
          ? { alwaysLoad: true }
          : {
              instructions:
                buildAtelierMcpInstructions(mcp) +
                (tools.some((t) => t.name === 'preview_subagent')
                  ? '\n- preview_subagent (子代理草稿): draft a Claude Code agent for review only, never save or activate it'
                  : ''),
            }),
        timeout: CONTROLLED_MCP_TOOL_TIMEOUT_MS,
      }),
    },
    deferredMcpTools: !eager,
  };
}

function keepMcpInputs(inputs: Map<string, ParseMcpInput>, tools: McpTools, server: string) {
  const names = new Set(tools.map(({ name }) => `mcp__${server}__${name}`));
  for (const name of inputs.keys()) if (!names.has(name)) inputs.delete(name);
}

function createCustomTool(
  host: RunMcpToolHost,
  mcpInputs: Map<string, ParseMcpInput>,
  server: string,
): CustomToolRegistrar {
  const {
    signal,
    branchSignal,
    run,
    toolContext,
    toolWork,
    sendInsertion,
    claimTool,
    finishTool,
    cleanError,
    pagedOutputIds,
    verifyDispatch,
  } = host;
  const custom: CustomToolRegistrar = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: S,
    handler: (args: z.infer<z.ZodObject<S>>, id: string, sdkPromptId?: string) => Promise<unknown>,
    extras?: Parameters<typeof tool>[4],
  ) => {
    const fullName = `mcp__${server}__${name}`;
    const inputSchema = z.strictObject(schema);
    mcpInputs.set(fullName, (input) => inputSchema.parse(input));
    return tool(
      name,
      description,
      { ...schema, atelierTicket: z.string().optional() },
      async (input) => {
        const { atelierTicket, ...args } = input;
        const entry = claimTool(atelierTicket, fullName, args);
        if (!entry)
          return {
            isError: true,
            content: [{ type: 'text' as const, text: '工具调用与已验证参数不匹配，操作未执行。' }],
          };
        const { id } = entry;
        const branch = entry.subagentId ? branchSignal(entry.subagentId) : undefined;
        const scope = branch ? AbortSignal.any([signal, branch]) : signal;
        const work = toolContext.run(scope, async () => {
          try {
            await verifyDispatch();
            // The SDK already parsed the same Zod shape before calling us.
            const result = await handler(args as z.infer<z.ZodObject<S>>, id, entry.sdkPromptId);
            if (run.sideChat) {
              scope.throwIfAborted();
              await verifyDispatch();
            }
            const output = typeof result === 'string' ? result : (JSON.stringify(result) ?? 'null');
            const saved = finishTool(id, true, output);
            const summary = saved ? customOutputSummary(fullName, id, result, output) : undefined;
            if (summary) pagedOutputIds.add(id);
            return { content: [{ type: 'text' as const, text: summary ?? output }] };
          } catch (error) {
            const message = cleanError(error);
            const output =
              name.startsWith('external_') &&
              error instanceof AppError &&
              error.code === 'MCP_TOOL_FAILED' &&
              /\bHTTP 404\b/iu.test(message)
                ? `${message}\nHTTP 404 is not an empty result. Check scope and availability. For read-only statistics use an authorized paginated list with minimal fields if available; report unknown coverage. Do not repeat equivalent requests or redirect writes.`
                : message;
            const saved = finishTool(id, false, output);
            const summary = saved ? modelOutputSummary(id, output, '失败') : undefined;
            if (summary) pagedOutputIds.add(id);
            return {
              isError: true,
              content: [{ type: 'text' as const, text: summary ?? output }],
            };
          }
        });
        toolWork.set(work, entry.subagentId);
        try {
          return await work;
        } finally {
          toolWork.delete(work);
          sendInsertion();
        }
      },
      resolveToolDisclosureExtras(name, extras),
    );
  };
  return custom;
}

export function buildRunMcpTools(host: RunMcpToolHost, dispatchMcp: typeof callMcp = callMcp) {
  const mcpTools: McpTools = [];
  const mcpInputs = new Map<string, ParseMcpInput>();
  const runScope = host.runScope ?? resolveRunScope(host.run);
  const registration: ToolRegistration = {
    custom: createCustomTool(host, mcpInputs, 'atelier'),
    path: z.string().min(1).max(1000),
    reason: z.string().min(1).max(1000),
    mcpTools,
  };
  if (host.run.purpose === 'compact') {
    return { mcpTools, mcpServers: {}, bindingGuidance: [], mcpInputs, deferredMcpTools: false };
  }
  if (isWorkspaceFreeScope(runScope)) {
    if (workspaceFreeToolPolicy(host.run) === 'cross_project_readonly') {
      registerWorkspaceFreeTools(host, registration);
      registerUiTools(host, registration);
    }
    keepMcpInputs(mcpInputs, mcpTools, 'atelier');
    return {
      mcpTools,
      ...runMcpServers(mcpTools, 'atelier', host.deferredToolLoading ?? true),
      bindingGuidance: [],
      mcpInputs,
    };
  }
  registerBuiltinTools(host, registration);
  if (host.run.purpose === 'plan-proposal') {
    // Registration creates parsers even for filtered tools; only retain dispatched tools.
    keepMcpInputs(mcpInputs, mcpTools, 'atelier');
    return {
      mcpTools,
      ...runMcpServers(mcpTools, 'atelier', host.deferredToolLoading ?? true),
      bindingGuidance: [],
      mcpInputs,
    };
  }
  const publishScreenshot = host.allowed('artifact')
    ? async (data: string) => {
        host.verifyCurrent();
        return (await host.artifacts.publishScreenshot(host.run, data)).id;
      }
    : undefined;
  const mcpExecution = { ...host, publishScreenshot, dispatchMcp };
  registerBrowserTools(host, registration, publishScreenshot);
  const bindingGuidance = registerSkillBindings(mcpExecution, registration);
  registerWeatherAndCommand(host, registration);
  registerExtensionTools(mcpExecution, registration);
  registerScheduleTools(host, registration);
  registerTicketTools(host, registration);
  registerBranchOrchestrationTools(host, registration);
  registerLspTools(host, registration);
  registerTerminalTools(host, registration);
  registerQuickCommandTools(host, registration);
  registerSnippetTools(host, registration);
  registerSubagentPreview(host, registration);
  registerUiTools(host, registration);
  registerWorkbenchActionTools(host, registration);
  registerExternalPluginStorageTools(host, registration);
  registerExternalPluginWorkerTools(host, registration);
  const catalog =
    host.deferredToolLoading !== false && !shouldAlwaysLoadMcpServer(mcpTools)
      ? registerDiscovery(host, registration)
      : [];
  return {
    mcpTools,
    ...runMcpServers(mcpTools, 'atelier', host.deferredToolLoading ?? true, catalog),
    bindingGuidance,
    mcpInputs,
  };
}

/** Only controlled implementation operations, never Skill, browser, extension or scheduling tools. */
export function buildPlanEditTools(host: RunMcpToolHost) {
  const guarded: RunMcpToolHost = {
    ...host,
    run: { ...host.run, mode: 'edit', purpose: undefined },
    native: false,
    weatherEnabled: false,
    automaticApproval: () => false,
    approve: async (operation, signal) => {
      await host.verifyDispatch();
      return host.approve({ ...operation, requireManual: true }, signal);
    },
    writeProject: (effect) =>
      host.writeProject(async () => {
        await host.verifyDispatch();
        return effect();
      }),
  };
  const mcpInputs = new Map<string, ParseMcpInput>();
  const registration: ToolRegistration = {
    custom: createCustomTool(guarded, mcpInputs, planEditServerName),
    path: z.string().min(1).max(1000),
    reason: z.string().min(1).max(1000),
    mcpTools: [],
  };
  registerBuiltinTools(guarded, registration);
  registerWeatherAndCommand(guarded, registration);
  const operations = new Set(['delete_file']);
  const tools = registration.mcpTools.filter(({ name }) => operations.has(name));
  keepMcpInputs(mcpInputs, tools, planEditServerName);
  return {
    servers: runMcpServers(tools, planEditServerName, false).mcpServers,
    names: tools.map(({ name }) => name),
    mcpInputs,
  };
}
