/**
 * @file 只读预览项目工作台中可选的通用偏好。
 * @implementation 复核指定插件的信任摘要和项目启用状态，旧条目只输出宿主能识别的目录 ID。
 * @updated 2027-01-01T01:20:00+08:00
 */
import { z } from 'zod';
import { projectMemoryPluginId } from '#shared/run/memory.js';
import type { PersonalPreview, PersonalChoice } from '#shared/memory/personal.js';
import type {
  PluginLifecycleService,
  ExternalPluginWorkerHost,
} from '#server/modules/plugins/index.js';
import { knownPreference } from './personal-catalog.js';

const projectItems = z.object({ items: z.array(z.object({ content: z.string() })).max(2000) });

export function previewChoices(raw: unknown): PersonalPreview {
  const choices = new Set<PersonalChoice>();
  for (const item of projectItems.parse(raw).items) {
    const choice = knownPreference(item.content);
    if (choice) choices.add(choice);
  }
  return { available: true, choices: [...choices] };
}

export function createProjectPreview(deps: {
  pluginLifecycle: PluginLifecycleService;
  externalPluginWorkerHost?: ExternalPluginWorkerHost;
}) {
  const { pluginLifecycle: lifecycle, externalPluginWorkerHost: host } = deps;
  return async (projectId: string, signal: AbortSignal): Promise<PersonalPreview> => {
    const approvedDigest = () => {
      const item = lifecycle.getInstalled(projectMemoryPluginId);
      if (
        !item?.packageDigest ||
        item.trustLevel !== 'trusted-host' ||
        item.trustedApprovedDigest !== item.packageDigest ||
        !item.grantedPermissions.includes('backend-worker') ||
        !lifecycle.readPreferences().allowTrustedHostPlugins ||
        !lifecycle.isEnabled(item.id, projectId)
      )
        return;
      return item.packageDigest;
    };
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
