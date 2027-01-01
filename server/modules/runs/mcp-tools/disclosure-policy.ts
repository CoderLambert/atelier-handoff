/**
 * @file 定义 Atelier MCP 工具的渐进式延迟加载、跨协议能力门控与外部工具检索提示策略。
 * @implementation 按常驻核心集与域关键词映射派生单工具 alwaysLoad/searchHint，为外部 MCP 生成 <=64 字符语义工具名、清洗后检索提示、限额目录、跨语言重试及多服务分搜指引，为子代理预览提供双语检索提示，并统一放行内置协议桥、官方 Anthropic 与验明身份的托管 Shunt。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { isVerifiedManagedShuntGateway } from '#server/modules/providers/index.js';
import type { CustomToolExtras, McpTools } from './types.js';

/** Tool count above which the Atelier MCP server switches from eager to deferred loading. */
export const MCP_DEFERRED_LOADING_THRESHOLD = 10;

/**
 * Curated core tools kept always-loaded in full runs (<= 10 tools).
 * Includes subagent-referenced tools (`read_tool_output`, `web_search`, `web_fetch`, `delete_file`)
 * and highest-frequency interactive/code-health primitives so routine turns avoid an extra ToolSearch hop.
 */
export const ALWAYS_LOAD_MCP_TOOLS: ReadonlySet<string> = new Set([
  'request_clarification',
  'update_plan',
  'read_tool_output',
  'publish_artifact',
  'delete_file',
  'web_search',
  'web_fetch',
  'render_ui',
  'lsp_diagnostics',
  'terminal_snapshot',
]);

/** Concise domain index surfaced via MCP `instructions` when deferred loading is active. */
export const ATELIER_MCP_INSTRUCTIONS = [
  'Atelier MCP exposes core tools upfront and defers specialized workbench/plugin tools behind ToolSearch.',
  'Use ToolSearch when you need tools from these domains:',
  '- schedules (定时任务): list/create/update/delete/trigger scheduled tasks and inspect task runs',
  '- snippets (代码片段): list/get/validate/upsert/patch/delete snippet packs',
  '- lsp (代码导航): lsp_definition, lsp_references, lsp_hover, lsp_document_symbols',
  '- terminal (终端交互): terminal_list, terminal_input, terminal_wait_any',
  '- browser (桌面浏览器): navigate, inspect DOM/console/network, capture screenshots',
  '- tickets (工单): list/create project tickets',
  '- branch_wave (并行分支编排): inspect and control active parallel branch waves',
  '- quick_command (快捷命令): list and run project quick commands',
  '- workbench actions (工作台面板/提交): open_git_ai_commit, open_workbench_panel, open_snippet_studio',
  '- skills/extensions/plugins (技能与插件): skill_search, read_skill_resource, run_skill_script, skill_tool_*, external MCP & plugin storage/worker tools',
  '- weather (天气): weather_lookup',
].join('\n');

const EXACT_SEARCH_HINTS: Readonly<Record<string, string>> = {
  weather_lookup: 'weather forecast temperature 查天气 气温',
  lsp_definition: 'lsp go to definition symbol jump 代码跳转 定义',
  lsp_references: 'lsp find references usages call sites 查找引用',
  lsp_hover: 'lsp hover type information documentation 悬停 类型 文档',
  lsp_document_symbols: 'lsp document symbols file outline 文档符号 文件大纲',
  terminal_list: 'terminal list pty sessions 列出终端 会话',
  terminal_input: 'terminal send input keystrokes command 终端输入 发送命令',
  terminal_wait_any: 'terminal wait output pattern completion 等待终端输出',
  list_tickets: 'tickets list issues tasks backlog 工单 列表',
  create_ticket: 'ticket create issue task 新建工单 任务',
  branch_wave_status: 'branch wave orchestration status parallel branches 并行分支 编排状态',
  branch_wave_act: 'branch wave verify follow up close reopen 并行分支 验收 操作',
  quick_command_list: 'quick command list custom scripts 快捷命令 列表',
  quick_command_run: 'quick command run execute script 运行快捷命令',
  read_skill_resource: 'skill resource file reference template 读取技能资源',
  run_skill_script: 'skill script execute run 运行技能脚本',
  skill_search: 'skill search discover workflow 查找技能',
  open_git_ai_commit: 'git commit modal panel ai commit message 打开提交 面板',
  open_workbench_panel: 'workbench panel view sidebar open switch 打开工作台面板',
  open_snippet_studio: 'snippet studio editor open 代码片段 工作室',
  preview_subagent:
    'create draft preview subagent Claude Code agent 创建 子智能体 子代理 草稿 预览',
  spawn_agent: 'spawn team child subagent delegate parallel 分工 委派 并行 子任务',
  list_agents: 'list team agents status threads 查看 团队 子任务 状态',
  wait_agent: 'wait team task result collect receipt 等待 团队 结果 回执',
  send_message: 'send team task message steer follow up 纠偏 追问 子任务',
  interrupt_agent: 'interrupt stop team agent cancel 停止 子任务',
  resume_agent: 'resume retry team agent 恢复 子任务',
  close_agent: 'close team agent thread 关闭 子任务',
  manage_agent:
    'list create update grant revoke persistent agent role 创建 更新 授权 撤销 持久角色',
};

const PREFIX_SEARCH_HINTS: readonly (readonly [prefix: string, hint: string])[] = [
  ['snippet_', 'snippet pack template code snippets 代码片段 模板'],
  [
    'browser_',
    'desktop browser navigate click dom console network screenshot 浏览器 网页调试 截图',
  ],
  ['open_', 'workbench ui action open panel modal 工作台 面板'],
  ['skill_tool_', 'skill bound mcp tool extension 技能绑定 外部工具'],
  ['external_', 'external extension mcp tool 外部扩展 插件工具'],
  ['plugin_', 'plugin storage worker capability 插件 存储 能力'],
];

const SUBSTRING_SEARCH_HINTS: readonly (readonly [needle: string, hint: string])[] = [
  ['scheduled_task', 'schedule cron recurring automation task run 定时任务 调度'],
];

export function resolveToolSearchHint(name: string): string {
  const exact = EXACT_SEARCH_HINTS[name];
  if (exact) return exact;
  for (const [prefix, hint] of PREFIX_SEARCH_HINTS) {
    if (name.startsWith(prefix)) return hint;
  }
  for (const [needle, hint] of SUBSTRING_SEARCH_HINTS) {
    if (name.includes(needle)) return hint;
  }
  return 'atelier workbench capability tool 工作台 扩展能力';
}

/**
 * Resolves per-tool disclosure metadata. Note: `@anthropic-ai/claude-agent-sdk` `tool()` only
 * stamps `_meta['anthropic/alwaysLoad'] = true` when `alwaysLoad` is truthy; on eager small
 * servers (`server.alwaysLoad: true`), server-level eager loading takes precedence.
 */
export function resolveToolDisclosureExtras(
  name: string,
  extras?: CustomToolExtras,
): CustomToolExtras {
  const alwaysLoad = extras?.alwaysLoad ?? (ALWAYS_LOAD_MCP_TOOLS.has(name) ? true : undefined);
  if (alwaysLoad) {
    return { ...extras, alwaysLoad: true };
  }
  const searchHint = extras?.searchHint ?? resolveToolSearchHint(name);
  return {
    ...extras,
    searchHint,
  };
}

export function shouldAlwaysLoadMcpServer(tools: McpTools): boolean {
  return tools.length <= MCP_DEFERRED_LOADING_THRESHOLD;
}

const MCP_ATELIER_WIRE_PREFIX_LENGTH = 'mcp__atelier__'.length;
const MAX_WIRE_TOOL_NAME_LENGTH = 64;
const MAX_LOCAL_TOOL_NAME_LENGTH = MAX_WIRE_TOOL_NAME_LENGTH - MCP_ATELIER_WIRE_PREFIX_LENGTH;
const SAFE_EXTENSION_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const UNSAFE_HINT_CHARS_PATTERN =
  /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069<>]/gu;
const MAX_EXTERNAL_DESCRIPTION_HINT_CHARS = 120;
const MAX_SEARCH_HINT_CHARS = 220;
const SUMMARY_BYTES = 4096;

function sanitizeToolNameSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '');
}

export function buildExternalMcpToolName(
  serverIndex: number,
  toolIndex: number,
  serverName: string,
  toolName: string,
): string {
  const prefix = `external_${serverIndex}_${toolIndex}`;
  const suffix = [sanitizeToolNameSlug(serverName), sanitizeToolNameSlug(toolName)]
    .filter(Boolean)
    .join('_');
  if (!suffix) return prefix;
  return `${prefix}_${suffix}`.slice(0, MAX_LOCAL_TOOL_NAME_LENGTH).replace(/_+$/u, '');
}

function cleanHintSegment(raw: string, maxChars: number): string {
  return raw
    .replace(UNSAFE_HINT_CHARS_PATTERN, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, maxChars)
    .trim();
}

export function sanitizeMcpSearchHint(
  serverName: string,
  toolName: string,
  description?: string,
): string {
  const firstLine = (description ?? '').split(/\r?\n/u, 1)[0] ?? '';
  const serverPart = cleanHintSegment(serverName, 64);
  const toolPart = cleanHintSegment(toolName, 80);
  const descPart = cleanHintSegment(firstLine, MAX_EXTERNAL_DESCRIPTION_HINT_CHARS);
  return [serverPart, toolPart, descPart, 'external mcp']
    .filter(Boolean)
    .join(' ')
    .slice(0, MAX_SEARCH_HINT_CHARS)
    .trim();
}

export function buildAtelierMcpInstructions(
  mcp: readonly { namespace: string; count: number }[] = [],
): string {
  if (!mcp.length) return ATELIER_MCP_INSTRUCTIONS;
  const mounted: string[] = [];
  let remaining = SUMMARY_BYTES;
  for (const { namespace, count } of mcp) {
    if (!SAFE_EXTENSION_NAME_PATTERN.test(namespace)) continue;
    const line = `${namespace} (${count} ${count === 1 ? 'tool' : 'tools'})`;
    remaining -= Buffer.byteLength(line) + 2;
    if (remaining < 0) break;
    mounted.push(line);
  }
  const more = mcp.length - mounted.length;
  const splitHint =
    mcp.length > 1
      ? ' When multiple known services need discovery, issue independent parallel mcp_discover calls, one per namespace with its own query. Aim for 5 results total across limits; retry only missing scopes.'
      : '';
  return `${ATELIER_MCP_INSTRUCTIONS}\n- mounted external MCP services: ${mounted.join(', ')}${more ? ` (+${more} unlisted)` : ''}. Prefer mcp_discover for external tools. Restrict namespace when a service is named.${splitHint} List all services with listNamespaces:true and next.offset. If results are empty or only related tools match, retry in the catalog language with a synonym or joined compound, or browse without query in the same namespace. Verify the description before ToolSearch select: with the returned toolName. Never guess tool names.`;
}

export interface DeferredMcpTarget {
  readonly protocol: string;
  readonly baseUrl: string;
  readonly managedGateway?: boolean;
  readonly token?: string;
  readonly deferredToolLoading?: boolean;
}

/**
 * Determines whether the active model target supports deferred MCP tool loading
 * (`defer_loading` + `ToolSearch`). Enabled by default for official Anthropic API endpoints,
 * all built-in `anthropic-bridge` protocols (Gemini, OpenAI Chat/Responses, DeepSeek), and
 * verified local `managed-shunt` gateways (via Atelier's loopback payload normalizer), while
 * remaining fail-closed for unverified third-party `anthropic-messages` proxies unless opted in
 * via `ATELIER_ENABLE_MCP_DEFERRED_LOADING=1`.
 */
export function supportsDeferredMcpToolLoading(
  target: DeferredMcpTarget,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (
    env.ENABLE_TOOL_SEARCH === 'false' ||
    env.ENABLE_TOOL_SEARCH === '0' ||
    env.ATELIER_ENABLE_MCP_DEFERRED_LOADING === '0'
  ) {
    return false;
  }
  if (target.deferredToolLoading === false) {
    return false;
  }
  if (target.deferredToolLoading === true || env.ATELIER_ENABLE_MCP_DEFERRED_LOADING === '1') {
    return true;
  }
  if (target.protocol !== 'anthropic-messages') {
    return true;
  }
  if (
    isVerifiedManagedShuntGateway(target.baseUrl, target.managedGateway, target.token ?? '', env)
  ) {
    return true;
  }
  try {
    return new URL(target.baseUrl).hostname === 'api.anthropic.com';
  } catch {
    return false;
  }
}
