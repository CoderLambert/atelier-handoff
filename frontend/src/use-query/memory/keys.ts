/**
 * @file 区分知识整理、技能提炼、任务经验、项目学习、个人偏好与按需预览的项目缓存。
 * @implementation 以项目身份隔离开关与候选，规则复核按请求隔离以免缓存草稿正文。
 * @updated 2027-01-01T02:16:00+08:00
 */
const skillViews = ['memory', 'skills'] as const;
export const memoryKeys = {
  curator: (projectId: string) => ['memory', 'curator', projectId] as const,
  skillViews,
  skills: (projectId: string, locale: 'zh' | 'en') => [...skillViews, projectId, locale] as const,
  experience: (projectId: string) => ['memory', 'experience', projectId] as const,
  learning: (projectId: string) => ['memory', 'learning', projectId] as const,
  rulePreview: (projectId: string, sessionId: string | undefined, requestId: string) =>
    ['memory', 'rule-preview', projectId, sessionId, requestId] as const,
  personal: (projectId: string) => ['memory', 'personal', projectId] as const,
  preview: (projectId: string) => ['memory', 'preview', projectId] as const,
};
