/**
 * @file 提供会话工作区授权与列表可见性的可插拔消费方注册机制。
 * @implementation 将项目引用与侧聊收口为默认 Provider，允许工单等新消费方独立声明工作区授权与默认隐藏会话，避免侵入核心运行与路由逻辑。授权读取可使用不含继承正文的会话投影。
 * @updated 2027-01-01T13:07:00+08:00
 */
import type { Store } from '#server/store.js';

export type ConsumerScopeStore = Pick<Store, 'get' | 'repos' | 'sideChats' | 'gitWorktrees'> & {
  scopeSession?: (id: string) => { id: string; projectId: string | null; creatingFork?: boolean };
};
export type SessionVisibilityStore = Pick<Store, 'sideChats' | 'repos'>;

export interface SessionScopeProvider {
  readonly name: string;
  /** 返回当前消费方为该会话授权的项目编号集合；返回空数组表示此消费方未认领该会话。 */
  listAuthorizedProjects(store: ConsumerScopeStore, sessionId: string): readonly string[];
  /** 可选：返回此消费方希望在默认项目会话树和独立对话列表中隐藏的会话编号。 */
  listHiddenSessionIds?(store: SessionVisibilityStore): readonly string[];
}

export const sideChatScopeProvider: SessionScopeProvider = {
  name: 'side_chat',
  listAuthorizedProjects(store, sessionId) {
    const side = store.sideChats.get(sessionId);
    if (!side || side.promoted) return [];
    const parent =
      store.scopeSession?.(side.parentSessionId) ?? store.get('sessions', side.parentSessionId);
    if (
      parent.creatingFork ||
      store.sideChats.get(parent.id)?.promoted === false ||
      !store.repos.projectSessionRefs.has(side.projectId, parent.id)
    ) {
      return [];
    }
    return [side.projectId];
  },
  listHiddenSessionIds(store) {
    return store.sideChats.listHiddenSessionIds();
  },
};

export const projectSessionRefsScopeProvider: SessionScopeProvider = {
  name: 'project_session_refs',
  listAuthorizedProjects(store, sessionId) {
    const side = store.sideChats.get(sessionId);
    if (side && !side.promoted) return [];
    return store.repos.projectSessionRefs.listProjectIdsBySession(sessionId);
  },
};

const defaultScopeProviders: readonly SessionScopeProvider[] = [
  sideChatScopeProvider,
  projectSessionRefsScopeProvider,
];

const registeredScopeProviders: SessionScopeProvider[] = [...defaultScopeProviders];
const providerRefCounts = new Map<string, number>();

export function registerSessionScopeProvider(provider: SessionScopeProvider): () => void {
  const count = providerRefCounts.get(provider.name) ?? 0;
  providerRefCounts.set(provider.name, count + 1);
  const existingIndex = registeredScopeProviders.findIndex((item) => item.name === provider.name);
  if (existingIndex >= 0) {
    registeredScopeProviders[existingIndex] = provider;
  } else {
    registeredScopeProviders.push(provider);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (providerRefCounts.get(provider.name) ?? 1) - 1;
    if (next > 0) {
      providerRefCounts.set(provider.name, next);
      return;
    }
    providerRefCounts.delete(provider.name);
    const idx = registeredScopeProviders.findIndex((item) => item.name === provider.name);
    if (idx >= 0) registeredScopeProviders.splice(idx, 1);
  };
}

export function activeSessionScopeProviders(): readonly SessionScopeProvider[] {
  return registeredScopeProviders;
}

export function resolveAuthorizedMemberships(
  store: ConsumerScopeStore,
  sessionId: string,
  providers: readonly SessionScopeProvider[] = registeredScopeProviders,
): string[] {
  const seen = new Set<string>();
  const memberships: string[] = [];
  for (const provider of providers) {
    for (const projectId of provider.listAuthorizedProjects(store, sessionId)) {
      if (!seen.has(projectId)) {
        seen.add(projectId);
        memberships.push(projectId);
      }
    }
  }
  return memberships;
}

export function listHiddenSessionIds(
  store: SessionVisibilityStore,
  providers: readonly SessionScopeProvider[] = registeredScopeProviders,
): Set<string> {
  const hidden = new Set<string>();
  for (const provider of providers) {
    if (!provider.listHiddenSessionIds) continue;
    for (const sessionId of provider.listHiddenSessionIds(store)) {
      hidden.add(sessionId);
    }
  }
  return hidden;
}
