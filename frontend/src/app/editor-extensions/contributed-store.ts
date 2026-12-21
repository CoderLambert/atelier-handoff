/**
 * @file 维护外部插件 contributes.editorExtensions 的宿主级响应式注册表。
 * @implementation 解耦插件加载时机（可能在 Monaco 打开前）与 MonacoExtensionHost 激活时机：plugin:* 贡献先通过 Zod 分级校验入库，编辑器绑定时自动热挂载，插件停用/卸载时精准摘除。
 * @updated 2026-12-21T07:26:00-08:00
 */
import {
  validatePluginEditorExtensions,
  type EditorExtensionTrustLevel,
  type ValidatedPluginEditorExtension,
} from '@shared/editor-extensions';

type ContributedExtensionsListener = (
  all: readonly ValidatedPluginEditorExtension[],
) => void;

const contributionsByPlugin = new Map<string, readonly ValidatedPluginEditorExtension[]>();
const listeners = new Set<ContributedExtensionsListener>();

function snapshotAll(): readonly ValidatedPluginEditorExtension[] {
  const result: ValidatedPluginEditorExtension[] = [];
  for (const list of contributionsByPlugin.values()) {
    result.push(...list);
  }
  return result;
}

function notifyListeners(): void {
  const current = snapshotAll();
  for (const listener of [...listeners]) {
    try {
      listener(current);
    } catch {
      // Isolate listener errors.
    }
  }
}

export function setPluginContributedExtensions(
  pluginId: string,
  trustLevel: EditorExtensionTrustLevel,
  rawContributions: unknown,
): void {
  if (!Array.isArray(rawContributions) || rawContributions.length === 0) {
    removePluginContributedExtensions(pluginId);
    return;
  }
  const { accepted, rejected } = validatePluginEditorExtensions(
    pluginId,
    trustLevel,
    rawContributions,
  );
  if (rejected.length > 0 && typeof console !== 'undefined') {
    console.warn(
      `[editor-extensions] Rejected ${rejected.length} contribution(s) from plugin "${pluginId}":`,
      rejected.map((item) => item.reason),
    );
  }
  if (accepted.length === 0) {
    removePluginContributedExtensions(pluginId);
    return;
  }
  contributionsByPlugin.set(pluginId, accepted);
  notifyListeners();
}

export function removePluginContributedExtensions(pluginId: string): void {
  if (!contributionsByPlugin.delete(pluginId)) return;
  notifyListeners();
}

export function getAllContributedEditorExtensions(): readonly ValidatedPluginEditorExtension[] {
  return snapshotAll();
}

export function subscribeContributedEditorExtensions(
  listener: ContributedExtensionsListener,
): () => void {
  listeners.add(listener);
  try {
    listener(snapshotAll());
  } catch {
    // Isolate listener errors on initial replay.
  }
  return () => {
    listeners.delete(listener);
  };
}
