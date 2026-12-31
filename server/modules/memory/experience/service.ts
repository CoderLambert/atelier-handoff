/**
 * @file 保存并复核项目内已验证的故障修复经验。
 * @implementation 完成事件后核实工具证据和环境；接受、读取与召回时复查，关闭或删除后拒绝迟到写入。
 * @updated 2027-01-01T01:56:00+08:00
 */
import { createHash } from 'node:crypto';
import { AppError, type Run, type RunEvent } from '#shared/types.js';
import {
  experienceActionSchema,
  experienceViewSchema,
  type ExperienceAction,
  type ExperienceState,
  type ExperienceView,
} from '#shared/memory/experience.js';
import type { Store } from '#server/store.js';
import { environmentVersion } from './environment.js';
import { verifiedRecovery } from './evidence.js';
import { recallAdvice } from './reuse.js';

type Entry = ExperienceState['entries'][number];
type Status = ExperienceView['entries'][number]['status'];
const lifetime = 90 * 86400000;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function stale(): never {
  throw new AppError('EXPERIENCE_STALE', '任务经验或验证依据已变化，请重新查看。', 409);
}
function eligible(run: Run) {
  return Boolean(
    run.projectId &&
    run.workspacePath &&
    !run.memoryDisabled &&
    !run.retryOf &&
    !run.sideChat &&
    !run.channelRouteRevision &&
    !run.purpose &&
    !run.scheduleMeta &&
    !run.literalInitialPrompt &&
    !run.agent &&
    !run.advisor,
  );
}

export function createExperienceService(
  store: Store,
  verify: (run: Run) => Promise<void>,
  now = Date.now,
) {
  const repo = store.repos.memoryExperience;
  let closed = false;
  const pending = new Set<string>();
  function load(project: string) {
    const result = repo.read(project);
    if (!result) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    return result;
  }
  function write(project: string, state: ExperienceState) {
    state.revision++;
    if (closed || !repo.write(project, state)) stale();
  }
  function original(project: string, id: string) {
    const run = store.get('runs', id);
    const session = store.get('sessions', run.sessionId);
    if (
      !eligible(run) ||
      run.status !== 'completed' ||
      run.error ||
      !run.endedAt ||
      !Number.isFinite(Date.parse(run.endedAt)) ||
      run.projectId !== project ||
      !run.workspacePath ||
      session.projectId !== project ||
      session.memoryDisabled ||
      session.fork ||
      session.origin ||
      session.status !== 'active' ||
      !store.get('projects', project).available
    )
      stale();
    return { ...run, workspacePath: run.workspacePath };
  }
  function proof(run: Run, item: Entry) {
    const tools = [item.failureId, item.repairId, item.verificationId].map((id) =>
      store.get('tools', id),
    );
    if (
      tools.some((tool) => tool.runId !== run.id || tool.sessionId !== run.sessionId) ||
      item.sessionId !== run.sessionId
    )
      stale();
    return hash([run.id, run.endedAt, run.workspacePath, tools]);
  }
  function intact(project: string, item: Entry) {
    const run = original(project, item.runId);
    if (proof(run, item) !== item.proof) stale();
    return run;
  }
  async function capture(id: string) {
    if (closed || pending.has(id) || pending.size >= 4) return;
    pending.add(id);
    try {
      const project = store.get('runs', id).projectId;
      if (!project) return;
      const state = load(project);
      const key = hash([project, id]);
      if (
        !state.enabled ||
        state.entries.some((e) => e.id === key) ||
        state.suppressed?.includes(key)
      )
        return;
      const run = original(project, id);
      if (!(Date.parse(run.createdAt) >= state.since)) return;
      const match = verifiedRecovery(store.repos.tools.listRecentByRun(id, 64));
      if (
        !match ||
        match.verifiedAt > now() ||
        match.verifiedAt < Date.parse(run.createdAt) ||
        match.verifiedAt > Date.parse(run.endedAt ?? '')
      )
        return;
      const item = {
        ...match,
        id: key,
        runId: id,
        sessionId: run.sessionId,
        confirmed: false,
        proof: '',
        environment: '',
      };
      item.proof = proof(run, item);
      await verify(run);
      item.environment = await environmentVersion(run.workspacePath, match.manager);
      await verify(run);
      if (closed) return;
      store.transaction(() => {
        const next = load(project);
        if (
          !next.enabled ||
          next.since !== state.since ||
          next.entries.some((e) => e.id === key) ||
          next.suppressed?.includes(key)
        )
          return;
        intact(project, item);
        if (next.entries.length === 64) {
          const removable = next.entries.findLastIndex((e) => !e.confirmed);
          if (removable < 0) return;
          next.entries.splice(removable, 1);
        }
        next.entries.unshift(item);
        write(project, next);
      });
    } catch {
      /* Optional reflection does not affect the completed task. */
    } finally {
      pending.delete(id);
    }
  }
  async function status(
    project: string,
    item: Entry,
    cache = new Map<string, Promise<string>>(),
  ): Promise<Status> {
    if (item.verifiedAt > now() || now() - item.verifiedAt >= lifetime) return 'expired';
    try {
      const run = intact(project, item);
      await verify(run);
      const key = JSON.stringify([run.workspacePath, item.manager]);
      let version = cache.get(key);
      if (!version) {
        version = environmentVersion(run.workspacePath, item.manager);
        cache.set(key, version);
      }
      if ((await version) !== item.environment) return 'changed';
      intact(project, item);
      return 'current';
    } catch {
      return 'missing';
    }
  }
  async function read(project: string): Promise<ExperienceView> {
    const state = load(project);
    const cache = new Map<string, Promise<string>>();
    const entries: ExperienceView['entries'] = [];
    for (const item of state.entries) {
      const { proof: _proof, environment: _environment, ...entry } = item;
      entries.push({ ...entry, status: await status(project, item, cache) });
    }
    if (state.revision !== load(project).revision) stale();
    return experienceViewSchema.parse({
      revision: state.revision,
      enabled: state.enabled,
      entries,
    });
  }
  async function apply(project: string, input: ExperienceAction) {
    const action = experienceActionSchema.parse(input);
    if (action.action === 'accept') {
      const item = load(project).entries.find((e) => e.id === action.id);
      if (!item || (await status(project, item)) !== 'current') stale();
    }
    store.transaction(() => {
      const state = load(project);
      if (!('id' in action)) {
        const enabled = action.action === 'enable';
        if (state.enabled === enabled) return;
        if (state.revision !== action.revision) stale();
        state.enabled = enabled;
        if (enabled) state.since = now();
      } else {
        const item = state.entries.find((e) => e.id === action.id);
        if (!item && state.suppressed?.includes(action.id) && action.action !== 'accept') return;
        if (!item) stale();
        if (item.confirmed && action.action === 'accept') return;
        if (action.revision !== state.revision) stale();
        if (action.action === 'accept') {
          intact(project, item);
          item.confirmed = true;
        } else {
          if (item.confirmed !== (action.action === 'forget')) stale();
          state.entries = state.entries.filter((e) => e !== item);
          state.suppressed = [action.id, ...(state.suppressed ?? [])].slice(0, 64);
        }
      }
      write(project, state);
    });
    return read(project);
  }
  function destination(run: Run) {
    const session = store.get('sessions', run.sessionId);
    return (
      session.projectId === run.projectId &&
      session.status === 'active' &&
      !session.memoryDisabled &&
      !session.fork &&
      !session.origin
    );
  }
  async function recall(run: Run, parent?: AbortSignal) {
    try {
      if (closed || !eligible(run) || !run.projectId || !run.workspacePath) return;
      const state = load(run.projectId);
      if (!state.enabled) return;
      const matches = state.entries
        .filter((item) => item.confirmed && recallAdvice(item, run.prompt))
        .slice(0, 3);
      if (!matches.length || !destination(run) || parent?.aborted) return;
      const deadline = AbortSignal.timeout(35);
      const signal = parent ? AbortSignal.any([deadline, parent]) : deadline;
      const attempt = async () => {
        await verify(run);
        const project = run.projectId;
        if (!project || !run.workspacePath) return;
        const cache = new Map<string, Promise<string>>();
        for (const match of matches) {
          signal.throwIfAborted();
          if ((await status(project, match, cache)) !== 'current') continue;
          signal.throwIfAborted();
          const key = JSON.stringify([run.workspacePath, match.manager]);
          const version = await (cache.get(key) ??
            environmentVersion(run.workspacePath, match.manager));
          if (version !== match.environment) continue;
          if (
            signal.aborted ||
            closed ||
            state.revision !== load(project).revision ||
            !destination(run)
          )
            return;
          intact(project, match);
          const body = recallAdvice(match, run.prompt);
          if (body) return { id: match.id, body };
        }
      };
      return await Promise.race([
        attempt(),
        new Promise<undefined>((resolve) => {
          signal.addEventListener('abort', () => resolve(undefined), { once: true });
        }),
      ]);
    } catch {
      return;
    }
  }
  function onEvent(event: RunEvent) {
    if (event.type === 'run.finished' && event.runId) {
      const id = event.runId;
      setImmediate(() => {
        void capture(id);
      });
    }
  }
  store.events.on('event', onEvent);
  return {
    apply,
    read,
    recall,
    capture,
    close() {
      closed = true;
      store.events.off('event', onEvent);
    },
  };
}
export type ExperienceService = ReturnType<typeof createExperienceService>;
