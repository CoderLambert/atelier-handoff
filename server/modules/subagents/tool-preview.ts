/**
 * @file 计算受控模式的保守工具预览，不能作为运行授权使用。
 * @implementation 草稿和目录共用工具别名规范，应用父级、Profile、模式和拒绝集合；不推测外部 MCP 授权。
 * @updated 2026-12-31T22:03:00+08:00
 */
import type { AgentConfig, Mode } from '#shared/agents.js';

const basic = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash'];
const readOnly = new Set([
  'Read',
  'Glob',
  'Grep',
  'mcp__atelier__web_fetch',
  'mcp__atelier__web_search',
  'mcp__atelier__snippet_list_packs',
  'mcp__atelier__snippet_get_pack',
  'mcp__atelier__snippet_validate',
]);
const known = new Set([
  ...basic,
  ...readOnly,
  'mcp__atelier__delete_file',
  'mcp__atelier__snippet_upsert',
  'mcp__atelier__snippet_patch_items',
  'mcp__atelier__snippet_delete',
]);
const aliases = new Map([
  ['WebFetch', 'web_fetch'],
  ['WebSearch', 'web_search'],
  ['DeleteFile', 'delete_file'],
]);
export function canonical(name: string) {
  const canonicalName = `mcp__atelier__${aliases.get(name) ?? name}`;
  return known.has(canonicalName) ? canonicalName : name;
}

interface Preview {
  mode: Mode;
  tools?: readonly string[];
  disallowedTools?: readonly string[];
  requiredTools?: readonly string[];
  parentTools?: readonly string[];
  profile?: AgentConfig;
}

export function previewTools(input: Preview) {
  const { profile } = input;
  const allowed = new Set(input.parentTools?.map(canonical) ?? known);
  const denied = new Set<string>();
  for (const rule of input.disallowedTools ?? []) {
    const name = canonical(rule.split('(', 1)[0]?.trim() ?? '');
    if (name.includes('*')) {
      // Prefer an over-restrictive preview to silently discarding an unknown deny pattern.
      const prefix = name.startsWith('mcp__') ? name.slice(0, name.indexOf('*')) : '';
      for (const tool of known) if (tool.startsWith(prefix)) denied.add(tool);
    } else denied.add(name);
  }
  const readonly = input.mode === 'readonly' || profile?.mode === 'readonly';
  const grants = new Set<string>();
  if (profile?.capabilities.includes('read')) {
    grants.add('Read');
    grants.add('Glob');
  }
  if (profile?.capabilities.includes('search')) grants.add('Grep');
  if (profile?.capabilities.includes('write')) {
    grants.add('Edit');
    grants.add('Write');
  }
  if (profile?.capabilities.includes('command')) grants.add('Bash');
  const tools = [...new Set((input.tools ?? basic).map(canonical))].filter(
    (name) =>
      known.has(name) &&
      allowed.has(name) &&
      !denied.has(name) &&
      (!readonly || readOnly.has(name)) &&
      (!profile || grants.has(name)),
  );
  const missingTools = [...new Set(input.requiredTools?.map(canonical))].filter(
    (name) => !tools.includes(name),
  );
  return { tools, missingTools };
}
