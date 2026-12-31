/**
 * @file 对一批已授权的项目历史原消息做本地相关性排序。
 * @implementation 仅对查询分词，按词项稀有度、连续短语和提问意图排序，原文去重后定位可核验的连续片段。
 * @updated 2027-01-01T02:27:00+08:00
 */
import type { HistoryHit } from '#shared/memory/history.js';
import type { Message } from '#shared/types.js';

const partWeight = 0.45;
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
const stop = new Set([
  ...'我 我们 之前 以前 提出 过 哪些 哪 次 哪次 了 为什么 为何 怎么 如何 解决 选 选择 采用 讨论 说 提到 是 的 要求 吗 什么 上次 上回 会话 那个 这个'.split(
    ' ',
  ),
  ...'what when where why which how did we i a an the to for are was were in last time session discuss discussed choose chose select selected solve solved fix fixed requirements'.split(
    ' ',
  ),
]);
function fold(text: string) {
  return text.normalize('NFKC').toLowerCase();
}

function queryTerms(query: string) {
  const terms = new Map<string, number>();
  function add(term: string, weight: number) {
    if (term.length >= 2 && terms.size < 16)
      terms.set(term, Math.max(terms.get(term) ?? 0, weight));
  }
  let previous = '';
  for (const [chunk] of query.matchAll(
    /[\p{Script=Han}]+|[\p{Script=Latin}\p{N}_]+(?:[./:+\-][\p{Script=Latin}\p{N}_]+)*(?:\+\+|#)?/gu,
  )) {
    if (!/^\p{Script=Han}/u.test(chunk)) {
      const keyword = stop.has(chunk) ? '' : chunk;
      if (keyword) {
        add(keyword, /[./:+_#\d-]/u.test(keyword) ? 2.5 : 1);
        if (previous) add(previous + ' ' + keyword, 1.6);
      }
      previous = keyword;
      continue;
    }
    previous = '';
    // 保留“工作树”这样会被分成一个二字词和一个单字的短语。
    const words: string[] = [];
    function flush() {
      const phrase = words.join('');
      add(phrase, 1.6);
      if (phrase.length >= 4) for (const word of words) add(word, partWeight);
      words.length = 0;
    }
    for (const { segment } of segmenter.segment(chunk)) {
      if (stop.has(segment)) flush();
      else words.push(segment);
    }
    flush();
  }
  return terms;
}

const decision =
  /^(?:(?:我们|我)?(?:最终决定|正式决定|已决定|决定)(?:采用|使用|选用|选择|保留|改用|确定|:)|final decision:\s*\S|(?:we|i) (?:have )?(?:finally )?decided to (?:use|adopt|keep|choose|select|switch to)\b)/u;
const uncertain =
  /[?？“”"「」]|不|未|没|否|若|如果|假设|的话|举例|示例|例如|正在|评估|可能|考虑|暂|撤|拒|取消|待定|建议|计划|但|吗|(?:n['’]t)|\b(?:not|no|never|if|unless|but|pending|rejected|reject|reverted|cancelled|tentative|possibly|maybe|might|may|could|would|rather|instead|consider|proposal|example|under review|hypothetical|undecided|draft)\b/u;
const requirement =
  /^(?:请|产品设计要求|设计要求|需求|必须|要求|please\b|requirements?:|(?:the product|we|it) (?:must|needs? to|shall)\b)/u;

function classify(message: Message, text: string): HistoryHit['kind'] {
  if (message.role !== 'user' || text.length > 440) return 'discussion';
  const statement = text.trim();
  if (!uncertain.test(statement) && decision.test(statement) && !/[。!;.\n]\s*\S/u.test(statement))
    return 'decision';
  if (requirement.test(statement) && !/[?？]|^请问/u.test(statement)) return 'requirement';
  return 'discussion';
}

function intentWeight(query: string, kind: HistoryHit['kind'], text: string) {
  if (kind === 'decision' && /为什么|为何|选|决定|\b(?:why|choose|decision|decided)\b/u.test(query))
    return 2;
  if (kind === 'requirement' && /要求|需求|\brequirements?\b/u.test(query)) return 2;
  if (
    /解决|修复|\b(?:fix|solve|resolve)\b/u.test(query) &&
    /修复|解决了|恢复|\b(?:fixed|resolved|solved)\b/u.test(text) &&
    !/[?？]/u.test(text)
  )
    return 1.8;
  return 1;
}

function locate(text: string, term: string) {
  const han = /^\p{Script=Han}/u.test(term);
  let first = -1;
  let count = 0;
  for (
    let offset = text.indexOf(term);
    offset !== -1;
    offset = text.indexOf(term, offset + term.length)
  ) {
    if (
      !han &&
      (/[a-z0-9_]/u.test(text.charAt(offset - 1)) ||
        /[a-z0-9_]/u.test(text.charAt(offset + term.length)))
    )
      continue;
    if (first === -1) first = offset;
    if (++count === 3) break;
  }
  return { first, count };
}

// 兼容字符折叠可能改变长度。仅入围片段才需把匹配点映射回原消息。
function excerpt(raw: string, foldedLength: number, offset: number) {
  if (raw.length <= 440) return raw;
  if (raw.length !== foldedLength || fold(raw.slice(0, offset)).length !== offset) {
    let low = 0,
      high = raw.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (fold(raw.slice(0, mid)).length < offset) low = mid + 1;
      else high = mid;
    }
    offset = low;
  }
  let start = Math.min(raw.length - 440, Math.max(0, offset - 140));
  let end = start + 440;
  if (/[\uDC00-\uDFFF]/u.test(raw.charAt(start))) start++;
  if (/[\uD800-\uDBFF]/u.test(raw.charAt(end - 1))) end--;
  return raw.slice(start, end);
}

export function rankHistory(query: string, messages: readonly Message[]) {
  const question = fold(query);
  const terms = queryTerms(question);
  if (!terms.size) return [];
  const seen = new Set<string>();
  const frequencies = new Map<string, number>();
  const candidates = messages.flatMap((message) => {
    const text = fold(message.text);
    const matches = [];
    for (const [term, weight] of terms) {
      const { first, count } = locate(text, term);
      if (count) matches.push({ term, weight, first, count });
    }
    // 仅命中一个拆分出来的中文子词不构成主题匹配，例如“权限恢复”和“权限降级”。
    if (!matches.length || (matches.length === 1 && matches[0]?.weight === partWeight)) return [];
    const trimmed = text.trim();
    const normalized = /[^\S ]| {2}/u.test(trimmed) ? trimmed.replace(/\s+/gu, ' ') : trimmed;
    const key = message.role + ':' + normalized;
    if (seen.has(key)) return [];
    seen.add(key);
    for (const { term } of matches) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    const kind = classify(message, text);
    return [
      { message, kind, length: text.length, matches, boost: intentWeight(question, kind, text) },
    ];
  });
  const average = candidates.reduce((n, c) => n + c.length, 0) / candidates.length || 1;
  // 对齐宿主搜索的 BM25 稀有度和长度惩罚。短消息和重复命中均有限制。
  const ranked = candidates.map(({ message, kind, length, matches, boost }) => {
    let score = 0,
      best = 0,
      offset = 0;
    const penalty = 1.2 * (0.25 + (0.75 * length) / average);
    for (const { term, weight, first, count } of matches) {
      const hits = frequencies.get(term) ?? 0;
      const rarity = Math.log(1 + (candidates.length - hits + 0.5) / (hits + 0.5));
      const value = (weight * rarity * (count * 2.2)) / (count + penalty);
      score += value;
      if (value > best) {
        best = value;
        offset = first;
      }
    }
    return { message, kind, length, score: score * boost, offset };
  });
  return ranked
    .sort((a, b) => b.score - a.score)
    .slice(0, 13)
    .map(({ message, kind, length, offset }) => ({
      message,
      kind,
      excerpt: excerpt(message.text, length, offset),
    }));
}
