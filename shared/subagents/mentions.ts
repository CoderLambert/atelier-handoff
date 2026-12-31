/**
 * @file 识别普通文本内明确点名的角色及 UTF-16 范围。
 * @implementation 单遍跟踪围栏、反引号、引用行与缩进；只解析短名，不加载目录、不推导执行身份。
 * @updated 2026-12-31T22:46:00+08:00
 */
import { subagentSlugSchema } from './schema.js';

interface Mention {
  start: number;
  end: number;
  slug: string;
}

function scan(text: string, mentions?: Mention[], quotes?: Set<number>) {
  let fence: string | undefined;
  let ticks = 0;
  let offset = 0;
  let indented = false;
  for (const [i, line] of text.split('\n').entries()) {
    const base = offset;
    offset += line.length + 1;
    indented = /^(?: {4}|\t)/.test(line);
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    const run = marker?.[1];
    if (fence) {
      if (run?.startsWith(fence) && !marker?.[2]?.trim()) fence = undefined;
      continue;
    }
    if (run && !ticks) {
      fence = run;
      continue;
    }
    if (!ticks && /^>(?: |$)/.test(line)) quotes?.add(i);
    if (indented || /^\s*>/.test(line)) continue;
    for (const match of line.matchAll(
      /`+|(?<![^\s，。；：、！？（【,;:(])@agent-([a-z0-9-]{2,64})(?=$|[\s，。；：、！？（）【】,;:!?()]|\.(?:\s|$))/gu,
    )) {
      if (match[0][0] === '`') {
        if (!ticks && line[match.index - 1] !== '\\') ticks = match[0].length;
        else if (ticks === match[0].length) ticks = 0;
      } else if (mentions && !ticks && match[1] && subagentSlugSchema.safeParse(match[1]).success) {
        const start = base + match.index;
        mentions.push({ start, end: start + match[0].length, slug: match[1] });
      }
    }
  }
  return Boolean(fence) || ticks !== 0 || indented;
}

export function inCode(text: string) {
  return scan(text);
}

export function agentMentions(text: string) {
  const mentions: Mention[] = [];
  if (text.includes('@agent-')) scan(text, mentions);
  return mentions;
}

export function messageQuoteLines(text: string) {
  const quotes = new Set<number>();
  scan(text, undefined, quotes);
  return quotes;
}

export function isAgentsCommand(text: string) {
  return /^ {0,3}\/agents\s*$/u.test(text);
}
