/**
 * @file 外部 Agent Markdown 瘦身转换器，将社区角色文件标准化为 Atelier 专家顾问格式。
 * @implementation 纯函数实现（零 Node 依赖），按标题语义提取 Mission / Critical Rules / Checklist，剔除代码块噪音并默认收敛为 advisory 安全模式。
 * @updated 2026-12-11T07:25:00-08:00
 */
import { parseAdvisorMarkdown } from './parse.js';
import type { AdvisorMode } from './schema.js';

export interface ConvertAdvisorOptions {
  sourceName: string;
  id?: string;
  domain?: string;
  mode?: AdvisorMode;
  triggers?: string[];
}

interface ParsedSection {
  title: string;
  normalizedTitle: string;
  body: string;
}

const MISSION_HEADING_PATTERNS = [
  'mission',
  'overview',
  'purpose',
  'core mission',
  'role',
  'objective',
  '核心使命',
  '使命',
  '核心职责',
  '职责',
  '角色定位',
  '目标',
  '概述',
];

const RULES_HEADING_PATTERNS = [
  'critical rules',
  'rules',
  'iron law',
  'red flags',
  'constraints',
  'principles',
  'standards',
  'non-negotiable',
  'guardrails',
  '关键规则',
  '核心规则',
  '规则',
  '核心原则',
  '原则',
  '工程纪律',
  '纪律',
  '红线',
  '约束',
  '守则',
  '不可妥协',
];

const CHECKLIST_HEADING_PATTERNS = [
  'checklist',
  'verification',
  'workflow',
  'four phases',
  'gate function',
  'scope self-check',
  'common failures',
  'deliverables',
  'audit',
  '检查清单',
  '清单',
  '工作流程',
  '流程',
  '技术交付物',
  '交付物',
  '成功指标',
  '验收',
  '自检',
  '审计',
];

function toKebabId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'custom-advisor';
}

function extractBaseName(sourceName: string): string {
  const withoutQuery = sourceName.split(/[?#]/)[0] ?? sourceName;
  const fileName = withoutQuery.split(/[\\/]/).pop() ?? withoutQuery;
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
}

function stripFencedCodeBlocks(text: string): string {
  return text.replace(/```[\s\S]*?```/g, '');
}

function normalizeHeadingTitle(raw: string): string {
  return raw
    .replace(/^[^a-zA-Z0-9\u4e00-\u9fff]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function truncateClean(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  const sliced = trimmed.slice(0, maxLen - 1);
  const lastBreak = Math.max(
    sliced.lastIndexOf(' '),
    sliced.lastIndexOf('。'),
    sliced.lastIndexOf('；'),
    sliced.lastIndexOf('，'),
  );
  const cut = lastBreak >= Math.floor(maxLen * 0.6) ? sliced.slice(0, lastBreak) : sliced;
  return `${cut.replace(/[,;:—–\-\s]+$/, '')}…`;
}

function cleanLineText(line: string): string {
  return line
    .replace(/^([-*]|\d+\.)\s+/, '')
    .replace(/^\[[ xX]\]\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBullets(text: string, limit: number): string[] {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!(/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed))) continue;
    const cleaned = cleanLineText(trimmed);
    if (cleaned.length < 4) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(truncateClean(cleaned, 200));
    if (items.length >= limit) break;
  }
  return items;
}

function extractParagraphs(text: string): string[] {
  return text
    .split(/\r?\n\r?\n+/)
    .map((block) =>
      block
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#') && !/^([-*]|\d+\.)\s+/.test(line))
        .join(' ')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((block) => block.length >= 12);
}

function splitSections(body: string): ParsedSection[] {
  const headingRegex = /^##\s+(.+?)\s*$/gm;
  const matches = [...body.matchAll(headingRegex)];
  const sections: ParsedSection[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    if (!current || current.index === undefined) continue;
    const next = matches[i + 1];
    const start = current.index + current[0].length;
    const end = next?.index ?? body.length;
    const title = (current[1] ?? '').trim();
    sections.push({
      title,
      normalizedTitle: normalizeHeadingTitle(title),
      body: body.slice(start, end).trim(),
    });
  }
  return sections;
}

function matchesAnyPattern(normalizedTitle: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => normalizedTitle.includes(pattern));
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

function escapeYamlString(value: string): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (/[:#[\]{}&*!|>'"%@`]/.test(clean)) {
    return `"${clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return clean;
}

export function convertExternalAgentMarkdown(raw: string, options: ConvertAdvisorOptions): string {
  const { frontmatter, body } = stripFrontmatter(raw);
  const cleanBody = stripFencedCodeBlocks(body);
  const headingMatch = cleanBody.match(/^#\s+(.+)$/m);
  const fallbackBase = extractBaseName(options.sourceName);
  const id = toKebabId(options.id ?? frontmatter['id'] ?? fallbackBase);
  const rawHeadingName = headingMatch?.[1]
    ? headingMatch[1].replace(/^[^a-zA-Z0-9\u4e00-\u9fff]+/, '').trim()
    : undefined;
  const name = truncateClean(frontmatter['name'] ?? rawHeadingName ?? fallbackBase, 80);
  const domain = toKebabId(options.domain ?? frontmatter['domain'] ?? 'engineering').slice(0, 40);
  const mode: AdvisorMode = options.mode ?? 'advisory';

  const sections = splitSections(cleanBody);
  const missionSections = sections.filter((s) =>
    matchesAnyPattern(s.normalizedTitle, MISSION_HEADING_PATTERNS),
  );
  const rulesSections = sections.filter((s) =>
    matchesAnyPattern(s.normalizedTitle, RULES_HEADING_PATTERNS),
  );
  const checklistSections = sections.filter((s) =>
    matchesAnyPattern(s.normalizedTitle, CHECKLIST_HEADING_PATTERNS),
  );

  const missionParagraphs = missionSections.flatMap((s) => extractParagraphs(s.body));
  const missionBullets = missionSections.flatMap((s) => extractBullets(s.body, 3));
  const fallbackParagraphs = extractParagraphs(cleanBody);

  const summary = truncateClean(
    frontmatter['summary'] ??
      frontmatter['description'] ??
      missionParagraphs[0] ??
      fallbackParagraphs[0] ??
      `${name}领域专家顾问`,
    220,
  );

  const missionSource =
    missionParagraphs[0] ??
    (missionBullets.length > 0 ? missionBullets.slice(0, 2).join('；') : undefined) ??
    fallbackParagraphs[0] ??
    summary;
  const mission = truncateClean(missionSource, 420);

  const structuredRules = rulesSections.flatMap((s) => extractBullets(s.body, 8)).slice(0, 8);
  const structuredChecklist = checklistSections
    .flatMap((s) => extractBullets(s.body, 8))
    .slice(0, 8);

  const fallbackBullets = extractBullets(cleanBody, 14);
  const criticalRules =
    structuredRules.length > 0
      ? structuredRules
      : fallbackBullets.length > 0
        ? fallbackBullets.slice(0, 6)
        : ['严格基于已核对的上下文给出结论，未验证假设须明确标注。'];

  const ruleSet = new Set(criticalRules.map((item) => item.toLowerCase()));
  const checklist = (
    structuredChecklist.length > 0 ? structuredChecklist : fallbackBullets.slice(6, 12)
  )
    .filter((item) => !ruleSet.has(item.toLowerCase()))
    .slice(0, 8);

  const triggers = (options.triggers ?? [])
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);

  const lines = [
    '---',
    `id: ${id}`,
    `name: ${escapeYamlString(name)}`,
    `domain: ${domain}`,
    `mode: ${mode}`,
    `summary: ${escapeYamlString(summary)}`,
    ...(triggers.length > 0 ? [`triggers: [${triggers.map(escapeYamlString).join(', ')}]`] : []),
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

export function normalizeGithubRawUrl(input: string): string {
  const match = input.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  if (!match) return input;
  return `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}`;
}
