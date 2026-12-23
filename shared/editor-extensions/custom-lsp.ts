/**
 * @file 定义用户自定义本地 stdio LSP 服务的 Zod 契约、安全校验器与清单转换器。
 * @implementation 零 Node/React 依赖；强制 custom.* ID 前缀、禁止相对路径命令与高危动态注入环境变量，支持按扩展名覆盖 didOpen.languageId。
 * @updated 2026-12-22T20:36:00-08:00
 */
import { z } from 'zod';
import type { EditorExtensionManifest } from './types.js';

export const FORBIDDEN_CUSTOM_LSP_ENV_KEYS: ReadonlySet<string> = new Set([
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'NODE_OPTIONS',
  'ELECTRON_RUN_AS_NODE',
  'PATH',
  'PATHEXT',
  'PYTHONSTARTUP',
  'PYTHONPATH',
  'RUBYOPT',
  'PERL5OPT',
  'BASH_ENV',
  'ENV',
]);

const FORBIDDEN_CUSTOM_LSP_ENV_PREFIXES = ['LD_', 'DYLD_'] as const;

const CONTROL_CHAR_REGEX = /[\0\r\n]/u;
const WINDOWS_ABS_REGEX = /^[A-Za-z]:[\\/]/u;

export function validateCustomLspCommand(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return 'Command is required.';
  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    return 'Command must not contain null bytes or newline characters.';
  }
  const hasSeparator = trimmed.includes('/') || trimmed.includes('\\');
  if (hasSeparator) {
    const isHomeRelative = trimmed.startsWith('~/') || trimmed.startsWith('~\\');
    const isPosixAbsolute = trimmed.startsWith('/');
    const isWindowsAbsolute = WINDOWS_ABS_REGEX.test(trimmed);
    if (!isHomeRelative && !isPosixAbsolute && !isWindowsAbsolute) {
      return 'Relative command paths (such as ./foo or bin/foo) are forbidden; use a bare command name or an absolute path.';
    }
  }
  return null;
}

export function validateCustomLspEnv(env?: Readonly<Record<string, string>>): string | null {
  if (!env) return null;
  for (const [key, value] of Object.entries(env)) {
    if (!key.trim() || CONTROL_CHAR_REGEX.test(key) || CONTROL_CHAR_REGEX.test(value)) {
      return `Invalid environment variable entry "${key}".`;
    }
    const upper = key.trim().toUpperCase();
    if (
      FORBIDDEN_CUSTOM_LSP_ENV_KEYS.has(upper) ||
      FORBIDDEN_CUSTOM_LSP_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix))
    ) {
      return `Environment variable "${key}" is blocked for security reasons.`;
    }
  }
  return null;
}

export const customLspServerSchema = z
  .object({
    id: z.string().regex(/^custom\.[a-z0-9][a-z0-9._-]{0,63}$/u),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(240).optional(),
    enabled: z.boolean().default(true),
    languageId: z.string().trim().min(1).max(40),
    languageIdByExtension: z.record(z.string(), z.string().trim().min(1).max(40)).optional(),
    extensions: z
      .array(z.string().regex(/^\.[a-z0-9][a-z0-9._-]{0,31}$/iu))
      .max(32)
      .default([]),
    filenames: z.array(z.string().trim().min(1).max(64)).max(32).default([]),
    command: z.string().trim().min(1).max(512),
    args: z.array(z.string().max(512)).max(32).default([]),
    rootMarkers: z.array(z.string().trim().min(1).max(64)).max(16).default(['.git']),
    requireRootMarker: z.boolean().default(false),
    initializeTimeoutMs: z.number().int().min(3_000).max(120_000).optional(),
    initializationOptions: z.record(z.string(), z.unknown()).optional(),
    settings: z.record(z.string(), z.unknown()).optional(),
    env: z.record(z.string(), z.string().max(2048)).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.extensions.length === 0 && value.filenames.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['extensions'],
        message: 'At least one extension or filename is required.',
      });
    }
    const cmdErr = validateCustomLspCommand(value.command);
    if (cmdErr) {
      ctx.addIssue({ code: 'custom', path: ['command'], message: cmdErr });
    }
    for (let i = 0; i < value.args.length; i++) {
      const arg = value.args[i];
      if (arg !== undefined && CONTROL_CHAR_REGEX.test(arg)) {
        ctx.addIssue({
          code: 'custom',
          path: ['args', i],
          message: 'Arguments must not contain null bytes or newline characters.',
        });
      }
    }
    const envErr = validateCustomLspEnv(value.env);
    if (envErr) {
      ctx.addIssue({ code: 'custom', path: ['env'], message: envErr });
    }
  });

export type CustomLspServerConfig = z.infer<typeof customLspServerSchema>;

export const customLspFileSchema = z.object({
  version: z.literal(1).default(1),
  servers: z.array(customLspServerSchema).default([]),
});
export type CustomLspFile = z.infer<typeof customLspFileSchema>;

export const customLspTestRequestSchema = z.object({
  server: customLspServerSchema,
  projectId: z.string().trim().min(1).max(160).nullable().optional(),
});
export type CustomLspTestRequest = z.infer<typeof customLspTestRequestSchema>;

export const customLspTestResultSchema = z.object({
  ok: z.boolean(),
  serverInfo: z
    .object({
      name: z.string(),
      version: z.string().optional(),
    })
    .optional(),
  capabilities: z
    .object({
      hover: z.boolean(),
      completion: z.boolean(),
      definition: z.boolean(),
      formatting: z.boolean(),
      diagnostics: z.boolean(),
    })
    .optional(),
  resolvedCommand: z.string().optional(),
  exitCode: z.number().nullable().optional(),
  stderr: z.string().optional(),
  error: z.string().optional(),
  durationMs: z.number(),
});
export type CustomLspTestResult = z.infer<typeof customLspTestResultSchema>;

export function customLspToManifest(server: CustomLspServerConfig): EditorExtensionManifest {
  return {
    id: server.id,
    kind: 'lsp-server',
    nameKey: server.name,
    descriptionKey: server.description || `${server.command} ${server.args.join(' ')}`.trim(),
    languages: [server.languageId],
    defaultEnabled: server.enabled,
    installable: false,
    lspServerId: server.id,
    custom: true,
    launchSpec: {
      binary: server.command,
      args: [...server.args],
      rootMarkers: [...server.rootMarkers],
      requireRootMarker: server.requireRootMarker,
      extensions: [...server.extensions],
      filenames: [...server.filenames],
      ...(server.languageIdByExtension
        ? { languageIdByExtension: { ...server.languageIdByExtension } }
        : {}),
      ...(server.env ? { env: { ...server.env } } : {}),
      ...(server.initializeTimeoutMs ? { initializeTimeoutMs: server.initializeTimeoutMs } : {}),
      ...(server.initializationOptions
        ? { initializationOptions: { ...server.initializationOptions } }
        : {}),
      ...(server.settings ? { defaultSettings: { ...server.settings } } : {}),
      probeStrategy: 'system',
    },
  };
}
