/**
 * @file 定义内置终端快捷命令（Quick Commands）的数据契约、默认命令集与纯函数过滤/合并逻辑。
 * @implementation 支持全局默认常用命令与用户自定义命令合并，严格拒绝多行与 NUL 字符，提供搜索过滤与三种执行模式定义。
 * @updated 2026-12-24T15:52:00+08:00
 */
import { z } from 'zod';

export const quickCommandModeSchema = z.enum(['run', 'new-tab', 'insert']);
export type QuickCommandMode = z.infer<typeof quickCommandModeSchema>;

export const terminalQuickCommandSchema = z.strictObject({
  id: z.string().min(1).max(128),
  label: z.string().min(1).max(64),
  command: z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value.trim().length > 0 && !/[\r\n\0]/.test(value)),
  scope: z.enum(['global', 'custom']),
  defaultMode: quickCommandModeSchema.optional(),
});
export type TerminalQuickCommand = z.infer<typeof terminalQuickCommandSchema>;

export const DEFAULT_QUICK_COMMANDS: readonly TerminalQuickCommand[] = Object.freeze([
  { id: 'builtin:nvim', label: 'Neovim', command: 'nvim', scope: 'global', defaultMode: 'new-tab' },
  {
    id: 'builtin:lazygit',
    label: 'Lazygit',
    command: 'lazygit',
    scope: 'global',
    defaultMode: 'new-tab',
  },
  { id: 'builtin:btop', label: 'btop', command: 'btop', scope: 'global', defaultMode: 'new-tab' },
  {
    id: 'builtin:git-status',
    label: 'git status',
    command: 'git status',
    scope: 'global',
    defaultMode: 'run',
  },
  {
    id: 'builtin:git-log',
    label: 'git log (20)',
    command: 'git log --oneline -n 20',
    scope: 'global',
    defaultMode: 'run',
  },
]);

export function sanitizeQuickCommand(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Quick command must be non-empty.');
  }
  if (/[\r\n\0]/.test(trimmed)) {
    throw new Error('Quick command must be a single line without NUL bytes.');
  }
  if (trimmed.length > 512) {
    throw new Error('Quick command must not exceed 512 characters.');
  }
  return trimmed;
}

export function mergeQuickCommands(
  defaults: readonly TerminalQuickCommand[],
  custom: readonly TerminalQuickCommand[],
): TerminalQuickCommand[] {
  const seen = new Set<string>();
  const result: TerminalQuickCommand[] = [];
  for (const item of custom) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  for (const item of defaults) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export function filterQuickCommands(
  commands: readonly TerminalQuickCommand[],
  query: string,
): TerminalQuickCommand[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...commands];
  return commands.filter(
    (item) =>
      item.label.toLowerCase().includes(needle) || item.command.toLowerCase().includes(needle),
  );
}
