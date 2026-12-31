/**
 * @file 按用户明确请求检索可见的当前项目原消息。
 * @implementation 在索引分页、运行关联及敏感过滤后排序，邻文只取同一轮，跳转前复查原消息指纹和当前授权。
 * @updated 2027-01-01T02:25:00+08:00
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  historyQuerySchema,
  historySourceSchema,
  historyViewSchema,
  type HistoryQuery,
  type HistorySource,
  type HistoryView,
} from '#shared/memory/history.js';
import { resolveRunScope } from '#shared/run/scope.js';
import type { Message } from '#shared/types.js';
import {
  requireConsumerWorkspace,
  resolveAuthorizedMemberships,
} from '#server/infra/store/consumer-scope.js';
import type { Store } from '#server/store.js';
import { sensitiveText } from '../sensitive.js';
import { rankHistory } from './rank.js';

const time = z.iso.datetime({ offset: true });
function unavailable(): never {
  throw new AppError('MEMORY_SOURCE_UNAVAILABLE', '历史消息不存在或已失效。', 404);
}
function fingerprint(project: string, m: Message) {
  return createHash('sha256')
    .update(JSON.stringify([project, m.sessionId, m.runId, m.id, m.role, m.createdAt, m.text]))
    .digest('hex');
}
function unsafe(text: string) {
  return sensitiveText(text) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text);
}
function access(store: Store, project: string) {
  if (!store.get('projects', project).available) unavailable();
  const titles = new Map<string, string>();
  const runs = new Map<string, boolean>();
  function allowed(id: string) {
    if (titles.has(id)) return true;
    try {
      if (
        !id ||
        id.length > 160 ||
        !store.projectSessionRefs.has(project, id) ||
        store.repos.sessionDeletion.contains(id) ||
        store.sideChats.get(id)?.promoted === false ||
        store.repos.tickets.findSessionRef(id)
      )
        return false;
      const session = store.get('sessions', id);
      if (
        session.id !== id ||
        session.projectId !== project ||
        session.origin ||
        session.status !== 'active' ||
        session.creatingFork ||
        session.memoryDisabled
      )
        return false;
      const memberships = resolveAuthorizedMemberships(store, id);
      if (memberships.length !== 1 || memberships[0] !== project) return false;
      requireConsumerWorkspace(store, id, project);
      titles.set(id, unsafe(session.title) ? '' : session.title.slice(0, 180));
      return true;
    } catch {
      return false;
    }
  }
  function permitted(m: Message) {
    if (
      !allowed(m.sessionId) ||
      !m.id ||
      !m.runId ||
      m.id.length > 160 ||
      m.runId.length > 160 ||
      !time.safeParse(m.createdAt).success ||
      !m.text.trim() ||
      unsafe(m.text)
    )
      return false;
    const key = JSON.stringify([m.sessionId, m.runId]);
    const cached = runs.get(key);
    if (cached !== undefined) return cached;
    let valid = false;
    try {
      const run = store.get('runs', m.runId);
      const scope = resolveRunScope(run);
      valid = Boolean(
        run.sessionId === m.sessionId &&
        run.id === m.runId &&
        scope.kind === 'workspace' &&
        scope.projectId === project &&
        run.projectId === project &&
        !run.memoryDisabled &&
        !run.purpose &&
        !run.retryOf &&
        !run.channelRouteRevision &&
        !run.scheduleMeta &&
        !run.sideChat &&
        !run.literalInitialPrompt &&
        (run.status === 'completed' || (run.status === 'failed' && m.role === 'user')),
      );
      if (run.status === 'completed') runs.set(key, valid);
    } catch {
      return false;
    }
    return valid;
  }
  return { allowed, permitted, titles };
}
export function createHistoryRecall(store: Store) {
  const repo = store.repos.memoryHistory;
  function search(project: string, provided: HistoryQuery): HistoryView {
    const { query, cursor } = historyQuerySchema.parse(provided);
    if (unsafe(query) || !/[\p{L}\p{N}]/u.test(query))
      throw new AppError('MEMORY_HISTORY_QUERY', '请使用不含凭据的搜索词。', 400);
    const { allowed, permitted, titles } = access(store, project);
    const { messages, next, partial } = repo.page(project, cursor, allowed);
    const visible = messages.filter(permitted);
    const results = rankHistory(query, visible);
    const hits = results.slice(0, 12).map(({ message: m, kind, excerpt }) => {
      const same = visible
        .filter((x) => x.sessionId === m.sessionId && x.runId === m.runId)
        .reverse();
      const i = same.findIndex((x) => x.id === m.id);
      const context = [same[i - 1], same[i + 1]].flatMap((x) =>
        x && x.text !== m.text ? [{ role: x.role, excerpt: x.text.trim().slice(0, 220) }] : [],
      );
      return {
        messageId: m.id,
        sessionId: m.sessionId,
        runId: m.runId,
        fingerprint: fingerprint(project, m),
        title: titles.get(m.sessionId) ?? '',
        role: m.role,
        createdAt: m.createdAt,
        kind,
        excerpt,
        context,
      };
    });
    return historyViewSchema.parse({
      hits,
      next,
      partial: partial || messages.length !== visible.length || results.length > 12,
    });
  }
  function verify(project: string, provided: HistorySource) {
    const input = historySourceSchema.parse(provided);
    const { allowed, permitted } = access(store, project);
    if (!allowed(input.sessionId)) unavailable();
    const m = repo.source(project, input.sessionId, input.messageId);
    if (
      !m ||
      m.sessionId !== input.sessionId ||
      m.id !== input.messageId ||
      m.runId !== input.runId ||
      !permitted(m) ||
      fingerprint(project, m) !== input.fingerprint
    )
      unavailable();
    return { valid: true } as const;
  }
  return { search, verify };
}
