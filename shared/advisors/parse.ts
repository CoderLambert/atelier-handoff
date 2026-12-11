/**
 * @file 解析 Markdown + YAML Frontmatter 格式的专家顾问定义文件。
 * @implementation 支持标准单行键值与列表字段，拆解 Mission / Critical Rules / Checklist 三个标准段落并估算 Token。
 * @updated 2026-12-11T04:42:00-08:00
 */
import {
  advisorFrontmatterSchema,
  type AdvisorFrontmatter,
  type AdvisorSections,
} from './schema.js';

export interface ParsedAdvisorDocument {
  frontmatter: AdvisorFrontmatter;
  sections: AdvisorSections;
  estimatedTokens: number;
}

export function estimateAdvisorTokens(text: string): number {
  let cjkChars = 0;
  let otherChars = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkChars += 1;
    } else {
      otherChars += 1;
    }
  }
  return Math.ceil(cjkChars * 1.5 + otherChars / 4);
}

function stripQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function stripInlineComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(raw[i - 1] ?? ''))) {
      return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

function parseSimpleYaml(block: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = block.split(/\r?\n/);
  let activeArrayKey: string | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('- ')) {
      if (!activeArrayKey) throw new Error(`Unexpected list item in frontmatter: "${trimmed}"`);
      const target = result[activeArrayKey];
      if (!Array.isArray(target)) {
        throw new Error(`Frontmatter key "${activeArrayKey}" is not a list`);
      }
      target.push(stripQuotes(stripInlineComment(trimmed.slice(2))));
      continue;
    }

    const colonIndex = rawLine.indexOf(':');
    if (colonIndex <= 0) throw new Error(`Invalid frontmatter line: "${trimmed}"`);
    const key = rawLine.slice(0, colonIndex).trim();
    const rawValue = stripInlineComment(rawLine.slice(colonIndex + 1));
    if (!rawValue) {
      result[key] = [];
      activeArrayKey = key;
    } else if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      const inner = rawValue.slice(1, -1).trim();
      result[key] = inner ? inner.split(',').map((item) => stripQuotes(item)) : [];
      activeArrayKey = null;
    } else {
      result[key] = stripQuotes(rawValue);
      activeArrayKey = null;
    }
  }
  return result;
}

function parseListItems(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line))
    .map((line) => line.replace(/^([-*]|\d+\.)\s+/, '').trim())
    .filter(Boolean);
}

export function parseAdvisorMarkdown(raw: string): ParsedAdvisorDocument {
  const normalized = raw.replace(/^\uFEFF/, '');
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error('Missing YAML frontmatter delimited by ---');

  const yamlBlock = match[1] ?? '';
  const markdownBody = match[2] ?? '';
  const frontmatter = advisorFrontmatterSchema.parse(parseSimpleYaml(yamlBlock));

  const headingRegex = /^##\s+(.+?)\s*$/gm;
  const headings: { title: string; start: number; bodyStart: number }[] = [];
  for (const found of markdownBody.matchAll(headingRegex)) {
    const rawTitle = found[1]?.trim();
    if (!rawTitle) continue;
    headings.push({
      title: rawTitle.toLowerCase(),
      start: found.index ?? 0,
      bodyStart: (found.index ?? 0) + found[0].length,
    });
  }

  let mission = '';
  let criticalRules: string[] = [];
  let checklist: string[] = [];
  const extraParts: string[] = [];

  for (let i = 0; i < headings.length; i += 1) {
    const current = headings[i];
    if (!current) continue;
    const next = headings[i + 1];
    const end = next ? next.start : markdownBody.length;
    const content = markdownBody.slice(current.bodyStart, end).trim();
    if (current.title === 'mission') {
      mission = content;
    } else if (current.title === 'critical rules') {
      criticalRules = parseListItems(content);
    } else if (current.title === 'checklist') {
      checklist = parseListItems(content);
    } else if (content) {
      extraParts.push(
        `## ${markdownBody
          .slice(current.start, current.bodyStart)
          .replace(/^##\s+/, '')
          .trim()}\n${content}`,
      );
    }
  }

  if (!mission) throw new Error('Advisor markdown must contain a non-empty "## Mission" section');
  if (criticalRules.length === 0) {
    throw new Error('Advisor markdown must contain at least one item in "## Critical Rules"');
  }

  return {
    frontmatter,
    sections: {
      mission,
      criticalRules,
      checklist,
      ...(extraParts.length ? { extraBody: extraParts.join('\n\n') } : {}),
    },
    estimatedTokens: estimateAdvisorTokens(normalized),
  };
}
