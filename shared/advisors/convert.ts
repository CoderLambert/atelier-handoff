/**
 * @file 外部 Agent Markdown 瘦身转换器，将社区角色文件标准化为 Atelier 专家顾问格式。
 * @implementation 纯函数实现（零 Node 依赖），提取核心角色、红线与检查项并默认收敛为 advisory 安全模式。
 * @updated 2026-12-11T05:09:00-08:00
 */
import { parseAdvisorMarkdown } from './parse.js';
import type { AdvisorMode } from './schema.js';

export interface ConvertAdvisorOptions {
  sourceName: string;
  id?: string;
  domain?: string;
  mode?: AdvisorMode;
}

function toKebabId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'custom-advisor';
}

function extractBaseName(sourceName: string): string {
  const fileName = sourceName.split(/[\\/]/).pop() ?? sourceName;
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
}

function extractBullets(text: string, limit: number): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line))
    .map((line) => line.replace(/^([-*]|\d+\.)\s+/, '').trim())
    .filter((line) => line.length >= 4)
    .slice(0, limit);
}

function stripFrontmatter(raw: string): { frontmatter: Record<string, string>; body: string } {
  const normalized = raw.replace(/^\uFEFF/, '');
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { frontmatter: {}, body: normalized };
  const fm: Record<string, string> = {};
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line
      .slice(idx + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    if (key && val) fm[key] = val;
  }
  return { frontmatter: fm, body: match[2] ?? '' };
}

export function convertExternalAgentMarkdown(raw: string, options: ConvertAdvisorOptions): string {
  const { frontmatter, body } = stripFrontmatter(raw);
  const headingMatch = body.match(/^#\s+(.+)$/m);
  const fallbackBase = extractBaseName(options.sourceName);
  const id = toKebabId(options.id ?? frontmatter['id'] ?? fallbackBase);
  const name = (frontmatter['name'] ?? headingMatch?.[1]?.trim() ?? fallbackBase).slice(0, 80);
  const domain = toKebabId(options.domain ?? frontmatter['domain'] ?? 'engineering').slice(0, 40);
  const mode: AdvisorMode = options.mode ?? 'advisory';

  const paragraphs = body
    .split(/\r?\n\r?\n+/)
    .map((block) => block.trim())
    .filter((block) => block && !block.startsWith('#') && !/^[-*]\s+/.test(block));
  const summary = (
    frontmatter['summary'] ??
    frontmatter['description'] ??
    paragraphs[0]?.replace(/\s+/g, ' ') ??
    `${name}领域专家顾问`
  ).slice(0, 220);

  const mission = (paragraphs[0] ?? summary).slice(0, 400);
  const allBullets = extractBullets(body, 12);
  const criticalRules =
    allBullets.length > 0
      ? allBullets.slice(0, 6)
      : ['严格基于已核对的上下文给出结论，未验证假设须明确标注。'];
  const checklist = allBullets.length > 6 ? allBullets.slice(6, 12) : [];

  const lines = [
    '---',
    `id: ${id}`,
    `name: ${name}`,
    `domain: ${domain}`,
    `mode: ${mode}`,
    `summary: ${summary}`,
    '---',
    '',
    '## Mission',
    '',
    mission,
    '',
    '## Critical Rules',
    '',
    ...criticalRules.map((rule) => `- ${rule}`),
  ];

  if (checklist.length > 0) {
    lines.push('', '## Checklist', '', ...checklist.map((item) => `- ${item}`));
  }

  const output = `${lines.join('\n')}\n`;
  parseAdvisorMarkdown(output);
  return output;
}
