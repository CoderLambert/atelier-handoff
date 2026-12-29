/**
 * @file 解析单轮对话中选中的项目扩展、斜杠命令与自动启用的 MCP 工具集。
 * @implementation 校验扩展版本与启用状态、渲染 $ARGUMENTS 模板、过滤只读/修改模式下的 MCP 工具权限并输出 ExtensionBundle。
 * @updated 2026-12-29T03:15:00-08:00
 */
import { AppError } from '#shared/errors.js';
import type { Mode } from '#shared/agents.js';
import type {
  Extension,
  ExtensionSelection,
  UsedExtension,
} from '#shared/extensions/extensions.js';
import {
  extensionSlash,
  inspectMarkdown,
  isGlobalSkill,
  type McpExtension,
} from './extension-inspect.js';

export interface ExtensionBundle {
  prompt: string;
  used: UsedExtension[];
  mcp: McpExtension[];
}

export function resolveProjectExtensionBundle({
  projectId,
  mode,
  text,
  selections,
  scope,
  context,
  listCatalog,
  selectionCatalog,
  isLegacyBrowserUnavailable,
}: {
  projectId: string;
  mode: Mode;
  text: string;
  selections: ExtensionSelection[];
  scope?: ReadonlySet<string>;
  context?: { globalSkills?: Extension[]; hostSlashIds?: string[]; slashSelectionId?: string };
  listCatalog: (projectId: string) => Extension[];
  selectionCatalog: (projectId: string) => Extension[];
  isLegacyBrowserUnavailable: (item: Extension) => boolean;
}): ExtensionBundle {
  const supplied = new Map(selections.map((selection) => [selection.id, selection]));
  const catalog = [
    ...(scope || !selections.length ? listCatalog(projectId) : selectionCatalog(projectId)),
    ...(!scope
      ? (context?.globalSkills ?? []).filter((item) => isGlobalSkill(item) && supplied.has(item.id))
      : []),
  ].filter((item) => !scope || scope.has(item.id));
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const exact = ({ id, version }: ExtensionSelection) => {
    const item = byId.get(id);
    if (!item || !item.enabled || item.version !== version)
      throw new AppError(
        'EXTENSION_CHANGED',
        '所选扩展已禁用、移动或更新，请移除旧选择后重新选取。',
        409,
      );
    return item;
  };
  const slash = extensionSlash(text);
  const args = slash?.args ?? text;
  const slashSelectionId = context?.slashSelectionId;
  const hostSlashIds = context?.hostSlashIds ?? [];
  const hostSlash = slashSelectionId
    ? hostSlashIds.includes(slashSelectionId)
    : hostSlashIds.length > 0;
  if (slashSelectionId) {
    const selection = supplied.get(slashSelectionId);
    const target = selection && exact(selection);
    if (!slash || (!hostSlash && (!target || target.kind === 'mcp' || target.name !== slash.name)))
      throw new AppError('EXTENSION_SLASH_MISMATCH', '斜杠命令与所选扩展不匹配，请重新选择。');
  } else if (slash) {
    for (const selection of supplied.values()) exact(selection);
    const pinned = catalog.filter(
      (entry) => entry.kind !== 'mcp' && entry.name === slash.name && supplied.has(entry.id),
    );
    const matchCount = pinned.length + hostSlashIds.length;
    if (matchCount > 1)
      throw new AppError('EXTENSION_UNAVAILABLE', `/${slash.name} 存在多个已选项。`, 409);
    if (matchCount === 0) {
      const item = catalog.find(
        (entry) => entry.kind !== 'mcp' && entry.name === slash.name && !isGlobalSkill(entry),
      );
      if (!item)
        throw new AppError(
          'EXTENSION_UNKNOWN',
          `找不到 /${slash.name}，可在扩展页导入或从输入框选择。`,
        );
      supplied.set(item.id, { id: item.id, version: item.version });
    }
  }
  if (!scope) {
    for (const item of catalog) {
      if (
        item.kind !== 'mcp' ||
        isLegacyBrowserUnavailable(item) ||
        !item.enabled ||
        item.shareAcrossProjects ||
        !item.autoUseInChat ||
        item.status !== 'connected' ||
        supplied.has(item.id)
      )
        continue;
      const tools = item.allowedTools
        .filter(
          (tool) =>
            (mode === 'edit' || tool.access === 'read') &&
            item.tools.some(({ name }) => name === tool.name),
        )
        .map(({ name }) => name);
      if (tools.length) supplied.set(item.id, { id: item.id, version: item.version, tools });
    }
  }
  const instructions: string[] = [];
  const used: UsedExtension[] = [];
  const mcp: McpExtension[] = [];
  for (const selection of supplied.values()) {
    const item = exact(selection);
    const reference = { id: item.id, kind: item.kind, name: item.name, version: item.version };
    if (item.kind !== 'mcp') {
      if (item.kind === 'skill' && selection.tools !== undefined)
        throw new AppError('EXTENSION_UNAVAILABLE', 'Skill 选择不包含 MCP 工具。', 409);
      if (!item.supported || !item.userInvocable)
        throw new AppError('EXTENSION_UNAVAILABLE', `/${item.name} 当前无法手动调用。`, 409);
      const template = inspectMarkdown(item.body, item.package).text;
      const rendered = template.replaceAll('$ARGUMENTS', () =>
        slash && (slashSelectionId ? item.id !== slashSelectionId : item.name !== slash.name)
          ? text
          : args,
      );
      instructions.push(`扩展 ${item.name}（${item.kind}）说明：\n${rendered}`);
      used.push(reference);
      continue;
    }
    if (isLegacyBrowserUnavailable(item))
      throw new AppError(
        'LEGACY_BROWSER_UNAVAILABLE',
        '请移除本轮的 Playwright 选择，然后在右侧浏览器面板启用 Agent 控制。',
        409,
      );
    const shared = item.projectId !== projectId;
    const allowed = item.allowedTools.filter(
      (tool) =>
        (selection.tools === undefined || selection.tools.includes(tool.name)) &&
        (mode === 'edit' || (!shared && tool.access === 'read')) &&
        (!shared || item.tools.some(({ name }) => name === tool.name)),
    );
    if (
      !allowed.length ||
      selection.tools?.some((name) => !allowed.some((tool) => tool.name === name))
    ) {
      throw new AppError('MCP_TOOL_NOT_ALLOWED', '所选 MCP 工具未授权或需要切换到受控修改。', 403);
    }
    mcp.push({ ...item, allowedTools: allowed });
    used.push({ ...reference, tools: allowed.map((tool) => tool.name) });
  }
  return {
    prompt: instructions.length
      ? `${instructions.join('\n\n')}\n\n本轮用户要求：\n${args}`
      : hostSlash
        ? args
        : text,
    used,
    mcp,
  };
}
