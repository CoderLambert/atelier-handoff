/**
 * @file 组织用户授权的后台偏好提炼与候选反馈。
 * @implementation 先按版本预留每日用量，单项目单请求，取消、项目切换授权、证据失效及并发写入均禁止迟到回填。
 * @updated 2027-01-01T01:48:00+08:00
 */
import { createHash } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  learningActionSchema,
  learningViewSchema,
  type LearningAction,
  type LearningState,
} from '#shared/memory/learning.js';
import type { PersonalChoice } from '#shared/memory/personal.js';
import type { Store } from '#server/store.js';
import { candidates, conflict, day, feedback, muted, windowMs } from './decisions.js';
import { classify, eligibleSignal } from './signals.js';
import type { ReviewModel } from '../review-model.js';

function digest(...values: string[]) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}
function route(model: ReviewModel | undefined) {
  return model ? digest(model.model, model.route) : null;
}
export type LearningSource = {
  text: string;
  session: string;
  created: number;
  current: () => boolean;
};
export function createMemoryLearning(
  repo: Store['repos']['memoryLearning'],
  personal: (id: string) => PersonalChoice[],
  resolve: () => ReviewModel | undefined,
  now = Date.now,
  timeoutMs = 8000,
  transaction: <T>(fn: () => T) => T = (fn) => fn(),
) {
  const active = new Map<string, AbortController>();
  let closed = false;
  function load(id: string) {
    const state = repo.read(id);
    if (!state) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    return state;
  }
  function save(id: string, state: LearningState) {
    state.revision++;
    if (!repo.write(id, state)) conflict();
  }
  function view(id: string, state: LearningState) {
    const time = now();
    const model = resolve();
    const key = route(model);
    const reauthorize = Boolean(state.route && key !== state.route);
    return learningViewSchema.parse({
      revision: state.revision,
      version: state.version,
      enabled: Boolean(state.route),
      model: model?.model ?? null,
      route: key,
      reauthorize,
      remaining: state.day < Math.floor(time / day) ? 4 : 4 - state.requests.length,
      choices: state.choices,
      candidates: reauthorize ? [] : candidates(state, personal(id), time),
    });
  }
  function apply(id: string, input: LearningAction) {
    const action = learningActionSchema.parse(input);
    const result = transaction(() => {
      const state = load(id);
      const current = view(id, state);
      if (!feedback(state, action, current, now())) return current;
      save(id, state);
      return view(id, state);
    });
    if (!result.enabled || action.action === 'enable') active.get(id)?.abort();
    return result;
  }
  async function observe(id: string, source: LearningSource, parent: AbortSignal) {
    if (closed || parent.aborted || active.has(id) || active.size >= 4) return;
    const controller = new AbortController();
    active.set(id, controller);
    try {
      if (!eligibleSignal(source.text) || !source.current()) return;
      const time = now();
      const model = resolve();
      if (!model) return;
      const authorization = route(model);
      const session = digest(id, source.session);
      const key = digest(session, source.text.normalize('NFKC').trim());
      const revision = transaction(() => {
        const state = load(id);
        if (
          !state.route ||
          state.route !== authorization ||
          !Number.isFinite(source.created) ||
          source.created < state.since ||
          source.created > time
        )
          return;
        const today = Math.floor(time / day);
        if (today < state.day) return;
        if (today > state.day) {
          state.requests = [];
          state.day = today;
        }
        if (
          state.requests.length >= 4 ||
          state.requests.includes(key) ||
          state.recent.some((item) => item.key === key && item.at + windowMs > time)
        )
          return;
        state.requests.push(key);
        state.recent = [
          ...state.recent.filter((item) => item.at + windowMs > time),
          { key, at: time },
        ].slice(-32);
        save(id, state);
        return state.revision;
      });
      if (!revision) return;
      const signal = AbortSignal.any([parent, controller.signal, AbortSignal.timeout(timeoutMs)]);
      signal.throwIfAborted();
      const found = await classify(model, source.text, signal);
      if (!found || signal.aborted || !source.current() || route(resolve()) !== authorization)
        return;
      transaction(() => {
        const state = load(id);
        if (
          state.revision !== revision ||
          state.route !== authorization ||
          muted(state, found.choice, now()) ||
          state.choices.includes(found.choice)
        )
          return;
        const valid = state.evidence.filter((e) => e.at + windowMs > now());
        const same = valid.find((e) => e.choice === found.choice && e.session === session);
        state.evidence = valid.filter((e) => e !== same);
        state.evidence.push(
          same?.explicit && !found.explicit ? same : { ...found, session, at: now() },
        );
        state.evidence = state.evidence.slice(-36);
        save(id, state);
      });
    } catch {
      // Optional learning must never interrupt the chat or report provider data.
    } finally {
      active.delete(id);
    }
  }
  return {
    read: (id: string) => view(id, load(id)),
    apply,
    observe,
    shutdown() {
      closed = true;
      for (const current of active.values()) current.abort();
    },
  };
}

export type MemoryLearning = ReturnType<typeof createMemoryLearning>;
