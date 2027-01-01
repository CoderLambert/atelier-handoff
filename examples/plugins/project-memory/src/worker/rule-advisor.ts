/**
 * @file 对照项目记忆、规则和本地 Skill 的只读证据排序。
 * @implementation 有界词项匹配要求短标识符按整词命中，仅提示可能的关系；保留路径与行号，排除自身、代码块与敏感片段。
 * @updated 2027-01-01T01:36:00+08:00
 */
import {
  ruleAdviceSchema,
  ruleDraftSchema,
  sensitiveText,
  type RuleMatch,
  type RuleAdvice,
} from '../shared/rule-advice';
import { collectSources, type RuleSource } from './advisor/sources';
import { tokenizeQuery } from './search';
import { STOPWORDS, type MemoryItem } from './types';

const weak = new Set([
  '项目',
  '用户',
  '需要',
  '应当',
  '必须',
  '所有',
  '默认',
  '禁止',
  '不要',
  '使用',
  '当前',
  '进行',
  '一个',
  '每次',
  '自动',
  '规则',
  '始终',
  '应该',
  '不得',
  'always',
  'never',
  'must',
  'use',
  'using',
  'project',
  'rule',
  'every',
]);
const negative =
  /禁止|不得|不允许|不要|严禁|无需|不能|不应|\b(?:never|avoid|not|forbid|forbidden|don't|mustn't)\b/iu;
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .trim()
    .replace(/^(?:[-*+] |\d+\. )/u, '')
    .replace(/[。.!]$/u, '')
    .replace(/\s+/gu, ' ')
    .toLowerCase();
const terms = (text: string) =>
  tokenizeQuery(text)
    .filter((t) => !STOPWORDS.has(t) && !weak.has(t))
    .slice(0, 32);

const stripNegation = (text: string) =>
  text
    .replace(negative, '')
    .replace(/^(?:do|must)\s+/iu, '')
    .trim()
    .replace(/\s+/gu, ' ');

function compare(draft: string, title: string) {
  const target = normalize(draft);
  const keywords = [...new Set([...terms(target), ...terms(title)])];
  return (line: string): { relation: RuleMatch['relation']; score: number } | undefined => {
    const text = normalize(line);
    if (!text) return;
    if (text === target) return { relation: 'duplicate', score: 900 };
    let score = 0;
    // Only compare polarity within the matching clause. A later exception about
    // a different action (e.g. no reminder required) is not a prohibition.
    for (const clause of text.split(/[。；;，,!?！？]|\.\s/u)) {
      const part = clause.trim();
      if (!part) continue;
      const identifiers = new Set(part.match(/[a-z0-9_.-]+/gu) ?? []);
      const shared = keywords.filter((t) =>
        /^[a-z0-9_.-]+$/u.test(t) ? identifiers.has(t) : part.includes(t),
      );
      const embedded = target.length >= 4 && part.includes(target);
      const opposite =
        negative.test(target) !== negative.test(part) &&
        (stripNegation(part) === stripNegation(target) ||
          (shared.length >= 2 && (embedded || target.includes(part))));
      if (opposite) return { relation: 'opposite', score: 950 };
      if (
        embedded ||
        shared.length >= 2 ||
        shared.some((t) => t.length >= 3 && /^[a-z][a-z0-9_.-]+$/iu.test(t))
      )
        score = Math.max(score, (embedded ? 80 : 0) + shared.length * 10);
    }
    if (score) return { relation: 'overlap', score };
  };
}

type Evidence = Omit<RuleSource, 'kind'> & { kind: RuleMatch['kind']; sameTitle?: boolean };
function rank(source: Evidence, scoreLine: ReturnType<typeof compare>, flags: RuleAdvice) {
  const best = new Map<RuleMatch['relation'], { match: RuleMatch; score: number }>();
  let fence: string | undefined;
  let privateBlock = false;
  for (const [offset, line] of source.body.split(/\r?\n/u).entries()) {
    const excerpt = line.trim();
    if (/-----BEGIN [^-]*PRIVATE KEY/u.test(line)) privateBlock = true;
    if (privateBlock) {
      if (/-----END [^-]*PRIVATE KEY/u.test(line)) privateBlock = false;
      continue;
    }
    const marker = /^(```|~~~)/u.exec(excerpt)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (fence === marker) fence = undefined;
      continue;
    }
    if (fence || !excerpt || excerpt.startsWith('#') || excerpt.startsWith('>')) continue;
    if (excerpt.length > 4096) {
      flags.partial = true;
      continue;
    }
    const hit = source.sameTitle
      ? { relation: 'same-title' as const, score: 1000 }
      : scoreLine(excerpt);
    if (!hit) continue;
    if (
      sensitiveText(excerpt) ||
      sensitiveText(source.source) ||
      source.paths.some(sensitiveText)
    ) {
      flags.sensitive = true;
      flags.partial = true;
      continue;
    }
    if (
      source.source.length > 320 ||
      source.paths.length > 4 ||
      source.paths.some((path) => path.length > 160)
    ) {
      flags.partial = true;
      continue;
    }
    if ((best.get(hit.relation)?.score ?? -1) >= hit.score) continue;
    if (excerpt.length > 360) flags.partial = true;
    const match: RuleMatch = {
      kind: source.kind,
      source: source.source,
      line: source.kind === 'memory' ? 0 : source.startLine + offset,
      paths: source.paths,
      excerpt: excerpt.length > 360 ? `${excerpt.slice(0, 359)}…` : excerpt,
      relation: hit.relation,
    };
    best.set(hit.relation, { match, score: hit.score });
  }
  return [...best.values()];
}

export async function checkRule(
  input: unknown,
  items: readonly MemoryItem[],
  read: Parameters<typeof collectSources>[0],
): Promise<RuleAdvice> {
  const draft = ruleDraftSchema.parse(input);
  const flags: RuleAdvice = {
    partial: false,
    sensitive: sensitiveText(draft.content) || sensitiveText(draft.title),
    matches: [],
  };
  const scoreLine = compare(draft.content, draft.title);
  const { sources, partial } = await collectSources(read);
  flags.partial = partial;
  const evidence: Evidence[] = [...sources];
  const title = draft.title.trim().slice(0, 140).toLowerCase();
  let budget = 256 * 1024;
  for (const item of items) {
    if (item.id === draft.id) continue;
    const sameTitle = item.title.toLowerCase() === title;
    if (!sameTitle && (budget <= 0 || evidence.length >= 256)) {
      flags.partial = true;
      continue;
    }
    const body = item.content.slice(0, Math.max(4096, Math.min(budget, 16384)));
    if (body.length < item.content.length) flags.partial = true;
    budget -= body.length;
    evidence.push({ kind: 'memory', source: item.title, body, paths: [], startLine: 0, sameTitle });
  }
  const hits = evidence
    .flatMap((source) => rank(source, scoreLine, flags))
    .sort((a, b) => b.score - a.score);
  // Recheck even when a source change falls outside the four displayed excerpts.
  const bytes = new TextEncoder().encode(JSON.stringify(evidence));
  flags.revision = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
  flags.matches = hits.slice(0, 4).map((hit) => hit.match);
  return ruleAdviceSchema.parse(flags);
}
