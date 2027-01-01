/**
 * @file 为本次运行解析插件工具来源与冲突。
 * @implementation 保留内置名称及未启用的协作工具，防止插件在授权收窄时冒用原始公开名。
 * @updated 2027-01-01T03:22:44+08:00
 */
import {
  analyzePluginToolConflicts,
  type ExternalWorkerToolRegistrar,
  registerExternalPluginStorageTools,
  registerExternalPluginWorkerTools,
} from '#server/modules/plugins/index.js';
import { collaborationNames } from '#server/modules/runs/mcp-tools/collaboration/policy.js';
import { desktopBrowserArgs } from '#shared/desktop/browser.js';
import { toolIdentity } from '#shared/tools/interop/types.js';
import { ALWAYS_LOAD_MCP_TOOLS } from '#server/modules/runs/mcp-tools/disclosure-policy.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';
import { resolveToolNames } from '../contract/names.js';
import { createCollector, readOnlyBuiltins } from './declarations.js';
import type { CatalogDiagnostic, Declaration } from './types.js';

// Reserve dormant names too. A plugin must not inherit a host name when the run
// disables a capability, e.g. terminal_input on a read-only or retry run.
const hostNames = new Set([
  ...ALWAYS_LOAD_MCP_TOOLS,
  ...readOnlyBuiltins,
  ...collaborationNames,
  ...Object.keys(desktopBrowserArgs),
  'weather_lookup',
  'skill_search',
  'run_skill_script',
  'create_scheduled_task',
  'update_scheduled_task',
  'delete_scheduled_task',
  'trigger_scheduled_task',
  'create_ticket',
  'branch_wave_status',
  'branch_wave_act',
  'terminal_list',
  'terminal_wait_any',
  'terminal_input',
  'quick_command_list',
  'quick_command_run',
  'snippet_list_packs',
  'snippet_get_pack',
  'snippet_validate',
  'snippet_upsert',
  'snippet_patch_items',
  'snippet_delete',
]);

function groupByName(declarations: readonly Declaration[]) {
  const groups = new Map<string, Declaration[]>();
  for (const declaration of declarations) {
    const group = groups.get(declaration.name) ?? [];
    group.push(declaration);
    groups.set(declaration.name, group);
  }
  return groups;
}

export function collectPluginTools(
  host: RunMcpToolHost,
  registered: readonly string[],
  diagnostics: CatalogDiagnostic[],
) {
  const installed = host.pluginLifecycle?.listInstalled();
  if (!installed?.length) return [];
  const batch = createCollector();
  const registration: ExternalWorkerToolRegistrar = batch.registration('atelier.plugins');
  registerExternalPluginStorageTools(host, registration, installed);
  registerExternalPluginWorkerTools(host, registration, installed);
  const candidates = batch.selected();
  const reservedNames = new Set([...registered, ...hostNames]);
  // A package-local collision is invalid even if one declaration is edit-only.
  // Never look up names belonging to other disabled or unauthorized packages.
  const visible = new Map<string, Set<string>>();
  for (const { source } of candidates) {
    const names = visible.get(source.ownerId) ?? new Set<string>();
    names.add(source.localName);
    visible.set(source.ownerId, names);
  }
  const conflicts = analyzePluginToolConflicts(
    installed.map((item) => item.manifest),
    {
      reservedNames,
      isVisible: (ownerId, _sourceKind, localName) => visible.get(ownerId)?.has(localName) ?? false,
    },
  );
  diagnostics.push(...conflicts);
  const excluded = new Set<string>();
  for (const conflict of conflicts) {
    if (conflict.kind === 'ambiguous') continue;
    for (const source of conflict.sources)
      excluded.add(toolIdentity({ ...source, localName: conflict.localName }));
  }

  const eligible = candidates.filter(({ source }) => !excluded.has(toolIdentity(source)));
  const names = new Map<string, string>();
  // Resolve each group independently. A malicious short name must not invalidate unrelated tools.
  for (const group of groupByName(eligible).values()) {
    for (const [id, name] of resolveToolNames(group.map((tool) => tool.source)))
      names.set(id, name);
  }
  const named = eligible.map((tool) => {
    const name = names.get(toolIdentity(tool.source));
    if (!name) throw new Error('Missing plugin tool name');
    return { ...tool, name };
  });
  const published = groupByName(named);
  const rawNames = new Set(candidates.map((tool) => tool.name));
  return named.filter(({ name, source }) => {
    if (
      !reservedNames.has(name) &&
      published.get(name)?.length === 1 &&
      (name === source.localName || !rawNames.has(name))
    )
      return true;
    diagnostics.push({ kind: 'public-name-conflict', source });
    return false;
  });
}
