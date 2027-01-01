/**
 * @file 定义外部独立安装插件包（atelier-plugin.json）、已安装记录及通用 PluginStorage 接口的共享校验契约。
 * @implementation Validates sandbox and trusted-host manifests, including reserved Orca editor contributions.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { z } from 'zod';
import { orcaEditorKindSchema, orcaThemeSchema } from './orca-conversion.js';
import {
  activityBarGroups,
  externalPluginPermissions,
  pluginAgentHookNames,
  pluginIconNames,
  pluginSlotIds,
  pluginSurfaceHostGroups,
  pluginStorageOperations,
  pluginToolAccessLevels,
  pluginTrustLevels,
  pluginWorkerToolParamTypes,
  TRUSTED_HOST_ONLY_PERMISSION_SET,
  type PluginManifest,
} from './types.js';
import { pluginEditorExtensionContributionSchema } from '../editor-extensions/contributions.js';
import { pluginIdSchema } from './preferences.js';
import {
  atelierEngineRangeSchema,
  parsePluginActivationEvent,
  pluginActivationEventSchema,
} from './engine-compat.js';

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

export const BUILTIN_SLASH_COMMAND_NAMES: ReadonlySet<string> = new Set(['plan', 'compact']);

export const externalWorkerToolSchema = z.strictObject({
  mcpOnly: z.literal(true).optional(),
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
  access: z.enum(pluginToolAccessLevels).default('approval'),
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

export const externalSurfaceSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9._-]{1,63}$/u, 'Invalid surface id.'),
  title: z.string().trim().min(1).max(80),
  icon: z.enum(pluginIconNames).optional(),
  singleton: z.boolean().optional(),
  supportsSplit: z.boolean().optional(),
  placement: z.enum(['dock', 'route']).optional(),
  hostGroup: z.enum(pluginSurfaceHostGroups).optional(),
});

export const externalSlotSchema = z.strictObject({
  slot: z.enum(pluginSlotIds),
  id: z.string().regex(/^[a-z][a-z0-9._-]{1,63}$/u, 'Invalid slot contribution id.'),
  title: z.string().trim().min(1).max(80).optional(),
  label: z.string().trim().min(1).max(60).optional(),
  icon: z.enum(pluginIconNames).optional(),
  order: z.number().int().min(1).max(999).optional(),
  keepAlive: z.boolean().optional(),
  projectScoped: z.boolean().optional(),
});

export const externalCommandSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9._-]{1,80}$/u, 'Invalid command id.'),
  title: z.string().trim().min(1).max(120),
  titleZh: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().min(1).max(200).optional(),
  descriptionZh: z.string().trim().min(1).max(200).optional(),
  shortcut: z.string().trim().min(1).max(64).optional(),
  when: z.string().trim().min(1).max(160).optional(),
});

export const externalSlashCommandSchema = z
  .strictObject({
    name: z
      .string()
      .regex(/^[a-z][a-z0-9-]{1,31}$/u, 'Slash command name must be lowercase ASCII/hyphen.')
      .refine(
        (name) => !BUILTIN_SLASH_COMMAND_NAMES.has(name),
        'Slash command cannot override built-in commands ("plan", "compact").',
      ),
    description: z.string().trim().min(1).max(200),
    mode: z.enum(['prompt', 'worker']),
    method: z
      .string()
      .trim()
      .regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u, 'Invalid worker method name.')
      .optional(),
    promptTemplate: z.string().trim().min(1).max(2000).optional(),
  })
  .superRefine((cmd, ctx) => {
    if (cmd.mode === 'worker' && !cmd.method) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Worker-mode slashCommand requires "method".',
        path: ['method'],
      });
    }
    if (cmd.mode === 'prompt' && !cmd.promptTemplate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Prompt-mode slashCommand requires "promptTemplate".',
        path: ['promptTemplate'],
      });
    }
  });

export const externalAgentHookSchema = z.strictObject({
  hook: z.enum(pluginAgentHookNames),
  method: z
    .string()
    .trim()
    .regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u, 'Invalid agent hook worker method name.'),
  policy: z.enum(['fail-open', 'fail-closed']).default('fail-open'),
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
    engines: z.strictObject({ atelier: atelierEngineRangeSchema }).optional(),
    activationEvents: z.array(pluginActivationEventSchema).max(32).optional(),
    trustLevel: z.enum(pluginTrustLevels).default('sandboxed'),
    icon: z.enum(pluginIconNames).default('puzzle'),
    defaultEnabled: z.boolean().default(true),
    permissions: z.array(z.enum(externalPluginPermissions)).max(20).default([]),
    networkAllowlist: z.array(z.string().trim().min(1).max(255)).max(20).optional(),
    uiEntry: z.string().trim().min(1).max(200).default('ui/index.html'),
    uiBundle: z.string().trim().min(1).max(200).optional(),
    serverEntry: z.string().trim().min(1).max(200).optional(),
    contributes: z
      .strictObject({
        rail: z
          .strictObject({
            group: z.enum(activityBarGroups).default('workspace'),
            order: z.number().int().min(1).max(999).default(100),
            icon: z.enum(pluginIconNames).optional(),
            label: z.string().trim().min(1).max(60).optional(),
            quickKey: z
              .string()
              .trim()
              .regex(/^[a-z0-9]$/iu)
              .transform((key) => key.toLowerCase())
              .optional(),
          })
          .optional(),
        panel: z
          .strictObject({
            scope: z.enum(['workspace', 'session']).default('workspace'),
          })
          .optional(),
        orcaEditor: orcaEditorKindSchema.optional(),
        orcaThemes: z.array(orcaThemeSchema).min(1).max(32).optional(),
        storageTools: z.array(externalStorageToolSchema).max(16).optional(),
        workerTools: z.array(externalWorkerToolSchema).max(16).optional(),
        surfaces: z.array(externalSurfaceSchema).max(16).optional(),
        slots: z.array(externalSlotSchema).max(16).optional(),
        commands: z.array(externalCommandSchema).max(32).optional(),
        slashCommands: z.array(externalSlashCommandSchema).max(16).optional(),
        agentHooks: z.array(externalAgentHookSchema).max(8).optional(),
        editorExtensions: z.array(pluginEditorExtensionContributionSchema).max(16).optional(),
      })
      .default({}),
  })
  .superRefine((manifest, ctx) => {
    if (manifest.trustLevel === 'sandboxed') {
      const forbiddenPerm = manifest.permissions.find((p) =>
        TRUSTED_HOST_ONLY_PERMISSION_SET.has(p),
      );
      if (forbiddenPerm) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Permission "${forbiddenPerm}" requires trustLevel: "trusted-host".`,
          path: ['permissions'],
        });
      }
      if (manifest.uiBundle) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: '"uiBundle" requires trustLevel: "trusted-host".',
          path: ['uiBundle'],
        });
      }
      const trustedOnlyContributes = [
        'surfaces',
        'slots',
        'commands',
        'slashCommands',
        'agentHooks',
      ] as const;
      for (const field of trustedOnlyContributes) {
        const entries = manifest.contributes[field];
        if (entries !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `contributes.${field} requires trustLevel: "trusted-host".`,
            path: ['contributes', field],
          });
        }
      }
    }

    if (manifest.contributes.workerTools?.length && !manifest.serverEntry) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'contributes.workerTools requires serverEntry to be declared.',
        path: ['serverEntry'],
      });
    }
    if (manifest.contributes.agentHooks?.length && !manifest.serverEntry) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'contributes.agentHooks requires serverEntry to be declared.',
        path: ['serverEntry'],
      });
    }
    if (
      manifest.contributes.slashCommands?.some((cmd) => cmd.mode === 'worker') &&
      !manifest.serverEntry
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Worker-mode contributes.slashCommands requires serverEntry to be declared.',
        path: ['serverEntry'],
      });
    }

    if (manifest.activationEvents?.length) {
      const surfaceIds = new Set(manifest.contributes.surfaces?.map((s) => s.id) ?? []);
      const slotIds = new Set<string>(manifest.contributes.slots?.map((s) => s.slot) ?? []);
      const commandIds = new Set(manifest.contributes.commands?.map((c) => c.id) ?? []);
      const slashNames = new Set(manifest.contributes.slashCommands?.map((c) => c.name) ?? []);
      for (let i = 0; i < manifest.activationEvents.length; i++) {
        const rawEvent = manifest.activationEvents[i];
        const parsed = rawEvent ? parsePluginActivationEvent(rawEvent) : null;
        if (!parsed || parsed.kind === 'onStartup') continue;
        if (manifest.trustLevel === 'sandboxed') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `activationEvent "${rawEvent}" requires trustLevel: "trusted-host".`,
            path: ['activationEvents', i],
          });
          continue;
        }
        if (parsed.kind === 'onSurface' && !surfaceIds.has(parsed.surfaceId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `activationEvent "${rawEvent}" references undeclared surface "${parsed.surfaceId}".`,
            path: ['activationEvents', i],
          });
        } else if (parsed.kind === 'onSlot' && !slotIds.has(parsed.slotId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `activationEvent "${rawEvent}" references undeclared slot "${parsed.slotId}".`,
            path: ['activationEvents', i],
          });
        } else if (parsed.kind === 'onCommand' && !commandIds.has(parsed.commandId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `activationEvent "${rawEvent}" references undeclared command "${parsed.commandId}".`,
            path: ['activationEvents', i],
          });
        } else if (parsed.kind === 'onSlashCommand' && !slashNames.has(parsed.name)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `activationEvent "${rawEvent}" references undeclared slashCommand "${parsed.name}".`,
            path: ['activationEvents', i],
          });
        }
      }
    }
  });

export type ExternalPluginManifestFile = z.infer<typeof externalPluginManifestSchema>;

export const externalPluginSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('github'),
    orca: z.literal(true).optional(),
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

export function githubPluginVersionKey(
  source: Extract<ExternalPluginSource, { kind: 'github' }>,
  digest: string,
): string {
  return source.orca ? 'orca-' + source.commitSha + '-' + digest.slice(0, 16) : source.commitSha;
}

export const installedExternalPluginSchema = z.strictObject({
  id: externalPluginIdSchema,
  manifest: externalPluginManifestSchema,
  source: externalPluginSourceSchema,
  grantedPermissions: z.array(z.enum(externalPluginPermissions)),
  packageDigest: z.string().default(''),
  trustLevel: z.enum(pluginTrustLevels).default('sandboxed'),
  trustedApprovedAt: z.string().nullable().optional(),
  trustedApprovedDigest: z.string().nullable().optional(),
  installedAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type InstalledExternalPlugin = z.infer<typeof installedExternalPluginSchema>;

export function toRuntimePluginManifest(installed: InstalledExternalPlugin): PluginManifest {
  const { manifest } = installed;
  const railGroup = manifest.contributes.rail?.group;
  const primarySurface =
    installed.trustLevel === 'trusted-host' ? manifest.contributes.surfaces?.[0] : undefined;
  const isRouteSurfacePlugin = primarySurface?.placement === 'route';
  const isTrustedSurfacePlugin = Boolean(primarySurface) && !isRouteSurfacePlugin;
  const isRightPanel =
    !primarySurface && (railGroup === 'tools' || Boolean(manifest.contributes.panel));
  return {
    id: manifest.id,
    tier: 'external',
    trustLevel: installed.trustLevel,
    version: manifest.version,
    apiVersion: 1,
    ...(manifest.engines ? { engines: manifest.engines } : {}),
    ...(manifest.activationEvents ? { activationEvents: manifest.activationEvents } : {}),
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
            ...(manifest.contributes.rail.quickKey
              ? { quickKey: manifest.contributes.rail.quickKey }
              : {}),
          }
        : undefined,
      views:
        isRouteSurfacePlugin || (!isTrustedSurfacePlugin && !isRightPanel)
          ? [{ id: manifest.id, path: `/plugins/${manifest.id}` }]
          : undefined,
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
      surfaces: manifest.contributes.surfaces,
      slots: manifest.contributes.slots,
      commands: manifest.contributes.commands,
      slashCommands: manifest.contributes.slashCommands,
      agentHooks: manifest.contributes.agentHooks,
      editorExtensions: manifest.contributes.editorExtensions,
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
