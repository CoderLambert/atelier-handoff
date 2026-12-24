/**
 * @file 定义本地终端 profile 的共享契约与默认偏好解析辅助函数。
 * @implementation 限制 profileId 仅允许安全小写标识，区分 shell 与终端复用器两类 profile，供前后端与测试共用。
 * @updated 2026-12-24T17:35:00+08:00
 */
import { z } from 'zod';

export const TERMINAL_DEFAULT_PROFILE_STORAGE_KEY = 'atelier:terminal:default-profile-v1';

export const terminalProfileIdSchema = z
  .string()
  .regex(/^[a-z0-9-]+$/u)
  .min(1)
  .max(40);

export const terminalProfileKindSchema = z.enum(['shell', 'multiplexer']);
export type TerminalProfileKind = z.infer<typeof terminalProfileKindSchema>;

export const terminalProfileSchema = z.strictObject({
  id: terminalProfileIdSchema,
  label: z.string().min(1).max(64),
  shellName: z.string().min(1).max(64),
  kind: terminalProfileKindSchema,
  isDefault: z.boolean(),
});
export type TerminalProfile = z.infer<typeof terminalProfileSchema>;

export function resolvePreferredTerminalProfileId(
  profiles: readonly TerminalProfile[],
  storedProfileId?: string | null,
): string | undefined {
  if (profiles.length === 0) return undefined;
  const normalized = storedProfileId?.trim();
  if (normalized && profiles.some((profile) => profile.id === normalized)) {
    return normalized;
  }
  return profiles.find((profile) => profile.isDefault)?.id ?? profiles[0]?.id;
}
