/**
 * @file 定义服务端插件模块仓储端口、停用门禁钩子与对称服务端插件注册接口。
 * @implementation 解耦 Drizzle ORM 实现细节，使领域协调器与内置/外部模块通过纯类型端口交互。
 * @updated 2026-12-17T15:10:00+08:00
 */
import type {
  InstalledExternalPlugin,
  PluginManifest,
  PluginPreferencePatch,
  PluginPreferences,
} from '#shared/plugins/index.js';

export interface PluginsRepositoryPort {
  readPreferences(): PluginPreferences;
  savePreferences(preferences: PluginPreferences): PluginPreferences;
  listInstalled(): InstalledExternalPlugin[];
  getInstalled(id: string): InstalledExternalPlugin | undefined;
}

export type PluginDisableCheckResult =
  | { allowed: true }
  | {
      allowed: false;
      code: 'CONFIRMATION_REQUIRED' | 'PLUGIN_BUSY';
      message: string;
      activeCount?: number;
    };

export interface PluginDisableContext {
  projectId?: string;
  nextPreferences: PluginPreferences;
  shouldAffectProject(projectId: string): boolean;
}

export interface PluginLifecycleHooks {
  checkDisable?(
    input: PluginDisableContext & { confirm?: boolean },
  ): Promise<PluginDisableCheckResult> | PluginDisableCheckResult;
  onPreferenceChanged?(input: {
    projectId?: string;
    nextPreferences: PluginPreferences;
  }): Promise<void> | void;
  onDisabled?(input: PluginDisableContext): Promise<void> | void;
}

export interface PluginPreferenceUpdateResult {
  preferences: PluginPreferences;
  pluginId: string;
  enabled: boolean | null;
  projectId: string | null;
}

export interface PluginLifecycleService {
  readPreferences(): PluginPreferences;
  listInstalled(): InstalledExternalPlugin[];
  getInstalled(pluginId: string): InstalledExternalPlugin | undefined;
  allManifests(): PluginManifest[];
  findManifest(pluginId: string): PluginManifest | undefined;
  isEnabled(pluginId: string, projectId?: string | null): boolean;
  registerHooks(pluginId: string, hooks: PluginLifecycleHooks): () => void;
  updatePreference(patch: PluginPreferencePatch): Promise<PluginPreferenceUpdateResult>;
}
