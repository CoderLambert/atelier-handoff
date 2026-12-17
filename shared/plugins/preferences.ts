/**
 * @file 定义工作台插件启用偏好的 Zod Schema、增量合并函数、优先级裁决与环境可用性推导。
 * @implementation 支持全局开关、Tier 2 受信宿主总开关（默认关闭）与按项目覆写，优先级锁死为 !toggleable > trusted-host 总开关 > byProject > global > defaultEnabled。
 * @updated 2026-12-17T03:45:00-08:00
 */
import { z } from 'zod';
import type {
  PluginAvailabilityResult,
  PluginCapability,
  PluginEnvironmentSnapshot,
  PluginManifest,
} from './types.js';

export const WORKBENCH_PLUGINS_SETTINGS_KEY = 'workbench-plugins-v1';

export const pluginIdSchema = z
  .string()
  .min(3)
  .max(100)
  .regex(
    /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+$/u,
    'Plugin ID must be dot-qualified lowercase ASCII (e.g. atelier.git or community.todo-kanban).',
  );

export const pluginPreferencesSchema = z.looseObject({
  version: z.literal(1).default(1),
  allowTrustedHostPlugins: z.boolean().optional(),
  global: z.record(z.string(), z.boolean()).default({}),
  byProject: z.record(z.string(), z.record(z.string(), z.boolean())).default({}),
});

export type PluginPreferences = z.infer<typeof pluginPreferencesSchema>;

export const defaultPluginPreferences: PluginPreferences = {
  version: 1,
  allowTrustedHostPlugins: false,
  global: {},
  byProject: {},
};

export const pluginPreferencePatchSchema = z
  .strictObject({
    pluginId: pluginIdSchema,
    enabled: z.boolean().nullable(),
    projectId: z.string().min(1).max(120).optional(),
    confirm: z.boolean().optional(),
  })
  .refine((patch) => patch.projectId !== undefined || patch.enabled !== null, {
    message: 'Global plugin preference requires a boolean enabled value.',
    path: ['enabled'],
  });

export type PluginPreferencePatch = z.infer<typeof pluginPreferencePatchSchema>;

export const pluginTrustPolicyPatchSchema = z.strictObject({
  allowTrustedHostPlugins: z.boolean(),
  confirm: z.boolean().optional(),
});

export type PluginTrustPolicyPatch = z.infer<typeof pluginTrustPolicyPatchSchema>;

export const pluginSettingsPatchSchema = z.union([
  pluginPreferencePatchSchema,
  pluginTrustPolicyPatchSchema,
]);

export type PluginSettingsPatch = z.infer<typeof pluginSettingsPatchSchema>;

export function parsePluginPreferences(raw: unknown): PluginPreferences {
  const parsed = pluginPreferencesSchema.safeParse(raw);
  if (!parsed.success) {
    return { version: 1, allowTrustedHostPlugins: false, global: {}, byProject: {} };
  }
  return {
    version: 1,
    allowTrustedHostPlugins: parsed.data.allowTrustedHostPlugins === true,
    global: { ...parsed.data.global },
    byProject: Object.fromEntries(
      Object.entries(parsed.data.byProject).map(([projectId, overrides]) => [
        projectId,
        { ...overrides },
      ]),
    ),
  };
}

export function isPluginEnabled(
  manifest: Pick<PluginManifest, 'id' | 'toggleable' | 'defaultEnabled' | 'trustLevel'>,
  prefs?: PluginPreferences | null,
  projectId?: string | null,
): boolean {
  if (!manifest.toggleable) return true;
  if (manifest.trustLevel === 'trusted-host' && !prefs?.allowTrustedHostPlugins) {
    return false;
  }
  if (projectId) {
    const projectOverride = prefs?.byProject[projectId]?.[manifest.id];
    if (typeof projectOverride === 'boolean') return projectOverride;
  }
  const globalSetting = prefs?.global[manifest.id];
  if (typeof globalSetting === 'boolean') return globalSetting;
  return manifest.defaultEnabled;
}

export function applyPluginPreferencePatch(
  current: PluginPreferences,
  patch: PluginPreferencePatch,
): PluginPreferences {
  if (patch.projectId) {
    const nextByProject: Record<string, Record<string, boolean>> = {};
    for (const [pid, map] of Object.entries(current.byProject)) {
      nextByProject[pid] = { ...map };
    }
    const existing = { ...(nextByProject[patch.projectId] ?? {}) };
    if (patch.enabled === null) {
      delete existing[patch.pluginId];
    } else {
      existing[patch.pluginId] = patch.enabled;
    }
    if (Object.keys(existing).length > 0) {
      nextByProject[patch.projectId] = existing;
    } else {
      delete nextByProject[patch.projectId];
    }
    return {
      version: 1,
      allowTrustedHostPlugins: current.allowTrustedHostPlugins === true,
      global: { ...current.global },
      byProject: nextByProject,
    };
  }

  return {
    version: 1,
    allowTrustedHostPlugins: current.allowTrustedHostPlugins === true,
    global: {
      ...current.global,
      [patch.pluginId]: patch.enabled === true,
    },
    byProject: Object.fromEntries(
      Object.entries(current.byProject).map(([pid, map]) => [pid, { ...map }]),
    ),
  };
}

function hasCapability(env: PluginEnvironmentSnapshot, capability: PluginCapability): boolean {
  switch (capability) {
    case 'desktop-host':
      return env.isDesktopHost;
    case 'native-browser':
      return env.supportsNativeBrowser;
    case 'pty-terminal':
      return env.supportsPtyTerminal;
    case 'local-git':
      return env.supportsLocalGit;
    case 'side-chat':
      return env.supportsSideChat;
  }
}

export function resolvePluginAvailability(
  manifest: Pick<PluginManifest, 'requires' | 'degradedWithout'>,
  env: PluginEnvironmentSnapshot,
): PluginAvailabilityResult {
  for (const required of manifest.requires ?? []) {
    if (!hasCapability(env, required)) {
      return { availability: 'unavailable', missingCapability: required };
    }
  }
  for (const optionalCap of manifest.degradedWithout ?? []) {
    if (!hasCapability(env, optionalCap)) {
      return { availability: 'degraded', missingCapability: optionalCap };
    }
  }
  return { availability: 'available' };
}
