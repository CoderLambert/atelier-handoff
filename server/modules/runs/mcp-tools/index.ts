/**
 * @file 装配运行的 Atelier MCP 工具并统一处理 SDK 工具回执。
 * @implementation 从注册 schema 派生票据入参解析器，核验 SDK 已解析参数并在取消作用域内执行。独立助手不注册 MCP 工具。
 * @updated 2026-11-29T03:00:49+08:00
 */
import { createSdkMcpServer, tool, type Options } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { channelAssistantProjectId } from '../../../../shared/channels.js';
import { callMcp } from '../../../extension-mcp.js';
import { customOutputSummary, modelOutputSummary } from '../../../tool-output-context.js';
import { registerBrowserTools } from './browser-tools.js';
import { registerBuiltinTools, registerWeatherAndCommand } from './builtin-tools.js';
import { registerExtensionTools, registerSkillBindings } from './extension-tools.js';
import { registerScheduleTools } from './schedule-tools.js';
import type {
  CustomToolRegistrar,
  McpTools,
  ParseMcpInput,
  RunMcpToolHost,
  ToolRegistration,
} from './types.js';

export type { RunMcpToolHost, ToolRegistration };

function runMcpServers(tools: McpTools): NonNullable<Options['mcpServers']> {
  return tools.length
    ? { atelier: createSdkMcpServer({ name: 'atelier', tools, alwaysLoad: true, timeout: 180000 }) }
    : {};
}

function createCustomTool(
  host: RunMcpToolHost,
  mcpInputs: Map<string, ParseMcpInput>,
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
  ) => {
    const fullName = 'mcp__atelier__' + name;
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
            const output = typeof result === 'string' ? result : JSON.stringify(result);
            const saved = finishTool(id, true, output);
            const summary = saved ? customOutputSummary(fullName, id, result, output) : undefined;
            if (summary) pagedOutputIds.add(id);
            return { content: [{ type: 'text' as const, text: summary ?? output }] };
          } catch (error) {
            const output = cleanError(error);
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
    );
  };
  return custom;
}

export function buildRunMcpTools(host: RunMcpToolHost, dispatchMcp: typeof callMcp = callMcp) {
  const mcpTools: McpTools = [];
  const mcpInputs = new Map<string, ParseMcpInput>();
  if (host.run.projectId === channelAssistantProjectId)
    return { mcpTools, mcpServers: runMcpServers(mcpTools), bindingGuidance: [], mcpInputs };
  const registration: ToolRegistration = {
    custom: createCustomTool(host, mcpInputs),
    path: z.string().min(1).max(1000),
    reason: z.string().min(1).max(1000),
    mcpTools,
  };
  registerBuiltinTools(host, registration);
  if (host.run.purpose === 'plan-proposal') {
    // Registration creates parsers even for filtered tools; only retain dispatched tools.
    const names = new Set(mcpTools.map(({ name }) => `mcp__atelier__${name}`));
    for (const name of mcpInputs.keys()) if (!names.has(name)) mcpInputs.delete(name);
    return { mcpTools, mcpServers: runMcpServers(mcpTools), bindingGuidance: [], mcpInputs };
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
  return { mcpTools, mcpServers: runMcpServers(mcpTools), bindingGuidance, mcpInputs };
}
