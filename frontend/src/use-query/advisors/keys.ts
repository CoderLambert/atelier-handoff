/**
 * @file 专家顾问目录 TanStack Query 缓存键定义。
 * @implementation 按 projectId 或 workspaceFree 作用域隔离目录缓存，避免跨项目串味。
 * @updated 2026-12-11T04:43:00-08:00
 */
export type AdvisorCatalogQueryScope =
  | { workspaceFree: true; projectId?: undefined }
  | { workspaceFree?: false; projectId: string };

export const advisorKeys = {
  all: ['advisors'] as const,
  catalog: (scope: AdvisorCatalogQueryScope) =>
    scope.workspaceFree
      ? (['advisors', 'catalog', 'workspace-free'] as const)
      : (['advisors', 'catalog', 'project', scope.projectId] as const),
};
