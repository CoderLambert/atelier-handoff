/**
 * @file 选择可发送给规则顾问的相关原文。
 * @implementation 以中英文分词、完整短语和少量可对照维度排序，按来源核对敏感文本与输出预算，不推断冲突关系。
 * @updated 2027-01-01T01:37:00+08:00
 */
import {
  ruleEvidenceSchema,
  type RuleEvidence,
  type RuleReviewDraft,
} from '#shared/memory/rule-review.js';
import { sensitiveText } from '../sensitive.js';

const words = new Intl.Segmenter('zh', { granularity: 'word' });
const weak = new Set(
  '项目 用户 默认 必须 每次 禁止 使用 需要 当前 自动 规则 不要 所有 应该 进行 先后 优先 开始 工作 内容 之前 之后 回答 回复 说明 要求 相关 涉及 功能 实现 开发 the and for with this use must every project always never before after when should from that using only default rule reply replies respond answer answers'.split(
    ' ',
  ),
);
const shortTerms = new Set(['done', 'npm', 'pnpm', 'yarn', 'bun', 'git', 'mcp', 'sdk']);
const dimensions = [
  /(?:中文|英文|英语|汉语|日语|简体|繁体|\b(?:english|chinese|japanese)\b)/u,
  /(?:简短|简洁|精简|详细|详尽|长文|\b(?:concise|brief|detailed|verbose|terse)\b)/u,
  /(?:图表|流程图|可视化|\b(?:diagrams?|visuals?|visuali[sz]ations?)\b)/u,
];
function normalize(text: string) {
  return text
    .normalize('NFKC')
    .replace(/^\s*[-*+]\s+/u, '')
    .trim()
    .toLowerCase()
    .replace(/[。.!]$/u, '');
}
function terms(text: string) {
  const tokens = new Set<string>();
  for (const part of words.segment(text)) {
    if (part.isWordLike && part.segment.length >= 2 && !weak.has(part.segment))
      tokens.add(part.segment);
    if (tokens.size === 64) break;
  }
  return tokens;
}

type Candidate = Omit<RuleEvidence, 'id'>;
export function createRanking(draft: RuleReviewDraft) {
  const target = normalize(draft.content);
  const query = normalize(draft.title) + ' ' + target;
  const keywords = terms(query);
  const topics = dimensions.filter((pattern) => pattern.test(query));
  const title = normalize(draft.title).slice(0, 140);
  function relevance(item: Candidate) {
    const text = normalize(item.excerpt);
    if (!text) return 0;
    if (item.kind === 'memory' && normalize(item.source) === title) return 1000;
    if (text === target) return 900;
    if (target.length >= 4 && text.includes(target)) return 500;
    const shared = [...terms(text)].filter((t) => keywords.has(t));
    if (topics.some((pattern) => pattern.test(text))) return 100 + shared.length;
    const specific = shared.some(
      (word) => word.length >= 5 || shortTerms.has(word) || /\p{Script=Han}/u.test(word),
    );
    return shared.length >= 2 || specific ? 10 * shared.length : 0;
  }
  const matches: { evidence: RuleEvidence; score: number }[] = [];
  let remaining = 128 * 1024;
  let lines = 1024;
  const ranking = {
    partial: false,
    sensitive: sensitiveText(draft.title) || sensitiveText(draft.content),
    add(item: Candidate) {
      const score = relevance(item);
      if (!score) return;
      if ([item.source, item.excerpt, ...item.paths].some(sensitiveText)) {
        ranking.sensitive = true;
        ranking.partial = true;
        return;
      }
      if (item.excerpt.length > 360) ranking.partial = true;
      const parsed = ruleEvidenceSchema.safeParse({
        ...item,
        id: 'e1',
        excerpt: item.excerpt.length > 360 ? item.excerpt.slice(0, 359) + '…' : item.excerpt,
      });
      if (!parsed.success) {
        ranking.partial = true;
        return;
      }
      matches.push({ evidence: parsed.data, score });
    },
    document(meta: Omit<Candidate, 'line' | 'excerpt'>, text: string) {
      if (!text) return;
      if (text.length > Math.min(remaining, 32768) || lines <= 0) {
        ranking.partial = true;
        return;
      }
      remaining -= text.length;
      let fence: string | undefined;
      let privateBlock = false;
      for (const [index, line] of text.split(/\r?\n/u).entries()) {
        if (--lines < 0) {
          ranking.partial = true;
          break;
        }
        if (/-----BEGIN [^-]*PRIVATE KEY/u.test(line)) privateBlock = true;
        if (privateBlock) {
          ranking.partial = true;
          if (/-----END [^-]*PRIVATE KEY/u.test(line)) privateBlock = false;
          continue;
        }
        const excerpt = line.trim();
        const marker = /^(```|~~~)/u.exec(excerpt)?.[1];
        if (marker) {
          if (!fence) fence = marker;
          else if (fence === marker) fence = undefined;
          continue;
        }
        if (fence || !excerpt || /^[#>]/u.test(excerpt)) continue;
        if (excerpt.length > 4096) {
          ranking.partial = true;
          continue;
        }
        ranking.add({ ...meta, excerpt, line: meta.kind === 'agent' ? index + 1 : 0 });
      }
    },
    selected() {
      const ordered = matches.sort((a, b) => b.score - a.score);
      if (ordered.length > 6) ranking.partial = true;
      return ordered.slice(0, 6).map(({ evidence }, i) => ({ ...evidence, id: 'e' + (i + 1) }));
    },
  };
  return ranking;
}
