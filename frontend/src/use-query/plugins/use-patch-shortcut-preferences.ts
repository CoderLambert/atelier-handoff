/**
 * @file 更新工作台快捷键与编辑器键位模式偏好接口。
 * @implementation 将 PATCH /api/settings/shortcuts 请求封装在 use-query/plugins 边界内，供插件宿主 SDK 乐观更新后持久化使用。
 * @updated 2026-12-24T16:25:00+08:00
 */
import { shortcutPreferencesSchema, type ShortcutPreferences } from '@shared/shortcuts';
import { api } from '@/api/client';

export async function patchShortcutPreferences(
  body: ShortcutPreferences,
): Promise<ShortcutPreferences> {
  return api('/api/settings/shortcuts', {
    method: 'PATCH',
    body,
    schema: shortcutPreferencesSchema,
  });
}
