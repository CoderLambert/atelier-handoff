/**
 * @file 区分技能提炼、任务经验、项目学习、个人偏好与按需预览的项目缓存。
 * @implementation 以项目身份隔离开关与候选，规则复核按请求隔离以免缓存草稿正文。
 * @updated 2027-01-01T02:05:00+08:00
 */
export const memoryKeys = {
  skills: (projectId: string, locale: 'zh' | 'en') =>
    ['memory', 'skills', projectId, locale] as const,
  experience: (projectId: string) => ['memory', 'experience', projectId] as const,
  learning: (projectId: string) => ['memory', 'learning', projectId] as const,
  rulePreview: (projectId: string, sessionId: string | undefined, requestId: string) =>
    ['memory', 'rule-preview', projectId, sessionId, requestId] as const,
  personal: (projectId: string) => ['memory', 'personal', projectId] as const,
  preview: (projectId: string) => ['memory', 'preview', projectId] as const,
};
