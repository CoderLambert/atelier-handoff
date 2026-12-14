/**
 * @file 定义 Skill 与扩展的数据结构、共享校验契约和诊断分类。
 * @implementation 提供浏览器可用的扩展输入校验、版本与选择类型，以及前后端共用的诊断信息。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { z } from 'zod';

export const githubSkillVersionSchema = z.object({
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  ref: z.string().min(1).max(1024),
  path: z.string().max(1024),
});
export type GithubSkillVersion = z.infer<typeof githubSkillVersionSchema>;

export interface ExtensionSelection {
  id: string;
  version: number;
  tools?: string[];
}

export interface DiscoveredTool {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface AllowedMcpTool {
  name: string;
  access: 'read' | 'approval';
}

export type McpTransport =
  | { type: 'http'; url: string; tokenEnv?: string; headers?: Record<string, string> }
  | { type: 'sse'; url: string; tokenEnv?: string; headers?: Record<string, string> }
  | {
      type: 'stdio';
      command: string;
      args: string[];
      envNames: string[];
      env?: Record<string, string>;
      keepAlive?: boolean;
    };

export interface ExtensionOrigin {
  location: string;
  key: string;
  revision: string;
  sha256?: string;
  upstreamVersion?: string;
  github?: GithubSkillVersion;
  packageDigest?: string;
  importedName?: string;
  importedDescription?: string;
}

export interface ExtensionBase {
  id: string;
  projectId: string;
  name: string;
  description: string;
  source: string;
  enabled: boolean;
  version: number;
  origin?: ExtensionOrigin;
  copiedFrom?: { id: string; version: number };
}

export interface SkillPackage {
  digest: string;
  files: { path: string; data: string; executable?: boolean }[];
}

export type Extension = ExtensionBase &
  (
    | {
        kind: 'command' | 'skill';
        body: string;
        supported: boolean;
        compatibility?: string;
        userInvocable: boolean;
        modelInvocable?: boolean;
        autoInvoke?: boolean;
        package?: SkillPackage;
      }
    | {
        kind: 'mcp';
        provider?: 'mcp' | 'playwright-browser';
        browserOrigins?: string[];
        autoUseInChat?: boolean;
        shareAcrossProjects?: boolean;
        transport: McpTransport;
        allowedTools: AllowedMcpTool[];
        tools: DiscoveredTool[];
        status?: 'connected' | 'needs-auth' | 'failed';
        statusMessage?: string;
      }
  );

export const skillToolBindingSchema = z.discriminatedUnion('kind', [
  z.object({
    name: z.string(),
    kind: z.literal('builtin'),
    tool: z.enum(['Glob', 'Grep', 'publish_artifact', 'list_files', 'search_files']),
  }),
  z.object({ name: z.string(), kind: z.literal('mcp'), extensionId: z.string(), tool: z.string() }),
  z.object({
    name: z.string(),
    kind: z.literal('http'),
    url: z.string(),
    parameter: z.string(),
    description: z.string(),
  }),
  z.object({ name: z.string(), kind: z.literal('command'), preset: z.literal('pdftotext') }),
]);
export type SkillToolBinding = z.infer<typeof skillToolBindingSchema>;

export const toolBindingsResponseSchema = z.object({
  bindings: z.array(skillToolBindingSchema),
});
export type ToolBindingsResponse = z.infer<typeof toolBindingsResponseSchema>;

export interface UsedExtension {
  id: string;
  kind: Extension['kind'];
  name: string;
  version: number;
  source?: 'atelier' | 'workspace' | 'host';
  tools?: string[];
}

export const usedExtensionSchema: z.ZodType<UsedExtension> = z.object({
  id: z.string(),
  kind: z.enum(['command', 'skill', 'mcp']),
  name: z.string(),
  version: z.number(),
  source: z.enum(['atelier', 'workspace', 'host']).optional(),
  tools: z.array(z.string()).optional(),
});

export function retainedSkillSelections(
  extensions: UsedExtension[] | undefined,
): ExtensionSelection[] {
  return (extensions ?? [])
    .filter(({ kind }) => kind === 'skill')
    .map(({ id, version }) => ({ id, version }));
}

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

export type ExtensionValidationCode =
  | 'invalid_name'
  | 'description_too_long'
  | 'source_too_long'
  | 'body_required'
  | 'body_too_long'
  | 'invalid_url'
  | 'unsafe_url'
  | 'invalid_token_env'
  | 'invalid_env_name'
  | 'too_many_env_names'
  | 'invalid_command'
  | 'invalid_args'
  | 'too_many_args'
  | 'invalid_input';

function classifyValidationIssue(
  issue: z.ZodIssue,
  raw: unknown,
): ExtensionValidationCode | undefined {
  const path = issue.path;
  const field = path[0];
  if (field === 'name') return 'invalid_name';
  if (field === 'description') return 'description_too_long';
  if (field === 'source') return 'source_too_long';
  if (field === 'body') {
    return issue.code === 'too_small' ? 'body_required' : 'body_too_long';
  }
  if (field === 'transport') {
    const nested = path[1];
    if (nested === 'url') {
      const url =
        typeof raw === 'object' &&
        raw !== null &&
        'transport' in raw &&
        typeof raw.transport === 'object' &&
        raw.transport !== null &&
        'url' in raw.transport &&
        typeof raw.transport.url === 'string'
          ? raw.transport.url
          : '';
      return checkMcpHttpUrl(url) === 'unsafe' ? 'unsafe_url' : 'invalid_url';
    }
    if (nested === 'tokenEnv') return 'invalid_token_env';
    if (nested === 'command') return 'invalid_command';
    if (nested === 'envNames') {
      return path.length === 2 && issue.code === 'too_big'
        ? 'too_many_env_names'
        : 'invalid_env_name';
    }
    if (nested === 'args') {
      return path.length === 2 && issue.code === 'too_big' ? 'too_many_args' : 'invalid_args';
    }
  }
  return undefined;
}

function selectUnionBranchIssues(error: z.ZodError, raw: unknown): readonly z.ZodIssue[] {
  const kind =
    typeof raw === 'object' && raw !== null && 'kind' in raw && typeof raw.kind === 'string'
      ? raw.kind
      : undefined;
  const transportType =
    typeof raw === 'object' &&
    raw !== null &&
    'transport' in raw &&
    typeof raw.transport === 'object' &&
    raw.transport !== null &&
    'type' in raw.transport &&
    typeof raw.transport.type === 'string'
      ? raw.transport.type
      : undefined;
  const flattened: z.ZodIssue[] = [];
  for (const issue of error.issues) {
    if (issue.code === 'invalid_union') {
      for (const branch of issue.errors) {
        const matchesKind =
          !kind ||
          !branch.some(
            (sub) =>
              sub.path.length === 1 && sub.path[0] === 'kind' && sub.code === 'invalid_value',
          );
        const matchesTransport =
          !transportType ||
          !branch.some(
            (sub) =>
              sub.path.length === 2 &&
              sub.path[0] === 'transport' &&
              sub.path[1] === 'type' &&
              sub.code === 'invalid_value',
          );
        if (matchesKind && matchesTransport) {
          flattened.push(...branch);
        }
      }
    } else {
      flattened.push(issue);
    }
  }
  return flattened.length ? flattened : error.issues;
}

export function validateExtensionInput(
  raw: unknown,
):
  | { ok: true; data: ExtensionInput }
  | { ok: false; code: ExtensionValidationCode; error: z.ZodError } {
  const parsed = extensionInputSchema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issues = selectUnionBranchIssues(parsed.error, raw);
  for (const issue of issues) {
    const code = classifyValidationIssue(issue, raw);
    if (code) return { ok: false, code, error: parsed.error };
  }
  return { ok: false, code: 'invalid_input', error: parsed.error };
}

export const extensionDiagnosticMessages = {
  invalidFrontmatter: 'Markdown frontmatter 格式无效。',
  unclosedFrontmatter: 'Markdown frontmatter 缺少结束标记。',
  emptyBody: '请填写扩展说明正文。',
  unsupportedPackage: '此扩展包含动态命令、钩子、专用权限配置或包中不存在的附属文件。',
  unsupportedMarkdown:
    '此扩展依赖 Claude Code 的动态命令、脚本、附属文件或专用工具配置。当前支持独立 Markdown 说明。',
  manifestEncoding: 'SKILL.md 必须使用 UTF-8 编码。',
  manifestTooLarge: 'SKILL.md 超过读取上限。',
  authRequired: 'MCP 服务要求有效的凭据。',
  connectionFailed: 'MCP 连接或调用失败。请检查地址、进程参数和服务端日志。',
  processLimit: '已打开 8 个常驻 MCP。停用不再使用的服务后重试。',
  sessionClosedRetry: 'MCP 会话已关闭，请重新发起工具调用。',
  sessionClosed: 'MCP 会话已关闭。',
  nativeBrowser: '请使用桌面内置浏览器工具。',
  secretMetadata: 'MCP 工具描述包含配置中的凭据，请修改服务端工具定义。',
} as const;

export type ExtensionDiagnosticCode =
  | 'invalid_frontmatter'
  | 'unclosed_frontmatter'
  | 'empty_body'
  | 'unsupported_package'
  | 'unsupported_markdown'
  | 'manifest_encoding'
  | 'manifest_too_large'
  | 'auth_required'
  | 'connection_failed'
  | 'process_limit'
  | 'session_closed_retry'
  | 'session_closed'
  | 'native_browser'
  | 'secret_metadata'
  | 'discovered_tools'
  | 'environment_required';

const staticDiagnosticMap = new Map<string, ExtensionDiagnosticCode>([
  [extensionDiagnosticMessages.invalidFrontmatter, 'invalid_frontmatter'],
  [extensionDiagnosticMessages.unclosedFrontmatter, 'unclosed_frontmatter'],
  [extensionDiagnosticMessages.emptyBody, 'empty_body'],
  [extensionDiagnosticMessages.unsupportedPackage, 'unsupported_package'],
  [extensionDiagnosticMessages.unsupportedMarkdown, 'unsupported_markdown'],
  [extensionDiagnosticMessages.manifestEncoding, 'manifest_encoding'],
  [extensionDiagnosticMessages.manifestTooLarge, 'manifest_too_large'],
  [extensionDiagnosticMessages.authRequired, 'auth_required'],
  [extensionDiagnosticMessages.connectionFailed, 'connection_failed'],
  [extensionDiagnosticMessages.processLimit, 'process_limit'],
  [extensionDiagnosticMessages.sessionClosedRetry, 'session_closed_retry'],
  [extensionDiagnosticMessages.sessionClosed, 'session_closed'],
  [extensionDiagnosticMessages.nativeBrowser, 'native_browser'],
  [extensionDiagnosticMessages.secretMetadata, 'secret_metadata'],
]);

export type ClassifiedExtensionDiagnostic =
  | { code: Exclude<ExtensionDiagnosticCode, 'discovered_tools' | 'environment_required'> }
  | { code: 'discovered_tools'; count: number }
  | { code: 'environment_required'; name: string };

export function classifyExtensionDiagnostic(
  message: string | undefined,
): ClassifiedExtensionDiagnostic | undefined {
  if (!message) return undefined;
  const staticCode = staticDiagnosticMap.get(message);
  if (staticCode) {
    return {
      code: staticCode as Exclude<
        ExtensionDiagnosticCode,
        'discovered_tools' | 'environment_required'
      >,
    };
  }
  const discovered = /^已发现 (\d+) 项工具。$/.exec(message);
  if (discovered) {
    return { code: 'discovered_tools', count: Number(discovered[1]) };
  }
  const environment = /^请在本机服务环境中设置 ([A-Za-z_][A-Za-z0-9_]*)。$/.exec(message);
  if (environment?.[1]) {
    return { code: 'environment_required', name: environment[1] };
  }
  return undefined;
}
