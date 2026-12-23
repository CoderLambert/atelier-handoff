/**
 * @file 通用项目级隔离状态分桶 Store（按 projectId / global 隔离并在插件卸载时确定性释放）。
 * @implementation 供 Code Explorer IDE 的问题/引用面板与工作区搜索面板复用，避免跨项目切换时状态串台或误清目标项目缓存。
 * @updated 2026-12-22T07:18:00-08:00
 */
export function scopeKey(projectId: string | null): string {
  return projectId ? `project:${projectId}` : 'global';
}

export type ProjectScopeListener<T> = (changedScope: string, next: T) => void;

export class ProjectScopedStore<T> {
  private readonly byScope = new Map<string, T>();
  private readonly listeners = new Set<ProjectScopeListener<T>>();
  private readonly initialValue: T;

  constructor(initialValue: T) {
    this.initialValue = initialValue;
  }

  get(projectId: string | null): T {
    return this.byScope.get(scopeKey(projectId)) ?? this.initialValue;
  }

  update(projectId: string | null, updater: (prev: T) => T): T {
    const scope = scopeKey(projectId);
    const prev = this.byScope.get(scope) ?? this.initialValue;
    const next = updater(prev);
    if (next === prev) return prev;
    this.byScope.set(scope, next);
    for (const listener of [...this.listeners]) {
      listener(scope, next);
    }
    return next;
  }

  subscribe(listener: ProjectScopeListener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  clear(): void {
    this.byScope.clear();
    this.listeners.clear();
  }
}
