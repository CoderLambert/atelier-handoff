/**
 * @file OpenCode 外部工具的结构化检索移植。
 * @implementation 按叶名与上级路径分别计权；对齐 @opencode/codemode 2.7.0 tool-runtime.ts；仅缓存本轮索引，不共享执行对象。升级见 2026-12-31-opencode-mcp-discovery。
 * @updated 2026-12-31T19:06:00+08:00
 */
/*! MIT License
 * Copyright (c) 2025 opencode
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { inlineOutputLimit } from '#server/infra/tools/output-context.js';
import { z } from 'zod';

export const discoveryInput = {
  namespace: z.string().min(1).max(256).optional(),
  query: z.string().max(512).optional(),
  limit: z.number().int().min(1).max(30).optional(),
  offset: z.number().int().nonnegative().optional(),
};
type Request = z.infer<z.ZodObject<typeof discoveryInput>>;
export type DiscoveryTool = {
  namespace: string;
  namespaceDescription: string;
  name: string;
  description: string;
  parameters: string[];
  toolName: string;
};
const fieldWeights = {
  name: 3,
  namespace: 2,
  description: 1,
  namespaceDescription: 0.4,
  parameters: 0.3,
};
const searchFields = Object.keys(fieldWeights) as (keyof typeof fieldWeights)[];
const k1 = 1.2,
  lengthNormalization = 0.75,
  brevityBoost = 0.5,
  prefixWeight = 0.3;
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
function splitWords(text: string) {
  const lower = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .normalize('NFC')
    .toLowerCase();
  if (/^[\x00-\x7f]*$/.test(lower)) return lower.split(/[^a-z0-9]+/).filter(Boolean);
  return Array.from(wordSegmenter.segment(lower))
    .filter((segment) => segment.isWordLike)
    .flatMap((segment) => segment.segment.split(/[^\p{L}\p{M}\p{N}]+/u))
    .filter(Boolean);
}
function stem(word: string) {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && /(?:ss|sh|ch|x|z|us)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 2 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word))
    return word.slice(0, -1);
  return word;
}
const searchWords = (text: string) =>
  splitWords(text)
    .concat(
      (text.match(/[A-Za-z0-9]*[a-z0-9][A-Z][A-Za-z0-9]*/g) ?? []).map((word) =>
        word.toLowerCase(),
      ),
    )
    .map(stem);
const compareText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);
function toSearchEntry(tool: DiscoveryTool) {
  const path = `${tool.namespace}.${tool.name}`;
  const expression =
    'tools' +
    path
      .split('.')
      .map((segment) =>
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(segment) ? `.${segment}` : `[${JSON.stringify(segment)}]`,
      )
      .join('');
  const segments = path.split('.');
  const leaf = segments.pop() ?? '';
  return { tool, path, expression, segments, leaf, nameLength: splitWords(leaf).length };
}
type Entry = ReturnType<typeof toSearchEntry>;
function buildWordIndex(entries: Entry[]) {
  const cache = new Map<string, string[]>();
  const words = (text: string) => {
    let value = cache.get(text);
    if (!value) {
      value = searchWords(text);
      cache.set(text, value);
    }
    return value;
  };
  const fields = entries.map(({ tool, segments, leaf }) => ({
    namespace: segments.flatMap(words),
    name: words(leaf),
    description: words(tool.description),
    parameters: tool.parameters.flatMap(words),
    namespaceDescription: words(tool.namespaceDescription),
  }));
  const averageLength = Object.fromEntries(
    searchFields.map((field) => [
      field,
      fields.reduce((sum, entry) => sum + entry[field].length, 0) / fields.length || 1,
    ]),
  );
  const building = new Map<string, { positions: number[]; weights: number[] }>();
  const weights = new Map<string, number>();
  fields.forEach((entry, position) => {
    weights.clear();
    for (const field of searchFields) {
      const weight =
        fieldWeights[field] /
        (1 -
          lengthNormalization +
          (lengthNormalization * entry[field].length) / (averageLength[field] ?? 1));
      for (const word of entry[field]) weights.set(word, (weights.get(word) ?? 0) + weight);
    }
    for (const [word, weight] of weights) {
      let posting = building.get(word);
      if (!posting) {
        posting = { positions: [], weights: [] };
        building.set(word, posting);
      }
      posting.positions.push(position);
      posting.weights.push(weight);
    }
  });
  const postings = new Map(
    [...building].map(([word, p]) => [
      word,
      { positions: Int32Array.from(p.positions), weights: Float32Array.from(p.weights) },
    ]),
  );
  return { postings, documents: entries.length, words: [...postings.keys()].sort() };
}
type WordIndex = ReturnType<typeof buildWordIndex>;
function prefixMatches({ words }: WordIndex, term: string) {
  const matches: [string, number][] = [];
  if (term.length < 4) return matches;
  let low = 0,
    high = words.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((words[middle] ?? '') < term) low = middle + 1;
    else high = middle;
  }
  for (let i = low; i < words.length; i++) {
    const word = words[i];
    if (!word?.startsWith(term)) break;
    if (word !== term) matches.push([word, prefixWeight]);
  }
  return matches;
}
function rank(
  index: Entry[],
  terms: string[],
  words: WordIndex,
  inScope: (entry: Entry) => boolean,
) {
  const scores = new Map<Entry, number>();
  for (const term of terms) {
    const best = new Map<Entry, number>();
    for (const [word, factor] of [[term, 1] as const, ...prefixMatches(words, term)]) {
      const posting = words.postings.get(word);
      if (!posting) continue;
      const idf = Math.log(
        1 + (words.documents - posting.positions.length + 0.5) / (posting.positions.length + 0.5),
      );
      for (const [i, position] of posting.positions.entries()) {
        const entry = index[position],
          weight = posting.weights[i];
        if (!entry || weight === undefined || !inScope(entry)) continue;
        const score = (factor * idf * weight * (k1 + 1)) / (weight + k1);
        if (score > (best.get(entry) ?? 0)) best.set(entry, score);
      }
    }
    for (const [entry, score] of best) scores.set(entry, (scores.get(entry) ?? 0) + score);
  }
  return [...scores]
    .map(([entry, score]) => ({
      entry,
      score: score * (1 + brevityBoost / Math.max(1, entry.nameLength)),
    }))
    .sort((a, b) => b.score - a.score || compareText(a.entry.path, b.entry.path))
    .map(({ entry }) => entry);
}
function item({ expression, tool }: Entry) {
  return { path: expression, toolName: tool.toolName, description: tool.description.slice(0, 240) };
}
export function prepareSearch(tools: DiscoveryTool[]) {
  const index = tools.map(toSearchEntry).sort((a, b) => compareText(a.path, b.path));
  const paths = new Map(index.map((entry) => [entry.path, entry]));
  const expressions = new Map(index.map((entry) => [entry.expression, entry]));
  const ownsTools = index.some((entry) => entry.tool.namespace === 'tools');
  let words: WordIndex | undefined;
  return ({ namespace, query = '', offset = 0, limit = 10 }: Request) => {
    let ns = namespace;
    if (!ownsTools) {
      if (ns === 'tools') ns = undefined;
      else if (ns?.startsWith('tools.')) ns = ns.slice(6);
    }
    const inScope = ({ path }: Entry) =>
      ns === undefined || path === ns || path.startsWith(`${ns}.`);
    const trimmed = query.trim(),
      pathQuery = trimmed.startsWith('tools.') ? trimmed.slice(6) : trimmed;
    const exact = [paths.get(pathQuery), expressions.get(trimmed)].find(
      (entry) => entry && inScope(entry),
    );
    if (exact) return { items: [item(exact)], remaining: 0, next: null };
    const terms = searchWords(pathQuery);
    const ranked = terms.length
      ? rank(index, terms, (words ??= buildWordIndex(index)), inScope)
      : index.filter(inScope);
    // Keep complete items below the receipt summarizer; reserve the envelope and cursors.
    const items: ReturnType<typeof item>[] = [];
    let budget = inlineOutputLimit - 128;
    for (const entry of ranked.slice(offset, offset + limit)) {
      const result = item(entry);
      budget -= JSON.stringify(result).length + 1;
      if (budget < 0 && items.length) break;
      items.push(result);
    }
    const remaining = Math.max(0, ranked.length - offset - items.length);
    return { items, remaining, next: remaining ? { offset: offset + items.length } : null };
  };
}
