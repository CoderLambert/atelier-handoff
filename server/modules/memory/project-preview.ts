/**
 * @file 为只读项目记忆预览及规则顾问提供插件授权检查。
 * @implementation 复核指定插件的信任摘要和项目启用状态，旧条目只输出宿主能识别的目录 ID。
 * @updated 2027-01-01T02:41:00+08:00
 */
import { z } from 'zod';
import { projectMemoryPluginId } from '#shared/run/memory.js';
import type { PersonalPreview, PersonalChoice } from '#shared/memory/personal.js';
import type {
  PluginLifecycleService,
  ExternalPluginWorkerHost,
} from '#server/modules/plugins/index.js';
import { knownPreference } from '#shared/memory/personal-catalog.js';

const projectItems = z.object({ items: z.array(z.object({ content: z.string() })).max(2000) });

export function previewChoices(raw: unknown): PersonalPreview {
  const choices = new Set<PersonalChoice>();
  for (const item of projectItems.parse(raw).items) {
    const choice = knownPreference(item.content);
    if (choice) choices.add(choice);
  }
  return { available: true, choices: [...choices] };
}

type Installed = NonNullable<ReturnType<PluginLifecycleService['getInstalled']>>;
type Preferences = ReturnType<PluginLifecycleService['readPreferences']>;

export function approvedProjectMemoryDigest(
  lifecycle: {
    getInstalled(
      id: string,
    ):
      | Pick<
          Installed,
          'id' | 'packageDigest' | 'trustLevel' | 'trustedApprovedDigest' | 'grantedPermissions'
        >
      | undefined;
    readPreferences(): Pick<Preferences, 'allowTrustedHostPlugins'>;
    isEnabled: PluginLifecycleService['isEnabled'];
  },
  projectId: string,
) {
  const item = lifecycle.getInstalled(projectMemoryPluginId);
  if (
    !item?.packageDigest ||
    item.id !== projectMemoryPluginId ||
    item.trustLevel !== 'trusted-host' ||
    item.trustedApprovedDigest !== item.packageDigest ||
    !item.grantedPermissions.includes('backend-worker') ||
    !lifecycle.readPreferences().allowTrustedHostPlugins ||
    !lifecycle.isEnabled(projectMemoryPluginId, projectId)
  )
    return;
  return item.packageDigest;
}

export function createProjectPreview(deps: {
  pluginLifecycle: PluginLifecycleService;
  externalPluginWorkerHost?: ExternalPluginWorkerHost;
}) {
  const { pluginLifecycle: lifecycle, externalPluginWorkerHost: host } = deps;
  return async (projectId: string, signal: AbortSignal): Promise<PersonalPreview> => {
    const approvedDigest = () => approvedProjectMemoryDigest(lifecycle, projectId);
    const expectedDigest = approvedDigest();
    const unavailable = { available: false, choices: [] };
    if (!host || !expectedDigest || signal.aborted) return unavailable;
    const raw = await host.call(
      projectMemoryPluginId,
      'memory.list',
      {},
      { projectId, expectedDigest, timeoutMs: 2500, signal },
    );
    if (signal.aborted || expectedDigest !== approvedDigest()) return unavailable;
    return previewChoices(raw);
  };
}
