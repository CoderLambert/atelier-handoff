/**
 * @file 定义外部独立安装插件包（atelier-plugin.json）、已安装记录及通用 PluginStorage 接口的共享校验契约。
 * @implementation 锁定外部插件命名空间（禁止抢占 atelier.* 官方前缀）、权限枚举、声明式 storageTools 与存储键值边界。
 * @updated 2026-12-17T23:59:00+08:00
 */
import { z } from 'zod';
import {
  activityBarGroups,
  externalPluginPermissions,
  pluginIconNames,
  pluginStorageOperations,
  pluginWorkerToolParamTypes,
  type PluginManifest,
} from './types.js';
import { pluginIdSchema } from './preferences.js';

export const externalPluginIdSchema = pluginIdSchema.refine(
  (id) => !id.startsWith('atelier.'),
  'External plugins cannot use the reserved "atelier.*" namespace.',
);

export const externalStorageToolSchema = z.strictObject({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{2,63}$/u, 'Tool name must match /^[a-z][a-z0-9_]{2,63}$/.'),
  description: z.string().trim().min(12).max(600),
  collection: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u, 'Collection key must be alphanumeric/hyphen/underscore.'),
  operations: z.array(z.enum(pluginStorageOperations)).min(1).max(4),
  itemSchema: z.record(z.string(), z.unknown()).optional(),
});

export const externalWorkerToolParamSchema = z
  .strictObject({
    type: z.enum(pluginWorkerToolParamTypes),
    description: z.string().trim().min(1).max(300).optional(),
    required: z.boolean().default(false),
    enum: z.array(z.string().min(1).max(120)).min(1).max(32).optional(),
  })
  .superRefine((param, ctx) => {
    if (param.enum && param.type !== 'string') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Parameter enum is only valid when type is "string".',
        path: ['enum'],
      });
    }
  });

export const RESERVED_WORKER_TOOL_PARAM_NAMES: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'atelierTicket',
]);

export const externalWorkerToolSchema = z.strictObject({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{2,63}$/u, 'Tool name must match /^[a-z][a-z0-9_]{2,63}$/.'),
  description: z.string().trim().min(12).max(600),
  method: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u,
      'Worker method must match /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/.',
    ),
  parameters: z
    .unknown()
    .superRefine((val, ctx) => {
      if (typeof val !== 'object' || val === null || Array.isArray(val)) return;
      for (const key of Object.keys(val)) {
        if (RESERVED_WORKER_TOOL_PARAM_NAMES.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Parameter key "${key}" cannot use a reserved property name.`,
            path: [key],
          });
        }
      }
    })
    .pipe(
      z
        .record(
          z
            .string()
            .regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/u, 'Parameter key must be a valid identifier.')
            .refine(
              (key) => !RESERVED_WORKER_TOOL_PARAM_NAMES.has(key),
              'Parameter key cannot use a reserved property name.',
            ),
          externalWorkerToolParamSchema,
        )
        .refine(
          (params) => Object.keys(params).length <= 16,
          'At most 16 parameters are supported per worker tool.',
        ),
    )
    .optional(),
});

export const externalPluginManifestSchema = z
  .strictObject({
    id: externalPluginIdSchema,
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(400),
    version: z
      .string()
      .trim()
      .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u, 'Version must be valid semver.'),
    apiVersion: z.literal(1),
    icon: z.enum(pluginIconNames).default('puzzle'),
    defaultEnabled: z.boolean().default(true),
    permissions: z.array(z.enum(externalPluginPermissions)).max(10).default([]),
    networkAllowlist: z.array(z.string().trim().min(1).max(255)).max(20).optional(),
    uiEntry: z.string().trim().min(1).max(200).default('ui/index.html'),
    serverEntry: z.string().trim().min(1).max(200).optional(),
    contributes: z
      .strictObject({
        rail: z
          .strictObject({
            group: z.enum(activityBarGroups).default('workspace'),
            order: z.number().int().min(1).max(999).default(100),
            icon: z.enum(pluginIconNames).optional(),
            label: z.string().trim().min(1).max(60).optional(),
          })
          .optional(),
        panel: z
          .strictObject({
            scope: z.enum(['workspace', 'session']).default('workspace'),
          })
          .optional(),
        storageTools: z.array(externalStorageToolSchema).max(16).optional(),
        workerTools: z.array(externalWorkerToolSchema).max(16).optional(),
      })
      .default({}),
  })
  .superRefine((manifest, ctx) => {
    if (manifest.contributes.workerTools?.length && !manifest.serverEntry) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'contributes.workerTools requires serverEntry to be declared.',
        path: ['serverEntry'],
      });
    }
  });

export type ExternalPluginManifestFile = z.infer<typeof externalPluginManifestSchema>;

export const externalPluginSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('github'),
    owner: z.string().min(1).max(120),
    repo: z.string().min(1).max(120),
    ref: z.string().min(1).max(256),
    subdir: z.string().max(512).default(''),
    commitSha: z.string().regex(/^[a-f0-9]{40}$/u),
  }),
  z.strictObject({
    kind: z.literal('local'),
    path: z.string().min(1).max(1024),
  }),
]);

export type ExternalPluginSource = z.infer<typeof externalPluginSourceSchema>;

export const installedExternalPluginSchema = z.strictObject({
  id: externalPluginIdSchema,
  manifest: externalPluginManifestSchema,
  source: externalPluginSourceSchema,
  grantedPermissions: z.array(z.enum(externalPluginPermissions)),
  installedAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type InstalledExternalPlugin = z.infer<typeof installedExternalPluginSchema>;

export function toRuntimePluginManifest(installed: InstalledExternalPlugin): PluginManifest {
  const { manifest } = installed;
  const railGroup = manifest.contributes.rail?.group;
  const isRightPanel = railGroup === 'tools' || Boolean(manifest.contributes.panel);
  return {
    id: manifest.id,
    tier: 'external',
    version: manifest.version,
    apiVersion: 1,
    title: manifest.name,
    description: manifest.description,
    icon: manifest.icon,
    toggleable: true,
    defaultEnabled: manifest.defaultEnabled,
    executionHosts: manifest.serverEntry ? ['ui', 'runtime'] : ['ui'],
    permissions: installed.grantedPermissions,
    contributes: {
      rail: manifest.contributes.rail
        ? {
            group: manifest.contributes.rail.group,
            order: manifest.contributes.rail.order,
            icon: manifest.contributes.rail.icon ?? manifest.icon,
            label: manifest.contributes.rail.label ?? manifest.name,
          }
        : undefined,
      views: !isRightPanel ? [{ id: manifest.id, path: `/plugins/${manifest.id}` }] : undefined,
      panels: isRightPanel
        ? [
            {
              panelId: manifest.id,
              scope: manifest.contributes.panel?.scope ?? 'workspace',
            },
          ]
        : undefined,
      storageTools: manifest.contributes.storageTools,
      workerTools: manifest.contributes.workerTools,
    },
  };
}

export const PLUGIN_STORAGE_LIMITS = {
  maxKeyLength: 160,
  maxValueBytes: 256 * 1024,
  maxItemsPerScope: 2_000,
} as const;

export const pluginStorageScopeSchema = z
  .string()
  .min(6)
  .max(160)
  .refine(
    (scope) => scope === 'global' || /^project:[0-9a-fA-F-]{8,120}$/u.test(scope),
    'Storage scope must be "global" or "project:<projectId>".',
  );

export const pluginStorageKeySchema = z
  .string()
  .min(1)
  .max(PLUGIN_STORAGE_LIMITS.maxKeyLength)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/u, 'Invalid plugin storage item key.');

export const pluginStorageItemSchema = z.strictObject({
  pluginId: pluginIdSchema,
  scope: pluginStorageScopeSchema,
  key: pluginStorageKeySchema,
  value: z.unknown(),
  updatedAt: z.string().min(1),
});

export type PluginStorageItem = z.infer<typeof pluginStorageItemSchema>;

export const pluginStoragePutRequestSchema = z.strictObject({
  scope: pluginStorageScopeSchema.default('global'),
  value: z.unknown(),
});
