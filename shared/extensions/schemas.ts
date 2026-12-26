/**
 * @file 定义扩展输入、传输层、线协议与响应结构的 Zod Schema 及长度/格式常量。
 * @implementation 集中维护扩展命名/URL/可执行路径校验与 Wire/Input Schema，供前后端共享。
 * @updated 2026-12-26T06:15:00-06:00
 */
import { z } from 'zod';
import type {
  AllowedMcpTool,
  DiscoveredTool,
  Extension,
  ExtensionOrigin,
  GithubSkillVersion,
  McpTransport,
  SkillPackage,
} from './types.js';

export const EXTENSION_NAME_MAX = 64;
export const EXTENSION_DESCRIPTION_MAX = 500;
export const EXTENSION_SOURCE_MAX = 4096;
export const EXTENSION_BODY_MAX = 65000;
export const EXTENSION_URL_MAX = 2048;
export const EXTENSION_COMMAND_MAX = 4096;
export const EXTENSION_ARGS_MAX = 40;
export const EXTENSION_ARG_LENGTH_MAX = 2048;
export const EXTENSION_ENV_NAME_MAX = 128;
export const EXTENSION_ENV_NAMES_MAX = 20;
export const EXTENSION_ALLOWED_TOOLS_MAX = 40;

export const extensionNamePattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const extensionEnvNamePattern = /^[A-Z_][A-Z0-9_]{0,127}$/;
export const extensionToolNamePattern = /^[A-Za-z0-9_.-]{1,128}$/;

export function isAbsoluteExecutablePath(value: string): boolean {
  return /^(?:\/|[A-Za-z]:[\\/])/.test(value) && !value.includes('\0');
}

export function checkMcpHttpUrl(raw: string): 'ok' | 'invalid' | 'unsafe' {
  if (!raw || raw.length > EXTENSION_URL_MAX) return 'invalid';
  let endpoint: URL;
  try {
    endpoint = new URL(raw);
  } catch {
    return 'invalid';
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (
    (endpoint.protocol !== 'https:' && !(local && endpoint.protocol === 'http:')) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    endpoint.search
  ) {
    return 'unsafe';
  }
  return 'ok';
}

export const extensionNameSchema = z.string().trim().regex(extensionNamePattern);
export const extensionEnvNameSchema = z.string().regex(extensionEnvNamePattern);
export const extensionToolNameSchema = z.string().regex(extensionToolNamePattern);
export const extensionVersionSchema = z.number().int().positive();

export const extensionSelectionsSchema = z
  .array(
    z.object({
      id: z.string().uuid(),
      version: extensionVersionSchema,
      tools: z.array(extensionToolNameSchema).max(EXTENSION_ALLOWED_TOOLS_MAX).optional(),
    }),
  )
  .max(12);

const sharedInputFields = {
  name: extensionNameSchema,
  description: z.string().trim().max(EXTENSION_DESCRIPTION_MAX).default(''),
  enabled: z.boolean().default(false),
};

const mcpKeyValueMapSchema = z
  .record(z.string().min(1).max(EXTENSION_ENV_NAME_MAX), z.string().max(EXTENSION_ARG_LENGTH_MAX))
  .refine((entries) => Object.keys(entries).length <= EXTENSION_ENV_NAMES_MAX, {
    message: '环境变量或请求头条目数量超过上限。',
  });

export const mcpHttpTransportSchema = z
  .object({
    type: z.literal('http'),
    url: z.string().url().max(EXTENSION_URL_MAX),
    tokenEnv: extensionEnvNameSchema.optional(),
    headers: mcpKeyValueMapSchema.optional(),
  })
  .superRefine(({ url }, ctx) => {
    if (checkMcpHttpUrl(url) !== 'ok') {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: '请输入 HTTPS 或本机 HTTP 地址，凭据使用环境变量。',
      });
    }
  });

export const mcpSseTransportSchema = z
  .object({
    type: z.literal('sse'),
    url: z.string().url().max(EXTENSION_URL_MAX),
    tokenEnv: extensionEnvNameSchema.optional(),
    headers: mcpKeyValueMapSchema.optional(),
  })
  .superRefine(({ url }, ctx) => {
    if (checkMcpHttpUrl(url) !== 'ok') {
      ctx.addIssue({
        code: 'custom',
        path: ['url'],
        message: '请输入 HTTPS 或本机 HTTP 地址，凭据使用环境变量。',
      });
    }
  });

export const mcpStdioTransportSchema = z.object({
  type: z.literal('stdio'),
  command: z
    .string()
    .max(EXTENSION_COMMAND_MAX)
    .refine(isAbsoluteExecutablePath, '请输入可执行文件的绝对路径。'),
  args: z.array(z.string().max(EXTENSION_ARG_LENGTH_MAX)).max(EXTENSION_ARGS_MAX),
  envNames: z.array(extensionEnvNameSchema).max(EXTENSION_ENV_NAMES_MAX),
  env: mcpKeyValueMapSchema.optional(),
  keepAlive: z.boolean().optional(),
});

export const mcpTransportSchema = z.union([
  mcpHttpTransportSchema,
  mcpSseTransportSchema,
  mcpStdioTransportSchema,
]);

/**
 * Structural wire schema for MCP transport responses (discovery/parse/preview).
 * Unlike `mcpTransportSchema` (which enforces submission rules such as absolute command paths
 * and HTTPS/local HTTP restrictions), this preserves `valid: false` candidates and warnings
 * returned by the server for user review and editing.
 */
export const mcpTransportWireSchema: z.ZodType<McpTransport> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('http'),
    url: z.string(),
    tokenEnv: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
  }),
  z.object({
    type: z.literal('sse'),
    url: z.string(),
    tokenEnv: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
  }),
  z.object({
    type: z.literal('stdio'),
    command: z.string(),
    args: z.array(z.string()),
    envNames: z.array(z.string()),
    env: z.record(z.string(), z.string()).optional(),
    keepAlive: z.boolean().optional(),
  }),
]);

export const githubSkillVersionWireSchema: z.ZodType<GithubSkillVersion> = z.object({
  commit: z.string(),
  ref: z.string(),
  path: z.string(),
});

export const discoveredToolSchema: z.ZodType<DiscoveredTool> = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
});

export const allowedMcpToolSchema: z.ZodType<AllowedMcpTool> = z.object({
  name: z.string(),
  access: z.enum(['read', 'approval']),
});

export const extensionOriginSchema: z.ZodType<ExtensionOrigin> = z.object({
  location: z.string(),
  key: z.string(),
  revision: z.string(),
  sha256: z.string().optional(),
  upstreamVersion: z.string().optional(),
  github: githubSkillVersionWireSchema.optional(),
  packageDigest: z.string().optional(),
  importedName: z.string().optional(),
  importedDescription: z.string().optional(),
});

export const skillPackageSchema: z.ZodType<SkillPackage> = z.object({
  digest: z.string(),
  files: z.array(
    z.object({
      path: z.string(),
      data: z.string(),
      executable: z.boolean().optional(),
    }),
  ),
});

const extensionBaseFields = {
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  description: z.string(),
  source: z.string(),
  enabled: z.boolean(),
  version: z.number(),
  origin: extensionOriginSchema.optional(),
  copiedFrom: z.object({ id: z.string(), version: z.number() }).optional(),
};

/**
 * Structural wire schema for serialized Extension records returned by the server.
 */
export const extensionSchema: z.ZodType<Extension> = z.union([
  z.looseObject({
    ...extensionBaseFields,
    kind: z.enum(['command', 'skill']),
    body: z.string(),
    supported: z.boolean(),
    compatibility: z.string().optional(),
    userInvocable: z.boolean(),
    modelInvocable: z.boolean().optional(),
    autoInvoke: z.boolean().optional(),
    package: skillPackageSchema.optional(),
  }),
  z.looseObject({
    ...extensionBaseFields,
    kind: z.literal('mcp'),
    provider: z.enum(['mcp', 'playwright-browser']).optional(),
    browserOrigins: z.array(z.string()).optional(),
    autoUseInChat: z.boolean().optional(),
    shareAcrossProjects: z.boolean().optional(),
    transport: mcpTransportWireSchema,
    allowedTools: z.array(allowedMcpToolSchema),
    tools: z.array(discoveredToolSchema),
    status: z.enum(['connected', 'needs-auth', 'failed']).optional(),
    statusMessage: z.string().optional(),
  }),
]);

export const extensionsResponseSchema = z.object({
  items: z.array(extensionSchema),
});

export const extensionItemResponseSchema = z.object({
  item: extensionSchema,
});

export const publicImportExtensionResponseSchema = z.object({
  item: extensionSchema,
  changed: z.boolean(),
});

export const mcpTestResultSchema = z.object({
  status: z.enum(['connected', 'needs-auth', 'failed']),
  tools: z.array(discoveredToolSchema),
  message: z.string().optional(),
  statusMessage: z.string().optional(),
  item: extensionSchema.optional(),
});

export const markdownExtensionInputSchema = z.object({
  ...sharedInputFields,
  kind: z.enum(['command', 'skill']),
  source: z.string().max(EXTENSION_SOURCE_MAX).default('本机'),
  body: z.string().min(1).max(EXTENSION_BODY_MAX),
  autoInvoke: z.boolean().optional(),
});

export const mcpExtensionInputSchema = z.object({
  ...sharedInputFields,
  kind: z.literal('mcp'),
  autoUseInChat: z.boolean().optional(),
  shareAcrossProjects: z.boolean().optional(),
  transport: mcpTransportSchema,
  allowedTools: z
    .array(z.object({ name: extensionToolNameSchema, access: z.enum(['read', 'approval']) }))
    .max(EXTENSION_ALLOWED_TOOLS_MAX)
    .default([]),
});

export const extensionInputSchema = z.union([
  markdownExtensionInputSchema,
  mcpExtensionInputSchema,
]);

export type ExtensionInput = z.infer<typeof extensionInputSchema>;
