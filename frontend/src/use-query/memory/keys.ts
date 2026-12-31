/**
 * @file 区分本机个人偏好和按需预览的项目缓存。
 * @implementation 以项目身份隔离开关与候选，避免在项目之间复用结果。
 * @updated 2027-01-01T01:20:00+08:00
 */
export const memoryKeys = {
  personal: (projectId: string) => ['memory', 'personal', projectId] as const,
  preview: (projectId: string) => ['memory', 'preview', projectId] as const,
};
