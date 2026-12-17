/**
 * @file 定义服务端插件模块仓储端口、外部插件落盘记录、停用门禁钩子与对称服务端插件注册接口。
 * @implementation 解耦 Drizzle ORM 实现细节，使领域协调器、通用存储服务与外部插件安装器通过纯类型端口交互。
 * @updated 2026-12-17T03:55:00-08:00
 */
import type {
  InstalledExternalPlugin,
  PluginManifest,
  PluginPreferencePatch,
  PluginPreferences,
  PluginStorageItem,
  PluginTrustPolicyPatch,
} from '#shared/plugins/index.js';

export interface InstalledExternalPluginRecord extends InstalledExternalPlugin {
  installDir: string;
}

export interface PluginStorageRow {
  pluginId: string;
  scopeKey: string;
  itemKey: string;
  valueJson: string;
  updatedAt: string;
}

export interface PluginLifecycleRepositoryPort {
  readPreferences(): PluginPreferences;
  savePreferences(preferences: PluginPreferences): PluginPreferences;
  listInstalled(): InstalledExternalPlugin[];
  getInstalled(id: string): InstalledExternalPlugin | undefined;
  getInstalledRecord?(id: string): InstalledExternalPluginRecord | undefined;
}

export interface PluginsRepositoryPort extends PluginLifecycleRepositoryPort {
  getInstalledRecord(id: string): InstalledExternalPluginRecord | undefined;
  upsertInstalled(record: InstalledExternalPluginRecord): InstalledExternalPluginRecord;
  deleteInstalled(id: string): boolean;
  listStorage(pluginId: string, scopeKey: string, prefix?: string): PluginStorageRow[];
  getStorageItem(pluginId: string, scopeKey: string, itemKey: string): PluginStorageRow | undefined;
  countStorageItems(pluginId: string, scopeKey: string): number;
  putStorageItem(row: PluginStorageRow): PluginStorageRow;
  deleteStorageItem(pluginId: string, scopeKey: string, itemKey: string): boolean;
  clearPluginStorage(pluginId: string): number;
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

export interface PluginTrustPolicyUpdateResult {
  preferences: PluginPreferences;
  allowTrustedHostPlugins: boolean;
  killSwitchTriggered: boolean;
  disabledTrustedPlugins: string[];
}

export interface PluginLifecycleService {
  readPreferences(): PluginPreferences;
  listInstalled(): InstalledExternalPlugin[];
  getInstalled(pluginId: string): InstalledExternalPlugin | undefined;
  getInstalledRecord(pluginId: string): InstalledExternalPluginRecord | undefined;
  allManifests(): PluginManifest[];
  findManifest(pluginId: string): PluginManifest | undefined;
  isEnabled(pluginId: string, projectId?: string | null): boolean;
  registerHooks(pluginId: string, hooks: PluginLifecycleHooks): () => void;
  registerTrustedHostKillSwitch(handler: () => Promise<void> | void): () => void;
  assertCanDisable(
    pluginId: string,
    options?: { projectId?: string; confirm?: boolean },
  ): Promise<void>;
  notifyPluginDisabled(pluginId: string, projectId?: string): Promise<void>;
  updatePreference(patch: PluginPreferencePatch): Promise<PluginPreferenceUpdateResult>;
  updateTrustPolicy(patch: PluginTrustPolicyPatch): Promise<PluginTrustPolicyUpdateResult>;
}

export interface PluginStorageService {
  list(pluginId: string, scope: string, prefix?: string): PluginStorageItem[];
  get(pluginId: string, scope: string, key: string): PluginStorageItem | undefined;
  put(pluginId: string, scope: string, key: string, value: unknown): PluginStorageItem;
  remove(pluginId: string, scope: string, key: string): { deleted: boolean };
}
