/**
 * @file 按既有运行策略装配工具注册族。
 * @implementation 按运行范围裁剪协作及团队工具，将外部 MCP 成功注册记录直接传入延期发现目录。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { workspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { isWorkspaceFreeScope, resolveRunScope } from '#shared/run/scope.js';
import { callMcp } from '#server/infra/skills/extension-mcp.js';
import { shouldAlwaysLoadMcpServer } from '#server/modules/runs/mcp-tools/disclosure-policy.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';
import { registerBranchOrchestrationTools } from '#server/modules/runs/mcp-tools/branch-orchestration-tools.js';
import { registerCollaborationTools } from '#server/modules/runs/mcp-tools/collaboration/index.js';
import { registerGeminiTaskTools } from '#server/modules/runs/mcp-tools/gemini-task-tools.js';
import { registerBrowserTools } from '#server/modules/runs/mcp-tools/browser-tools.js';
import {
  registerBuiltinTools,
  registerWeatherAndCommand,
} from '#server/modules/runs/mcp-tools/builtin-tools.js';
import {
  registerExtensionTools,
  registerSkillBindings,
} from '#server/modules/runs/mcp-tools/extension-tools.js';
import { registerDiscovery } from '#server/modules/runs/mcp-tools/discovery/catalog.js';
import { registerLspTools } from '#server/modules/runs/mcp-tools/lsp-tools.js';
import { registerQuickCommandTools } from '#server/modules/runs/mcp-tools/quick-command-tools.js';
import { registerSubagentPreview } from '#server/modules/runs/mcp-tools/subagent-preview.js';
import { registerTeamTools } from '#server/modules/runs/mcp-tools/team-tools.js';
import { registerSnippetTools } from '#server/modules/runs/mcp-tools/snippet-tools.js';
import { registerTerminalTools } from '#server/modules/runs/mcp-tools/terminal-tools.js';
import { registerScheduleTools } from '#server/modules/runs/mcp-tools/schedule-tools.js';
import { registerTicketTools } from '#server/modules/runs/mcp-tools/ticket-tools.js';
import { registerUiTools } from '#server/modules/runs/mcp-tools/ui-tools.js';
import { registerWorkbenchActionTools } from '#server/modules/runs/mcp-tools/workbench-action-tools.js';
import { registerWorkspaceFreeTools } from '#server/modules/runs/mcp-tools/workspace-free-tools.js';
import { createCollector } from './declarations.js';
import { collectPluginTools } from './plugins.js';
import type { CatalogDiagnostic } from './types.js';

export function collectRunDeclarations(
  host: RunMcpToolHost,
  dispatchMcp: typeof callMcp = callMcp,
) {
  const { registration, mcpTools, selected, append } = createCollector();
  const scope = host.runScope ?? resolveRunScope(host.run);
  const diagnostics: CatalogDiagnostic[] = [];
  let bindingGuidance: string[] = [];
  let discovery: ReturnType<typeof registerDiscovery> = [];
  const finish = () => ({
    declarations: selected(),
    bindingGuidance,
    discovery,
    diagnostics,
    scope,
  });
  if (host.run.purpose === 'compact' || host.run.sideChat?.mode === 'discussion') return finish();
  if (isWorkspaceFreeScope(scope)) {
    if (workspaceFreeToolPolicy(host.run) === 'cross_project_readonly') {
      registerWorkspaceFreeTools(host, registration('atelier.schedules'));
      registerUiTools(host, registration('atelier.ui'));
    }
    return finish();
  }
  registerBuiltinTools(host, registration('atelier'));
  if (host.run.purpose === 'plan-proposal') return finish();
  const publishScreenshot = host.allowed('artifact')
    ? async (data: string) => {
        host.verifyCurrent();
        return (await host.artifacts.publishScreenshot(host.run, data)).id;
      }
    : undefined;
  const mcpExecution = { ...host, publishScreenshot, dispatchMcp };
  registerBrowserTools(host, registration('atelier.browser'), publishScreenshot);
  registerGeminiTaskTools(mcpExecution, registration('atelier.browser'));
  bindingGuidance = registerSkillBindings(mcpExecution, registration('atelier.skills'));
  registerWeatherAndCommand(host, registration('atelier'));
  const external = registerExtensionTools(mcpExecution, registration('atelier.skills'));
  registerScheduleTools(host, registration('atelier.schedules'));
  registerTicketTools(host, registration('atelier.tickets'));
  registerBranchOrchestrationTools(host, registration('atelier.branch-orchestration'));
  registerCollaborationTools(host, registration('atelier.collaboration'));
  registerTeamTools(host, registration('atelier'));
  registerLspTools(host, registration('atelier.lsp'));
  registerTerminalTools(host, registration('atelier.terminal'));
  registerQuickCommandTools(host, registration('atelier.terminal'));
  registerSubagentPreview(host, registration('atelier'));
  registerSnippetTools(host, registration('atelier.snippets'));
  registerUiTools(host, registration('atelier.ui'));
  registerWorkbenchActionTools(host, registration('atelier.workbench'));
  for (const plugin of collectPluginTools(
    host,
    mcpTools.map((tool) => tool.name),
    diagnostics,
  ))
    append(plugin);
  if (host.deferredToolLoading !== false && !shouldAlwaysLoadMcpServer(mcpTools))
    discovery = registerDiscovery(host, registration('atelier.discovery'), external);
  return finish();
}

export function collectPlanEditDeclarations(host: RunMcpToolHost) {
  const { registration, selected } = createCollector();
  registerBuiltinTools(host, registration('atelier'));
  return selected().filter(({ name }) => name === 'delete_file');
}
