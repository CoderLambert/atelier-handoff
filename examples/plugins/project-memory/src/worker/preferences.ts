/**
 * @file 项目内低风险偏好建议。
 * @implementation 仅保留短句枚举与首个会话 ID；首次确认默认常驻，更新时不改变既有置顶与召回策略。
 * @updated 2027-01-01T00:31:00+08:00
 */
import type { MemoryItem } from './types';

// A closed vocabulary prevents quotes, credentials, and unrelated instructions becoming drafts.
const choices = [
  ['language', '回答语言', '默认用中文回答。', /^(?:请)?(?:使用|用)?中文(?:回复|回答|交流)$/u],
  ['language', '回答语言', '默认用英文回答。', /^(?:请)?(?:使用|用)?英[语文](?:回复|回答|交流)$/u],
  [
    'length',
    '回答篇幅',
    '默认简洁回答。',
    /^(?:请)?(?:回答|回复)?(?:简短|简洁|精简)(?:点|一些|一点|回答|回复)?$/u,
  ],
  [
    'length',
    '回答篇幅',
    '默认详细回答。',
    /^(?:请)?(?:回答|回复)?详细(?:点|一些|一点|回答|回复)?$/u,
  ],
  [
    'structure',
    '回答结构',
    '先给结论，再解释原因。',
    /^(?:请)?(?:回答时)?先(?:说|给|写)结论(?:,?再(?:解释|说明)(?:原因)?)?$/u,
  ],
  [
    'design',
    '开发流程',
    '复杂功能先给方案，再写代码。',
    /^(?:开发)?(?:复杂|新)?功能(?:时)?先(?:出|给|做|提供)(?:设计)?方案,?再(?:写代码|实现|开发)$/u,
  ],
  [
    'research',
    '技术选型',
    '开发新功能前优先调研成熟方案。',
    /^(?:开发|实现)?(?:新)?功能(?:之前|前|时)?,?(?:先|优先)调研(?:成熟的?|已有的?)?(?:开源)?方案(?:,?不要(?:一上来就)?(?:自己|重复)?造轮子)?$/u,
  ],
  [
    'language',
    'Response language',
    'Reply in English by default.',
    /^(?:please )?(?:reply|respond|answer) in english$/iu,
  ],
  [
    'language',
    'Response language',
    'Reply in Chinese by default.',
    /^(?:please )?(?:reply|respond|answer) in chinese$/iu,
  ],
  [
    'length',
    'Response length',
    'Keep replies concise.',
    /^(?:please )?(?:be concise|keep (?:your )?(?:answers|replies) (?:short|concise))$/iu,
  ],
  [
    'structure',
    'Response structure',
    'Start with the conclusion.',
    /^(?:please )?(?:start|lead) with the conclusion$/iu,
  ],
] as const;

function preference(text: string) {
  if (text.length > 120 || /[\r\n]/u.test(text)) return;
  const line = text
    .normalize('NFKC')
    .trim()
    .replace(/[。.!]$/u, '')
    .trim();
  const body = line.replace(
    /^(?:(?:请)?记住(?:了)?[,: ]*|以后(?:都)?[, ]*|今后[, ]*|默认|从现在开始[, ]*|remember(?: that)?[,: ]+|always |from now on[, ]+)+/iu,
    '',
  );
  const choice = choices.find(([, , , pattern]) => pattern.test(body));
  if (!choice) return;
  const [key, title, content] = choice;
  return { key, title, content, explicit: body !== line };
}

function matchesKey(item: MemoryItem, key: string) {
  return (
    item.id === `preference:${key}` ||
    (item.category === 'rule' &&
      choices.some(
        ([dimension, title, content]) =>
          dimension === key && title === item.title && content === item.content,
      ))
  );
}

// Explicit overrides only affect this prompt. Keep unrelated defaults and manual notes.
export function applicableMemories(items: readonly MemoryItem[], inputText: string) {
  const request = inputText.trim().normalize('NFKC');
  const once = request.replace(/^(?:这次|本次|本轮|这回|仅这次|this time)\s*[,，]?\s*/iu, '');
  const override = preference(once)?.key;
  const skipResearch =
    once !== request &&
    /^(?:请)?(?:不用|不必|不需要|不要|跳过|无需)(?:先)?调研(?:[,。!]|$)/u.test(once);
  const key = skipResearch ? 'research' : override;
  return key ? items.filter((item) => !matchesKey(item, key)) : items;
}

// The normal title-based upsert must not overwrite a confirmed preference.
export function guardPreferenceWrite(items: readonly MemoryItem[], id: string, title: string) {
  const reserved = choices.find(([, label]) => label.toLowerCase() === title.toLowerCase());
  if (
    id.startsWith('preference:') ||
    items.some(
      (item) =>
        (item.id.startsWith('preference:') && item.title.toLowerCase() === title.toLowerCase()) ||
        (reserved && matchesKey(item, reserved[0])),
    )
  ) {
    throw new Error('Edit this preference in Project Memory. / 请在项目记忆中编辑此偏好。');
  }
}

type Pending = { id: string; key: string; title: string; content: string; previous?: MemoryItem };
const seen = new Map<string, { sessionId: string; content: string }>();
const dismissed = new Set<string>();
let pending: Pending | undefined;

export function clearPreferences() {
  pending = undefined;
  seen.clear();
  dismissed.clear();
}

export function observePreference(input: Record<string, unknown>, items: readonly MemoryItem[]) {
  if (
    input.mode !== 'edit' ||
    typeof input.sessionId !== 'string' ||
    !input.sessionId.trim() ||
    typeof input.inputText !== 'string'
  )
    return false;
  const value = preference(input.inputText);
  if (!value) return false;
  const { key, title, content, explicit } = value;
  const related = items.filter((item) => matchesKey(item, key));
  if (related.length > 1) return false;
  const previous = related[0];
  const invalidate = pending?.key === key && pending.content !== content;
  if (invalidate) pending = undefined;
  if (
    previous?.content === content ||
    pending?.content === content ||
    (!explicit && dismissed.has(content))
  )
    return invalidate;
  const first = seen.get(key);
  if (!explicit && (first?.content !== content || first.sessionId === input.sessionId)) {
    seen.set(key, { sessionId: input.sessionId, content });
    return invalidate;
  }
  seen.delete(key);
  pending = { id: crypto.randomUUID(), key, title, content, previous };
  return true;
}

export function currentSuggestion(items: readonly MemoryItem[]) {
  if (!pending) return;
  const { id, key, title, content, previous } = pending;
  const related = items.filter((item) => matchesKey(item, key));
  if (related.length > 1 || related[0] !== previous) {
    pending = undefined;
    return;
  }
  return { id, title, content, previousContent: previous?.content };
}

export function requireSuggestion(id: unknown, items: readonly MemoryItem[]) {
  if (!pending || !currentSuggestion(items) || pending.id !== id)
    throw new Error('Preference suggestion expired. Refresh the list. / 建议已失效，请刷新列表。');
  return {
    id: pending.previous?.id ?? `preference:${pending.key}`,
    title: pending.title,
    content: pending.content,
    category: 'rule',
    pinned: pending.previous?.pinned ?? true,
    recall: pending.previous ? pending.previous.recall : { mode: 'always' },
  };
}

export function finishSuggestion(dismiss: boolean) {
  if (dismiss && pending) dismissed.add(pending.content);
  pending = undefined;
}
