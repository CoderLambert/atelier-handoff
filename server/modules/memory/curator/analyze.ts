/**
 * @file 对已授权的项目记忆、确认偏好和可用 Skill 进行只读整理。
 * @implementation 按召回范围比较受控偏好和保序词项，仅提示直接否定或互斥维度，截取原文前过滤敏感内容。
 * @updated 2027-01-01T02:41:00+08:00
 */
import { z } from 'zod';
import type { CuratorFinding } from '#shared/memory/curator.js';
import { personalDimension, type PersonalChoice } from '#shared/memory/personal.js';
import type { WorkflowSkill } from '#shared/memory/skill-evolution.js';
import { knownPreference, personalInstruction } from '#shared/memory/personal-catalog.js';
import { sensitiveText } from '../sensitive.js';

const limit = 128;
const maxFindings = 24;
const words = new Intl.Segmenter('zh', { granularity: 'word' });
const triggers = z.preprocess(
  (value) => (Array.isArray(value) && value.length > 8 ? undefined : value),
  z.array(z.string().trim().min(2).max(48)).min(1),
);
const memorySchema = z.object({
  id: z.string().min(1).max(256),
  title: z.string().max(140).pipe(z.string().trim().min(1)),
  content: z.string().max(2048).pipe(z.string().trim().min(1)),
  category: z.enum(['rule', 'note', 'command', 'adr', 'pitfall']),
  pinned: z.boolean(),
  recall: z
    .discriminatedUnion('mode', [
      z.strictObject({ mode: z.enum(['always', 'relevant', 'manual']) }),
      z.strictObject({ mode: z.literal('triggers'), terms: triggers }),
    ])
    .optional(),
});
type Memory = z.infer<typeof memorySchema>;

function unsafe(text: string) {
  return (
    /[\p{Cs}\p{Cf}\p{Cc}]/u.test(text.replace(/[\n\t\r]/gu, '')) ||
    sensitiveText(text) ||
    sensitiveText(text.normalize('NFKC'))
  );
}
function label(title: string, text: string) {
  const full = (title + ' · ' + text).replace(/\s+/gu, ' ').trim();
  if (full.length <= 240) return full;
  const prefix = full.slice(0, 239);
  return prefix.replace(/\p{Cs}$/u, '') + '…';
}
function normalized(text: string) {
  return text
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[。.!]$/u, '')
    .replace(/\s+/gu, ' ');
}

function preference(text: string): PersonalChoice | undefined {
  const known = knownPreference(text);
  if (known) return known;
  const clean = normalized(text).replace(/^(?:请|默认|please |always )/u, '');
  if (
    /^(?:(?:使用|用)?中文(?:回答|回复)|(?:answer|respond|reply) in chinese(?: by default)?)$/u.test(
      clean,
    )
  )
    return 'chinese';
  if (
    /^(?:(?:使用|用)?英[语文](?:回答|回复)|(?:answer|respond|reply) in english(?: by default)?)$/u.test(
      clean,
    )
  )
    return 'english';
  if (/^(?:简洁回答|回答简洁|keep (?:your )?(?:replies|answers) (?:short|concise))$/u.test(clean))
    return 'concise';
  if (/^(?:详细回答|回答详细|give detailed (?:replies|answers))$/u.test(clean)) return 'detailed';
}

// Preserve order, identifiers, numbers, operators and conditions. Only fold narrow wording variants.
const literal = /[\x60/\\]|--\w|\b\w+\.\w+\b/u;
function phrase(text: string) {
  if (literal.test(text)) return text;
  const value = normalized(text)
    .replace(/^(before|after) ([^,;.!?]{1,64}), (.+)$/u, '$3 $1 $2')
    .replace(/^(请|必须|务必|please |always |must )/u, '')
    .replace(/之前/gu, '前')
    .replace(/之后/gu, '后')
    .replace(/([前后]),?\s*请?/gu, '$1')
    .replace(/执行/gu, '运行')
    .replace(/全部/gu, '所有')
    .replace(/单元测试/gu, '单测');
  const terms: string[] = [];
  for (const { segment } of words.segment(value)) {
    if (!segment.trim() || segment === 'the') continue;
    terms.push(segment === 'execute' ? 'run' : segment);
  }
  return terms.join(' ');
}
function claim(text: string) {
  const value = normalized(text);
  const positive = value.replace(
    /^(?:禁止|严禁|不得|不要|请勿|切勿|never |do not |must not |don't )/u,
    '',
  );
  const negative = positive !== value;
  if (literal.test(text) || (negative && /^(?:always |never |总是|每次|必须)/u.test(positive)))
    return { choice: undefined, negative: false, key: 'literal:' + text };
  const choice = preference(negative ? positive : text);
  return { choice, negative, key: choice ? 'preference:' + choice : 'phrase:' + phrase(positive) };
}

function scope(item: Memory) {
  const recall = item.recall;
  if (recall?.mode === 'triggers')
    return JSON.stringify(recall.terms.map((t) => t.normalize('NFKC').toLowerCase()).sort());
  // Legacy pinned items map to always, other legacy items to relevant. Both can apply automatically.
  return recall?.mode === 'manual' ? 'manual' : 'automatic';
}

function relation(left: ReturnType<typeof claim>, right: ReturnType<typeof claim>, rule: boolean) {
  if (left.key === right.key) {
    if (left.negative === right.negative) return 'merge';
    if (rule) return 'conflict';
  }
  if (
    rule &&
    !left.negative &&
    !right.negative &&
    left.choice &&
    right.choice &&
    personalDimension(left.choice) === personalDimension(right.choice)
  )
    return 'conflict';
}

function readItems(raw: unknown): readonly unknown[] | undefined {
  if (raw === undefined) return [];
  if (raw && typeof raw === 'object' && 'items' in raw && Array.isArray(raw.items))
    return raw.items;
  return undefined;
}

export function analyzeKnowledge(
  raw: unknown,
  skills: readonly WorkflowSkill[],
  choices: readonly PersonalChoice[],
): { findings: CuratorFinding[]; partial: boolean } {
  const items = readItems(raw);
  let partial = !items || items.length > limit || skills.length > limit;
  const buckets: Record<CuratorFinding['kind'], CuratorFinding[]> = {
    conflict: [],
    duplicate: [],
    merge: [],
  };
  function add(kind: CuratorFinding['kind'], left: string, right: string, pinned: boolean) {
    if (buckets[kind].length >= maxFindings) {
      partial = true;
      return;
    }
    buckets[kind].push({ kind, left, right, pinned });
  }
  const memories = [];
  const seen = new Set<string>();
  let remaining = 64 * 1024;
  for (const rawItem of items?.slice(0, limit) ?? []) {
    const item = memorySchema.safeParse(rawItem).data;
    if (
      !item ||
      seen.has(item.id) ||
      (remaining -= item.content.length + item.title.length) < 0 ||
      unsafe(item.title) ||
      unsafe(item.content) ||
      (item.recall?.mode === 'triggers' && item.recall.terms.some(unsafe))
    ) {
      partial = true;
      continue;
    }
    seen.add(item.id);
    const rule = item.category === 'rule' && item.recall?.mode !== 'manual';
    const current = {
      scope: scope(item),
      category: item.category,
      pinned: item.pinned,
      label: label(item.title, item.content),
      claim:
        rule || item.category === 'note'
          ? claim(item.content)
          : { key: item.content, negative: false, choice: undefined },
    };
    const emitted = new Set<CuratorFinding['kind']>();
    for (const prev of memories) {
      if (prev.scope !== current.scope || prev.category !== current.category) continue;
      const kind = relation(prev.claim, current.claim, rule);
      if (kind && !emitted.has(kind)) {
        add(kind, prev.label, current.label, prev.pinned || item.pinned);
        emitted.add(kind);
      }
    }
    memories.push(current);
    if (rule && current.scope === 'automatic' && current.claim.choice) {
      const english = !/\p{Script=Han}/u.test(item.content);
      for (const choice of choices) {
        const kind = relation(
          current.claim,
          { choice, negative: false, key: 'preference:' + choice },
          true,
        );
        if (kind)
          add(
            kind,
            current.label,
            label(english ? 'Project learning' : '项目学习', personalInstruction(choice, english)),
            item.pinned,
          );
      }
    }
  }
  const catalog: { name: string; key: string; label: string }[] = [];
  const skillIds = new Set<string>();
  for (const skill of skills.slice(0, limit)) {
    if (!skill.available || skillIds.has(skill.id)) continue;
    skillIds.add(skill.id);
    if (
      skill.name.length > 160 ||
      skill.description.length > 500 ||
      unsafe(skill.name) ||
      unsafe(skill.description)
    ) {
      partial = true;
      continue;
    }
    const name = normalized(skill.name);
    const key = phrase(skill.description);
    const snippet = label(skill.source + ' · ' + skill.name, skill.description);
    const previous = catalog.find(
      (other) => other.name === name || (key.length >= 12 && other.key === key),
    );
    if (previous) add('duplicate', previous.label, snippet, false);
    catalog.push({ name, key, label: snippet });
  }
  // A large duplicate cluster must not hide all findings of a different kind.
  const findings: CuratorFinding[] = [];
  for (let i = 0; i < maxFindings; i++) {
    for (const bucket of [buckets.conflict, buckets.duplicate, buckets.merge]) {
      const finding = bucket[i];
      if (!finding) continue;
      if (findings.length === maxFindings) return { findings, partial: true };
      findings.push(finding);
    }
  }
  return { findings, partial };
}
