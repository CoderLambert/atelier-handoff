/**
 * @file 装配运行的 Atelier MCP 工具并统一处理 SDK 工具回执。
 * @implementation 由注册 schema 绑定 MCP 票据和取消作用域，只有已验证主线程等待可被插话释放。
 * @updated 2027-01-02T16:10:00+08:00
 */
import { createSdkMcpServer, tool, type Options } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { callMcp } from '#server/infra/skills/extension-mcp.js';
import { customOutputSummary, modelOutputSummary } from '#server/infra/tools/output-context.js';
import {
  collectRunDeclarations,
  collectPlanEditDeclarations,
} from '../capabilities/catalog/assemble.js';
import type { Declaration } from '../capabilities/catalog/types.js';
import { CONTROLLED_MCP_TOOL_TIMEOUT_MS } from '../execution-policy.js';
import { isTeamTool } from './team-types.js';
import {
  buildAtelierMcpInstructions,
  resolveToolDisclosureExtras,
  shouldAlwaysLoadMcpServer,
} from './disclosure-policy.js';
import type {
  ParseMcpInput,
  RunMcpToolHost,
  RunnerMcpServices,
  ToolRegistration,
} from './types.js';

export type { RunMcpToolHost, RunnerMcpServices, ToolRegistration };
export { teamGuidance } from './team-tools.js';

type McpTools = NonNullable<Parameters<typeof createSdkMcpServer>[0]['tools']>;
export const planEditServerName = 'atelier_edit';

function runMcpServers(
  tools: McpTools,
  name = 'atelier',
  allowDeferred = true,
  mcp: ReturnType<typeof collectRunDeclarations>['discovery'] = [],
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
                (tools.some((t) => t.name === 'spawn_agent')
                  ? '\n- team: delegate named child tasks, collect receipts, steer the original child, and manage persistent roles'
                  : '') +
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

function projectClaudeTools(
  host: RunMcpToolHost,
  mcpInputs: Map<string, ParseMcpInput>,
  server: string,
  declarations: Declaration[],
): McpTools {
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
  return declarations.map(({ name, description, schema, handler, extras }) => {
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
        if (!entry || (isTeamTool(fullName) && entry.subagentId !== undefined))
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
            const result = await handler(args, id, entry.sdkPromptId);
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
        const endTeamWait =
          fullName === 'mcp__atelier__wait_agent' && entry.subagentId === undefined
            ? host.teamWaits?.trackTeamWait(id, work)
            : undefined;
        if (endTeamWait) sendInsertion();
        try {
          return await work;
        } finally {
          endTeamWait?.();
          toolWork.delete(work);
          sendInsertion();
        }
      },
      resolveToolDisclosureExtras(name, extras),
    );
  });
}

export function buildRunMcpTools(host: RunMcpToolHost, dispatchMcp?: typeof callMcp) {
  const { declarations, bindingGuidance, discovery, diagnostics } = collectRunDeclarations(
    host,
    dispatchMcp,
  );
  const mcpInputs = new Map<string, ParseMcpInput>();
  const mcpTools = projectClaudeTools(host, mcpInputs, 'atelier', declarations);
  if (diagnostics.length) host.event('mcp.registration_conflict', { conflicts: diagnostics });
  return {
    mcpTools,
    ...runMcpServers(mcpTools, 'atelier', host.deferredToolLoading ?? true, discovery),
    bindingGuidance,
    mcpInputs,
    diagnostics,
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
  const tools = projectClaudeTools(
    guarded,
    mcpInputs,
    planEditServerName,
    collectPlanEditDeclarations(guarded),
  );
  return {
    servers: runMcpServers(tools, planEditServerName, false).mcpServers,
    names: tools.map(({ name }) => name),
    mcpInputs,
  };
}
