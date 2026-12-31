/**
 * @file 计算可确认的学习建议与反馈变更。
 * @implementation 按行为键归并有效证据，独立会话计票，保留项目覆盖关系并抑制被替换和遗忘的旧值。
 * @updated 2027-01-01T01:47:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  personalChoiceSchema,
  personalDimension,
  type PersonalChoice,
} from '#shared/memory/personal.js';
import type { LearningAction, LearningState, LearningView } from '#shared/memory/learning.js';

export const day = 86400000;
export const windowMs = 7 * day;
export function conflict(): never {
  throw new AppError('LEARNING_STALE', '项目学习已变化，请重新查看。', 409);
}
export function muted(state: LearningState, choice: PersonalChoice, time: number) {
  return state.ignored.some((item) => item.choice === choice && item.until > time);
}
export function candidates(state: LearningState, personal: PersonalChoice[], time: number) {
  const result: LearningView['candidates'] = [];
  if (!state.route) return result;
  for (const choice of personalChoiceSchema.options) {
    const same = (c: PersonalChoice) => personalDimension(c) === personalDimension(choice);
    const previous = state.choices.find(same) ?? personal.find(same);
    if (previous === choice || muted(state, choice, time)) continue;
    const matches = state.evidence
      .filter((e) => e.choice === choice && e.at + windowMs > time && e.at <= time)
      .sort((a, b) => b.at - a.at);
    const latest = matches[0];
    if (!latest) continue;
    const explicit = matches.find((e) => e.explicit);
    const different = matches.find((e) => e.session !== latest.session);
    const expiry = Math.max(explicit?.at ?? -1, different?.at ?? -1);
    if (expiry < 0) continue;
    result.push({
      choice,
      sessions: new Set(matches.map((e) => e.session)).size,
      explicit: Boolean(explicit),
      signal: (explicit ?? latest).signal,
      expiresAt: expiry + windowMs,
      ...(previous ? { conflict: previous } : {}),
    });
  }
  return result;
}

export function feedback(
  state: LearningState,
  action: LearningAction,
  view: LearningView,
  time: number,
) {
  const sameRevision = state.revision === action.revision;
  if (action.action === 'enable') {
    if (action.route !== view.route) conflict();
    if (action.route === state.route) return false;
    if (!sameRevision) conflict();
    state.route = action.route;
    state.since = time;
    state.evidence = [];
    return true;
  }
  if (action.action === 'disable') {
    if (!state.route) return false;
    if (!sameRevision) conflict();
    state.route = null;
    state.evidence = [];
    return true;
  }
  const { choice } = action;
  if (action.action === 'accept' && state.choices.includes(choice)) return false;
  if (
    (action.action === 'dismiss' || action.action === 'forget') &&
    muted(state, choice, time) &&
    !state.choices.includes(choice)
  )
    return false;
  if (
    action.action === 'correct' &&
    state.choices.includes(action.replacement) &&
    !state.choices.includes(choice)
  )
    return false;
  if (!sameRevision) conflict();
  if (action.action === 'accept' || action.action === 'dismiss') {
    const candidate = view.candidates.find((item) => item.choice === choice);
    if (!candidate || (action.action === 'accept' && candidate.conflict !== action.conflict))
      conflict();
  } else if (!state.choices.includes(choice)) conflict();
  const suppress = (value: PersonalChoice) => {
    state.ignored = state.ignored.filter((i) => i.choice !== value && i.until > time);
    state.ignored.push({ choice: value, until: time + 30 * day });
    state.evidence = state.evidence.filter((e) => e.choice !== value);
  };
  if (action.action === 'dismiss') {
    suppress(choice);
    return true;
  }
  if (action.action === 'forget' || action.action === 'correct') {
    state.choices = state.choices.filter((c) => c !== choice);
    suppress(choice);
  }
  if (action.action !== 'forget') {
    const next = action.action === 'correct' ? action.replacement : choice;
    const matches = (c: PersonalChoice) => personalDimension(c) === personalDimension(next);
    const previous = state.choices.find(matches);
    if (action.action === 'correct' && (previous || choice === next)) conflict();
    if (previous) suppress(previous);
    state.choices = [...state.choices.filter((c) => !matches(c)), next];
    state.evidence = state.evidence.filter((e) => !matches(e.choice));
    state.ignored = state.ignored.filter((i) => i.choice !== next);
  }
  state.version++;
  return true;
}
