/**
 * @file 定义 Skill 与扩展的核心数据结构、工具绑定与已使用扩展契约。
 * @implementation 提供前后端共享的 Extension、McpTransport、SkillToolBinding 与 UsedExtension 类型及基础校验 Schema。
 * @updated 2026-12-27T19:00:00-08:00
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
  source?: 'atelier' | 'workspace' | 'host' | 'builtin';
  tools?: string[];
}

export const usedExtensionSchema: z.ZodType<UsedExtension> = z.object({
  id: z.string(),
  kind: z.enum(['command', 'skill', 'mcp']),
  name: z.string(),
  version: z.number(),
  source: z.enum(['atelier', 'workspace', 'host', 'builtin']).optional(),
  tools: z.array(z.string()).optional(),
});

export function retainedSkillSelections(
  extensions: UsedExtension[] | undefined,
): ExtensionSelection[] {
  return (extensions ?? [])
    .filter(({ kind }) => kind === 'skill')
    .map(({ id, version }) => ({ id, version }));
}
