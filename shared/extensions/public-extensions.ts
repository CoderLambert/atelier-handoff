/**
 * @file 定义公开来源预览和导入版本契约。
 * @implementation 共享项目安装请求、GitHub 固定版本及不含文件数据的预览清单。
 * @updated 2026-11-27T21:25:00+08:00
 */
import { z } from 'zod';
import {
  githubSkillVersionSchema,
  mcpTransportWireSchema,
  type GithubSkillVersion,
  type McpTransport,
} from './extensions.js';

export { githubSkillVersionSchema, type GithubSkillVersion };

const publicSource = {
  source: z.string().trim().min(1).max(4096),
  kind: z.enum(['skill', 'command', 'mcp']),
  github: githubSkillVersionSchema.optional(),
};
export const publicPreviewSchema = z.object(publicSource);
export const publicImportSchema = z.object({
  ...publicSource,
  key: z.string().max(4096),
  revision: z.string().min(1).max(128),
  packageDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  update: z.object({ id: z.string().uuid(), version: z.number().int().positive() }).optional(),
});
export type PublicPreviewInput = z.infer<typeof publicPreviewSchema>;
export type PublicImportInput = z.infer<typeof publicImportSchema>;

export interface PublicEntry {
  location: string;
  key: string;
  name: string;
  description: string;
  kind: PublicPreviewInput['kind'];
  revision?: string;
  sha256?: string;
  upstreamName?: string;
  upstreamVersion?: string;
  github?: GithubSkillVersion;
  recommended?: boolean;
  packageManifest?: { digest: string; files: string[]; executables?: string[] };
  body?: string;
  transport?: McpTransport;
  issue?: string;
  compatibility?: string;
}

export const publicEntrySchema: z.ZodType<PublicEntry> = z.object({
  location: z.string(),
  key: z.string(),
  name: z.string(),
  description: z.string(),
  kind: publicSource.kind,
  revision: z.string().optional(),
  sha256: z.string().optional(),
  upstreamName: z.string().optional(),
  upstreamVersion: z.string().optional(),
  github: githubSkillVersionSchema.optional(),
  recommended: z.boolean().optional(),
  packageManifest: z
    .object({
      digest: z.string(),
      files: z.array(z.string()),
      executables: z.array(z.string()).optional(),
    })
    .optional(),
  body: z.string().optional(),
  transport: mcpTransportWireSchema.optional(),
  issue: z.string().optional(),
  compatibility: z.string().optional(),
});

export const publicExtensionPreviewResponseSchema = z.object({
  items: z.array(publicEntrySchema),
});
