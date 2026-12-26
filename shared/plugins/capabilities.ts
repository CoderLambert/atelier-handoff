/**
 * @file 定义工作台插件统一声明式能力权限矩阵（Capability Registry）与 Fail-Closed 策略评估器。
 * @implementation 集中声明 Host SDK 能力所需的 grantedPermissions、项目作用域约束（active-only/explicit-allowed/none）与路径消毒标记，并提供统一执行安全策略常量（envAllowlist、aadPrefix、blockCloudMetadata）。
 * @updated 2026-12-26T01:19:00-06:00
 */
import type { ExternalPluginPermission } from './types.js';

export type ProjectScopePolicy = 'active-only' | 'explicit-allowed' | 'none';

export interface PluginCapabilityDescriptor {
  readonly id: string;
  readonly requiredPermissions: readonly ExternalPluginPermission[];
  readonly projectScope: ProjectScopePolicy;
  readonly sanitizePath?: boolean;
}

export interface PluginExecutionPolicy {
  readonly envAllowlist: readonly string[];
  readonly aadPrefix: 'atelier-plugin-cred-v1';
  readonly blockCloudMetadata: true;
}

export const DEFAULT_PLUGIN_EXECUTION_POLICY: Readonly<PluginExecutionPolicy> = Object.freeze({
  envAllowlist: Object.freeze([
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'SHELL',
    'TERM',
    'COLORTERM',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TMPDIR',
    'TEMP',
    'TMP',
  ]),
  aadPrefix: 'atelier-plugin-cred-v1',
  blockCloudMetadata: true,
});

export const PLUGIN_CAPABILITY_MATRIX = Object.freeze({
  'workbench.terminal.isAvailable': Object.freeze({
    id: 'workbench.terminal.isAvailable',
    requiredPermissions: Object.freeze(['terminal'] as const),
    projectScope: 'active-only',
  }),
  'workbench.terminal.runInTab': Object.freeze({
    id: 'workbench.terminal.runInTab',
    requiredPermissions: Object.freeze(['terminal'] as const),
    projectScope: 'active-only',
  }),
  'workbench.files.openPreview': Object.freeze({
    id: 'workbench.files.openPreview',
    requiredPermissions: Object.freeze(['workspace-fs:read'] as const),
    projectScope: 'active-only',
    sanitizePath: true,
  }),
  'workbench.files.readContent': Object.freeze({
    id: 'workbench.files.readContent',
    requiredPermissions: Object.freeze(['workspace-fs:read'] as const),
    projectScope: 'active-only',
    sanitizePath: true,
  }),
  'workbench.files.saveContent': Object.freeze({
    id: 'workbench.files.saveContent',
    requiredPermissions: Object.freeze(['workspace-fs:write'] as const),
    projectScope: 'active-only',
    sanitizePath: true,
  }),
  'workbench.files.getRawUrl': Object.freeze({
    id: 'workbench.files.getRawUrl',
    requiredPermissions: Object.freeze(['workspace-fs:read'] as const),
    projectScope: 'active-only',
    sanitizePath: true,
  }),
  'workbench.editorExtensions.read': Object.freeze({
    id: 'workbench.editorExtensions.read',
    requiredPermissions: Object.freeze(['workspace-fs:read'] as const),
    projectScope: 'active-only',
  }),
  'workbench.editorExtensions.write': Object.freeze({
    id: 'workbench.editorExtensions.write',
    requiredPermissions: Object.freeze(['workspace-fs:write'] as const),
    projectScope: 'active-only',
  }),
  'workbench.setEditorKeymapMode': Object.freeze({
    id: 'workbench.setEditorKeymapMode',
    requiredPermissions: Object.freeze(['workspace-fs:write'] as const),
    projectScope: 'none',
  }),
  'workbench.git.isAvailable': Object.freeze({
    id: 'workbench.git.isAvailable',
    requiredPermissions: Object.freeze(['git:read'] as const),
    projectScope: 'active-only',
  }),
  'workbench.git.openPanel': Object.freeze({
    id: 'workbench.git.openPanel',
    requiredPermissions: Object.freeze(['git:read'] as const),
    projectScope: 'active-only',
  }),
  'workbench.git.openDiff': Object.freeze({
    id: 'workbench.git.openDiff',
    requiredPermissions: Object.freeze(['git:read'] as const),
    projectScope: 'active-only',
    sanitizePath: true,
  }),
  'workbench.browser.isAvailable': Object.freeze({
    id: 'workbench.browser.isAvailable',
    requiredPermissions: Object.freeze(['network'] as const),
    projectScope: 'none',
  }),
  'workbench.browser.openUrl': Object.freeze({
    id: 'workbench.browser.openUrl',
    requiredPermissions: Object.freeze(['network'] as const),
    projectScope: 'none',
  }),
} satisfies Record<string, PluginCapabilityDescriptor>);

export type PluginCapabilityId = keyof typeof PLUGIN_CAPABILITY_MATRIX;

export interface PluginCapabilityEvaluationContext {
  readonly pluginId: string;
  readonly grantedPermissions: ReadonlySet<ExternalPluginPermission>;
  readonly activeProjectId: string | null;
  readonly requestedProjectId?: string | null;
  readonly allowedProjectIds?: ReadonlySet<string>;
}

export type PluginCapabilityEvaluationResult =
  | { readonly allowed: true; readonly descriptor: PluginCapabilityDescriptor }
  | {
      readonly allowed: false;
      readonly reason: 'permission-denied';
      readonly message: string;
    };

export function evaluatePluginCapability(
  capabilityId: string,
  context: PluginCapabilityEvaluationContext,
): PluginCapabilityEvaluationResult {
  const descriptor: PluginCapabilityDescriptor | undefined = Object.hasOwn(
    PLUGIN_CAPABILITY_MATRIX,
    capabilityId,
  )
    ? PLUGIN_CAPABILITY_MATRIX[capabilityId as PluginCapabilityId]
    : undefined;
  if (!descriptor) {
    return {
      allowed: false,
      reason: 'permission-denied',
      message: `Unknown plugin capability "${capabilityId}" is denied by default.`,
    };
  }

  for (const perm of descriptor.requiredPermissions) {
    if (!context.grantedPermissions.has(perm)) {
      return {
        allowed: false,
        reason: 'permission-denied',
        message: `Plugin "${context.pluginId}" does not hold the "${perm}" permission required for "${descriptor.id}".`,
      };
    }
  }

  const requested = context.requestedProjectId;
  if (descriptor.projectScope === 'active-only') {
    if (requested !== undefined && requested !== null && requested !== context.activeProjectId) {
      return {
        allowed: false,
        reason: 'permission-denied',
        message: `Plugin "${context.pluginId}" cannot access project "${requested}" outside active project scope for "${descriptor.id}".`,
      };
    }
  } else if (descriptor.projectScope === 'explicit-allowed') {
    if (
      requested !== undefined &&
      requested !== null &&
      requested !== context.activeProjectId &&
      !context.allowedProjectIds?.has(requested)
    ) {
      return {
        allowed: false,
        reason: 'permission-denied',
        message: `Plugin "${context.pluginId}" is not authorized for project "${requested}" on "${descriptor.id}".`,
      };
    }
  }

  return { allowed: true, descriptor };
}
