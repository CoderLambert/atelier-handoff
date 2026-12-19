/**
 * @file 定义外部插件安装、更新、卸载与通用插件存储的前后端共享 HTTP 契约。
 * @implementation 区分请求校验（严格）与响应 DTO 类型，覆盖 GitHub 链接/受控本地目录两阶段预览确认、Tier 2 高危信任确认、提权识别及卸载数据清理选项，并声明本机脚本更新窄口的路径与令牌请求头。
 * @updated 2026-12-19T00:10:00+08:00
 */
import { z } from 'zod';
import {
  externalPluginPermissions,
  pluginTrustLevels,
  type ExternalPluginPermission,
  type PluginTrustLevel,
} from './types.js';
import {
  externalPluginManifestSchema,
  externalPluginSourceSchema,
  installedExternalPluginSchema,
  type ExternalPluginManifestFile,
  type ExternalPluginSource,
  type InstalledExternalPlugin,
} from './external-manifest.js';

export const externalPluginUpdateAllLocalPath = '/api/plugins/external/update-all-local';

export const externalPluginAutomationTokenHeader = 'x-atelier-automation-token';

export const externalPluginPreviewRequestSchema = z.strictObject({
  source: z.string().trim().min(1).max(2048),
});

export type ExternalPluginPreviewRequest = z.infer<typeof externalPluginPreviewRequestSchema>;

export const externalPluginInstallRequestSchema = z.strictObject({
  source: z.string().trim().min(1).max(2048),
  expectedCommitSha: z
    .string()
    .regex(/^[a-f0-9]{40}$/u)
    .optional(),
  expectedDigest: z.string().min(16).max(128),
  grantedPermissions: z.array(z.enum(externalPluginPermissions)).max(20),
  confirmPermissions: z.literal(true),
  confirmTrustedHost: z.boolean().optional(),
  devReload: z.boolean().optional(),
});

export type ExternalPluginInstallRequest = z.infer<typeof externalPluginInstallRequestSchema>;

export const externalPluginCheckUpdateRequestSchema = z.strictObject({
  pluginId: z.string().trim().min(1).max(80),
});

export type ExternalPluginCheckUpdateRequest = z.infer<
  typeof externalPluginCheckUpdateRequestSchema
>;

export const externalPluginPreviewResponseSchema = z.looseObject({
  manifest: externalPluginManifestSchema,
  source: externalPluginSourceSchema,
  files: z.array(z.string()),
  totalBytes: z.number().int().nonnegative(),
  packageDigest: z.string().min(1),
  trustLevel: z.enum(pluginTrustLevels).default('sandboxed'),
  existingTrustLevel: z.enum(pluginTrustLevels).optional(),
  trustEscalation: z.boolean().default(false),
  requiresTrustedHostApproval: z.boolean().default(false),
  existingVersion: z.string().optional(),
  existingCommitSha: z.string().optional(),
  addedPermissions: z.array(z.enum(externalPluginPermissions)),
});

export interface ExternalPluginPreviewResponse {
  manifest: ExternalPluginManifestFile;
  source: ExternalPluginSource;
  files: string[];
  totalBytes: number;
  packageDigest: string;
  trustLevel: PluginTrustLevel;
  existingTrustLevel?: PluginTrustLevel;
  trustEscalation: boolean;
  requiresTrustedHostApproval: boolean;
  existingVersion?: string;
  existingCommitSha?: string;
  addedPermissions: ExternalPluginPermission[];
}

export const externalPluginInstallResponseSchema = z.looseObject({
  installed: installedExternalPluginSchema,
  upgraded: z.boolean(),
});

export interface ExternalPluginInstallResponse {
  installed: InstalledExternalPlugin;
  upgraded: boolean;
}

export const externalPluginCheckUpdateResponseSchema = z.looseObject({
  pluginId: z.string(),
  hasUpdate: z.boolean(),
  currentVersion: z.string(),
  currentCommitSha: z.string().optional(),
  latestVersion: z.string().optional(),
  latestCommitSha: z.string().optional(),
  addedPermissions: z.array(z.enum(externalPluginPermissions)),
  preview: externalPluginPreviewResponseSchema.optional(),
});

export interface ExternalPluginCheckUpdateResponse {
  pluginId: string;
  hasUpdate: boolean;
  currentVersion: string;
  currentCommitSha?: string;
  latestVersion?: string;
  latestCommitSha?: string;
  addedPermissions: ExternalPluginPermission[];
  preview?: ExternalPluginPreviewResponse;
}

export const externalPluginUninstallResponseSchema = z.looseObject({
  pluginId: z.string(),
  uninstalled: z.boolean(),
  clearedStorageItems: z.number().int().nonnegative(),
});

export interface ExternalPluginUninstallResponse {
  pluginId: string;
  uninstalled: boolean;
  clearedStorageItems: number;
}

export const externalPluginScanLocalRequestSchema = z.strictObject({
  path: z.string().trim().min(1).max(2048),
});

export type ExternalPluginScanLocalRequest = z.infer<typeof externalPluginScanLocalRequestSchema>;

export const scannedLocalPluginSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  trustLevel: z.enum(pluginTrustLevels).default('sandboxed'),
  path: z.string(),
  source: z.string(),
  permissions: z.array(z.enum(externalPluginPermissions)),
  installedVersion: z.string().optional(),
});

export interface ScannedLocalPlugin {
  id: string;
  name: string;
  description: string;
  version: string;
  trustLevel: PluginTrustLevel;
  path: string;
  source: string;
  permissions: ExternalPluginPermission[];
  installedVersion?: string;
}

export const externalPluginScanLocalResponseSchema = z.looseObject({
  rootPath: z.string(),
  plugins: z.array(scannedLocalPluginSchema),
  skippedInvalid: z.number().int().nonnegative().default(0),
});

export interface ExternalPluginScanLocalResponse {
  rootPath: string;
  plugins: ScannedLocalPlugin[];
  skippedInvalid: number;
}

export const externalPluginLocalUpdateStatuses = [
  'updated',
  'up-to-date',
  'needs-confirmation',
  'failed',
] as const;

export type ExternalPluginLocalUpdateStatus = (typeof externalPluginLocalUpdateStatuses)[number];

export const externalPluginLocalUpdateItemSchema = z.looseObject({
  pluginId: z.string(),
  name: z.string(),
  status: z.enum(externalPluginLocalUpdateStatuses),
  previousVersion: z.string(),
  version: z.string().optional(),
  reason: z.string().optional(),
  addedPermissions: z.array(z.enum(externalPluginPermissions)).optional(),
  trustEscalation: z.boolean().optional(),
});

export interface ExternalPluginLocalUpdateItem {
  pluginId: string;
  name: string;
  status: ExternalPluginLocalUpdateStatus;
  previousVersion: string;
  version?: string;
  reason?: string;
  addedPermissions?: ExternalPluginPermission[];
  trustEscalation?: boolean;
}

export const externalPluginUpdateAllLocalResponseSchema = z.looseObject({
  total: z.number().int().nonnegative(),
  updatedCount: z.number().int().nonnegative(),
  upToDateCount: z.number().int().nonnegative(),
  needsConfirmationCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  results: z.array(externalPluginLocalUpdateItemSchema),
});

export interface ExternalPluginUpdateAllLocalResponse {
  total: number;
  updatedCount: number;
  upToDateCount: number;
  needsConfirmationCount: number;
  failedCount: number;
  results: ExternalPluginLocalUpdateItem[];
}
