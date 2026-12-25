/**
 * @file 定义内置终端快捷命令与脚本库（Quick Commands & Scripts）的数据契约、三层合并、参数安全转义与脚本执行命令构造。
 * @implementation 支持 project/global/builtin 三层覆盖与隐藏、单行命令与落盘脚本文件校验、按目标 Shell 安全转义参数及 CMD_PARAM_* 环境变量传参。
 * @updated 2026-12-25T09:10:00-08:00
 */
import { z } from 'zod';

export const QUICK_COMMAND_MAX_LENGTH = 512;
export const QUICK_COMMAND_MAX_SCRIPT_BYTES = 64 * 1024;
export const QUICK_COMMAND_MAX_ITEMS = 128;
export const QUICK_COMMAND_PARAM_ENV_PREFIX = 'CMD_PARAM_';

export const quickCommandModeSchema = z.enum(['run', 'new-tab', 'insert']);
export type QuickCommandMode = z.infer<typeof quickCommandModeSchema>;

export const quickCommandScopeSchema = z.enum(['project', 'global', 'builtin']);
export type QuickCommandScope = z.infer<typeof quickCommandScopeSchema>;

export const quickCommandKindSchema = z.enum(['command', 'script']);
export type QuickCommandKind = z.infer<typeof quickCommandKindSchema>;

export const scriptInterpreterSchema = z.enum(['sh', 'bash', 'python3', 'node']);
export type ScriptInterpreter = z.infer<typeof scriptInterpreterSchema>;

export const quickCommandShellKindSchema = z.enum(['posix', 'powershell', 'cmd']);
export type QuickCommandShellKind = z.infer<typeof quickCommandShellKindSchema>;

export function detectShellKindFromName(shellName: string | undefined): QuickCommandShellKind {
  const lower = (shellName ?? '').toLowerCase();
  if (lower.includes('pwsh') || lower.includes('powershell')) return 'powershell';
  if (lower.includes('cmd')) return 'cmd';
  return 'posix';
}

export const QUICK_COMMAND_PARAM_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
const PARAM_NAME_PATTERN = QUICK_COMMAND_PARAM_NAME_PATTERN;
const CMD_UNSAFE_PATTERN = /["\r\n\0&|<>^%!]/;
const SCRIPT_FILENAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.(sh|bash|py|js|mjs|cjs)$/;

export const quickCommandParamSchema = z.strictObject({
  name: z.string().regex(PARAM_NAME_PATTERN),
  label: z.string().min(1).max(48),
  default: z.string().max(256).optional(),
  required: z.boolean().optional(),
});
export type QuickCommandParam = z.infer<typeof quickCommandParamSchema>;

export function sanitizeQuickCommand(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Quick command must be non-empty.');
  }
  if (/[\r\n\0]/.test(trimmed)) {
    throw new Error('Quick command must be a single line without NUL bytes.');
  }
  if (trimmed.length > QUICK_COMMAND_MAX_LENGTH) {
    throw new Error(`Quick command must not exceed ${QUICK_COMMAND_MAX_LENGTH} characters.`);
  }
  return trimmed;
}

export function sanitizeScriptRelativePath(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, '/');
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\0')) {
    throw new Error('Script path must be a safe relative filename under scripts/.');
  }
  const normalized = trimmed.startsWith('scripts/') ? trimmed.slice('scripts/'.length) : trimmed;
  if (normalized.includes('/') || !SCRIPT_FILENAME_PATTERN.test(normalized)) {
    throw new Error(
      'Script filename must match <name>.<sh|bash|py|js|mjs|cjs> with alphanumeric, dot, dash, or underscore characters.',
    );
  }
  return `scripts/${normalized}`;
}

export const terminalQuickCommandSchema = z
  .strictObject({
    id: z.string().min(1).max(128),
    label: z.string().min(1).max(64),
    description: z.string().max(256).optional(),
    scope: quickCommandScopeSchema,
    kind: quickCommandKindSchema.default('command'),
    command: z
      .string()
      .min(1)
      .max(QUICK_COMMAND_MAX_LENGTH)
      .refine((value) => value.trim().length > 0 && !/[\r\n\0]/.test(value))
      .optional(),
    scriptPath: z
      .string()
      .min(1)
      .max(128)
      .refine((value) => {
        try {
          sanitizeScriptRelativePath(value);
          return true;
        } catch {
          return false;
        }
      })
      .optional(),
    interpreter: scriptInterpreterSchema.optional(),
    cwd: z
      .string()
      .max(256)
      .refine((value) => !value.includes('\0') && !value.includes('..'))
      .optional(),
    params: z.array(quickCommandParamSchema).max(16).optional(),
    defaultMode: quickCommandModeSchema.optional(),
    aiCallable: z.boolean().optional(),
    confirmBeforeRun: z.boolean().optional(),
    hidden: z.boolean().optional(),
  })
  .superRefine((item, ctx) => {
    if (item.hidden) return;
    if (item.kind === 'command' && !item.command) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Command entries require a non-empty single-line command.',
        path: ['command'],
      });
    }
    if (item.kind === 'script' && !item.scriptPath) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Script entries require a valid scriptPath under scripts/.',
        path: ['scriptPath'],
      });
    }
  });
export type TerminalQuickCommand = z.infer<typeof terminalQuickCommandSchema>;

export const quickCommandManifestSchema = z.strictObject({
  version: z.literal(1).default(1),
  commands: z.array(terminalQuickCommandSchema).max(QUICK_COMMAND_MAX_ITEMS),
});
export type QuickCommandManifest = z.infer<typeof quickCommandManifestSchema>;

export const quickCommandWithBodySchema = terminalQuickCommandSchema.and(
  z.object({
    scriptBody: z.string().max(QUICK_COMMAND_MAX_SCRIPT_BYTES).optional(),
    resolvedScriptPath: z.string().optional(),
  }),
);
export type TerminalQuickCommandWithBody = z.infer<typeof quickCommandWithBodySchema>;

export const quickCommandsListResponseSchema = z.strictObject({
  commands: z.array(quickCommandWithBodySchema),
  projectCommandsDir: z.string().nullable(),
  globalCommandsDir: z.string(),
});
export type QuickCommandsListResponse = z.infer<typeof quickCommandsListResponseSchema>;

export const quickCommandUpsertRequestSchema = z.strictObject({
  projectId: z.uuid().optional(),
  scope: z.enum(['project', 'global']),
  id: z.string().min(1).max(128).optional(),
  label: z.string().min(1).max(64),
  description: z.string().max(256).optional(),
  kind: quickCommandKindSchema.default('command'),
  command: z.string().max(QUICK_COMMAND_MAX_LENGTH).optional(),
  scriptPath: z.string().max(128).optional(),
  scriptBody: z.string().max(QUICK_COMMAND_MAX_SCRIPT_BYTES).optional(),
  interpreter: scriptInterpreterSchema.optional(),
  cwd: z.string().max(256).optional(),
  params: z.array(quickCommandParamSchema).max(16).optional(),
  defaultMode: quickCommandModeSchema.optional(),
  aiCallable: z.boolean().optional(),
  confirmBeforeRun: z.boolean().optional(),
  hidden: z.boolean().optional(),
});
export type QuickCommandUpsertRequest = z.infer<typeof quickCommandUpsertRequestSchema>;

export const legacyQuickCommandImportItemSchema = z.strictObject({
  id: z.string().min(1).max(128),
  label: z.string().min(1).max(64),
  command: z
    .string()
    .min(1)
    .max(QUICK_COMMAND_MAX_LENGTH)
    .refine((value) => value.trim().length > 0 && !/[\r\n\0]/.test(value)),
  scope: z.enum(['global', 'custom']).optional(),
  defaultMode: quickCommandModeSchema.optional(),
});

export const quickCommandMigrateRequestSchema = z.strictObject({
  commands: z.array(legacyQuickCommandImportItemSchema).max(64),
});
export type QuickCommandMigrateRequest = z.infer<typeof quickCommandMigrateRequestSchema>;

export const quickCommandPrepareRunRequestSchema = z.strictObject({
  projectId: z.uuid().optional(),
  id: z.string().min(1).max(128),
  params: z.record(z.string(), z.string().max(512)).optional(),
  shellKind: quickCommandShellKindSchema.optional(),
});
export type QuickCommandPrepareRunRequest = z.infer<typeof quickCommandPrepareRunRequestSchema>;

export const quickCommandPrepareRunResponseSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  scope: quickCommandScopeSchema,
  kind: quickCommandKindSchema,
  commandLine: z.string(),
  preview: z.string(),
  requiresConfirm: z.boolean(),
});
export type QuickCommandPrepareRunResponse = z.infer<typeof quickCommandPrepareRunResponseSchema>;

export const DEFAULT_QUICK_COMMANDS: readonly TerminalQuickCommand[] = Object.freeze([
  {
    id: 'builtin:nvim',
    label: 'Neovim',
    description: 'Open Neovim editor in a new terminal tab',
    scope: 'builtin',
    kind: 'command',
    command: 'nvim',
    defaultMode: 'new-tab',
    aiCallable: false,
  },
  {
    id: 'builtin:lazygit',
    label: 'Lazygit',
    description: 'Open Lazygit TUI in a new terminal tab',
    scope: 'builtin',
    kind: 'command',
    command: 'lazygit',
    defaultMode: 'new-tab',
    aiCallable: false,
  },
  {
    id: 'builtin:btop',
    label: 'btop',
    description: 'Open btop system monitor in a new terminal tab',
    scope: 'builtin',
    kind: 'command',
    command: 'btop',
    defaultMode: 'new-tab',
    aiCallable: false,
  },
  {
    id: 'builtin:git-status',
    label: 'git status',
    description: 'Show git working tree status',
    scope: 'builtin',
    kind: 'command',
    command: 'git status',
    defaultMode: 'run',
    aiCallable: true,
  },
  {
    id: 'builtin:git-log',
    label: 'git log (20)',
    description: 'Show last 20 commits in compact one-line format',
    scope: 'builtin',
    kind: 'command',
    command: 'git log --oneline -n 20',
    defaultMode: 'run',
    aiCallable: true,
  },
]);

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

export function mergeQuickCommandLayers<T extends TerminalQuickCommand>(layers: {
  readonly project?: readonly T[];
  readonly global?: readonly T[];
  readonly builtins?: readonly T[];
}): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const list of [layers.project ?? [], layers.global ?? [], layers.builtins ?? []]) {
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      result.push(item);
    }
  }
  return result;
}

export function filterQuickCommands<T extends TerminalQuickCommand>(
  commands: readonly T[],
  query: string,
  scopeFilter: QuickCommandScope | 'all' = 'all',
): T[] {
  const needle = query.trim().toLowerCase();
  return commands.filter((item) => {
    if (item.hidden) return false;
    if (scopeFilter !== 'all' && item.scope !== scopeFilter) return false;
    if (!needle) return true;
    return (
      item.label.toLowerCase().includes(needle) ||
      (item.description?.toLowerCase().includes(needle) ?? false) ||
      (item.command?.toLowerCase().includes(needle) ?? false) ||
      (item.scriptPath?.toLowerCase().includes(needle) ?? false)
    );
  });
}

function escapeShellArg(value: string, shellKind: QuickCommandShellKind): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error('Parameter value must not contain newline or NUL characters.');
  }
  if (value === '') {
    return shellKind === 'cmd' ? '""' : "''";
  }
  if (/^[A-Za-z0-9._:/@+-]+$/.test(value)) {
    return value;
  }
  if (shellKind === 'powershell') {
    return `'${value.replace(/'/g, "''")}'`;
  }
  if (shellKind === 'cmd') {
    if (CMD_UNSAFE_PATTERN.test(value)) {
      throw new Error('Unsafe character in cmd.exe parameter value.');
    }
    return `"${value}"`;
  }
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function quoteShellLiteral(value: string, shellKind: QuickCommandShellKind): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error('Shell literal must not contain newline or NUL characters.');
  }
  if (shellKind === 'powershell') {
    return `'${value.replace(/'/g, "''")}'`;
  }
  if (shellKind === 'cmd') {
    if (CMD_UNSAFE_PATTERN.test(value)) {
      throw new Error('Unsafe character in cmd.exe shell literal.');
    }
    return `"${value}"`;
  }
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

const QUICK_COMMAND_PLACEHOLDER_RE = /\{\{([A-Za-z_][A-Za-z0-9_]{0,47})\}\}/g;

export function renderQuickCommandLine(
  template: string,
  params: readonly QuickCommandParam[] = [],
  values: Readonly<Record<string, string>> = {},
  shellKind: QuickCommandShellKind = 'posix',
): string {
  const sanitized = sanitizeQuickCommand(template);
  const escapedMap = new Map<string, string>();
  for (const param of params) {
    const rawValue = values[param.name] ?? param.default ?? '';
    if (param.required && rawValue.trim() === '') {
      throw new Error(`Missing required parameter: ${param.name}`);
    }
    escapedMap.set(param.name, escapeShellArg(rawValue, shellKind));
  }
  return sanitized.replace(
    QUICK_COMMAND_PLACEHOLDER_RE,
    (full: string, name: string) => escapedMap.get(name) ?? full,
  );
}

export function buildScriptInvocationLine(options: {
  readonly interpreter: ScriptInterpreter;
  readonly absoluteScriptPath: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly shellKind?: QuickCommandShellKind;
}): string {
  const shellKind = options.shellKind ?? 'posix';
  const quotedPath = quoteShellLiteral(options.absoluteScriptPath, shellKind);
  const envEntries = Object.entries(options.params ?? {}).filter(([key]) =>
    PARAM_NAME_PATTERN.test(key),
  );

  if (shellKind === 'powershell') {
    const prefix = envEntries
      .map(
        ([key, value]) =>
          `$env:${QUICK_COMMAND_PARAM_ENV_PREFIX}${key}=${quoteShellLiteral(value, 'powershell')}; `,
      )
      .join('');
    return `${prefix}${options.interpreter} ${quotedPath}`;
  }

  if (shellKind === 'cmd') {
    const prefix = envEntries
      .map(([key, value]) => {
        if (CMD_UNSAFE_PATTERN.test(value)) {
          throw new Error(`Unsafe character in cmd parameter ${key}.`);
        }
        return `set "${QUICK_COMMAND_PARAM_ENV_PREFIX}${key}=${value}" && `;
      })
      .join('');
    return `${prefix}${options.interpreter} ${quotedPath}`;
  }

  const prefix = envEntries
    .map(
      ([key, value]) =>
        `${QUICK_COMMAND_PARAM_ENV_PREFIX}${key}=${quoteShellLiteral(value, 'posix')} `,
    )
    .join('');
  return `${prefix}${options.interpreter} ${quotedPath}`;
}
