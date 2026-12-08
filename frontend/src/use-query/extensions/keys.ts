/**
 * @file 定义应用级 Skill、项目扩展与 GitHub 连接的接口地址和缓存键。
 * @implementation 按显式范围区分应用库和项目目录，同时维护补全目录、公开预览、市场搜索及工具绑定缓存键。
 * @updated 2026-11-30T02:49:00+08:00
 */
import type { PublicPreviewInput } from '@shared/extensions/public-extensions';

export type ExtensionScope = { type: 'project'; projectId: string } | { type: 'global' };
export const globalSkillScope = { type: 'global' } as const satisfies ExtensionScope;

type ExtensionTarget = ExtensionScope | string;

const all = (target: ExtensionTarget) => {
  if (typeof target === 'string') return ['extensions', target] as const;
  return target.type === 'global'
    ? (['global-skills'] as const)
    : (['extensions', target.projectId] as const);
};

export function endpoint(target: ExtensionTarget, suffix?: string) {
  const base =
    typeof target !== 'string' && target.type === 'global'
      ? '/api/skills'
      : `/api/projects/${encodeURIComponent(typeof target === 'string' ? target : target.projectId)}/extensions`;
  return `${base}${suffix ? `/${suffix}` : ''}`;
}

export const extensionKeys = {
  all,
  list: (target: ExtensionTarget) => [...all(target), 'list'] as const,
  mutations: (target: ExtensionTarget) => [...all(target), 'mutation'] as const,
  publicPreview: (scope: ExtensionScope, input: PublicPreviewInput) =>
    [...all(scope), 'public-preview', input] as const,
  skillHubSearch: (scope: ExtensionScope, query: string) =>
    [...all(scope), 'skillhub-search', query] as const,
  toolBindings: (projectId: string, skillId: string) =>
    ['extensions', projectId, 'tool-bindings', skillId] as const,
  mcpDiscover: (projectId: string) => ['extensions', projectId, 'mcp-discover'] as const,
};

export const extensionPickerKeys = {
  all: ['extension-picker'] as const,
  list: (projectId: string) => [...extensionPickerKeys.all, projectId] as const,
};

export const githubConnection = {
  key: ['github-public-connection'] as const,
  endpoint: '/api/extensions/github-connection',
};
