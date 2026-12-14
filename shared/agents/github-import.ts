/**
 * @file 定义已知可导入 GitHub 智能体/Subagent 仓库目录及 Markdown 解析契约。
 * @implementation 零 Node 依赖纯模块，供前后端共用仓库元数据、路径筛选及 AgentConfig 草稿解析。
 * @updated 2026-12-11T07:15:00-08:00
 */
import { z } from 'zod';
import { agentCapabilities, type AgentCapability, type Mode } from '../agents.js';

export interface KnownGithubAgentRepo {
  id: string;
  label: string;
  owner: string;
  repo: string;
  branch: string;
  license: string;
  description: string;
  url: string;
  includePatterns: readonly string[];
  excludeFileNames: readonly string[];
}

export const KNOWN_AGENT_REPOS: readonly KnownGithubAgentRepo[] = [
  {
    id: 'awesome-subagents',
    label: 'awesome-subagents',
    owner: 'VoltAgent',
    repo: 'awesome-claude-code-subagents',
    branch: 'main',
    license: 'MIT',
    description: '100+ 细分技术栈与专项工程 Subagent 合集',
    url: 'https://github.com/VoltAgent/awesome-claude-code-subagents',
    includePatterns: ['^categories/[^/]+/.+\\.md$'],
    excludeFileNames: ['README.md'],
  },
  {
    id: 'wshobson-agents',
    label: 'wshobson/agents',
    owner: 'wshobson',
    repo: 'agents',
    branch: 'main',
    license: 'MIT',
    description: '插件化多领域专项执行 Agent 提示词集合',
    url: 'https://github.com/wshobson/agents',
    includePatterns: ['^plugins/[^/]+/agents/.+\\.md$'],
    excludeFileNames: ['README.md', 'CHANGELOG.md'],
  },
];

export interface GithubAgentSearchItem {
  repoId: string;
  repoLabel: string;
  path: string;
  title: string;
  category: string;
  blobUrl: string;
  rawUrl: string;
}

export interface GithubAgentSearchResponse {
  repos: readonly KnownGithubAgentRepo[];
  items: GithubAgentSearchItem[];
  totalMatched: number;
  warnings: string[];
}

export const knownGithubAgentRepoSchema: z.ZodType<KnownGithubAgentRepo> = z.object({
  id: z.string(),
  label: z.string(),
  owner: z.string(),
  repo: z.string(),
  branch: z.string(),
  license: z.string(),
  description: z.string(),
  url: z.string(),
  includePatterns: z.array(z.string()),
  excludeFileNames: z.array(z.string()),
});

export const githubAgentSearchItemSchema: z.ZodType<GithubAgentSearchItem> = z.object({
  repoId: z.string(),
  repoLabel: z.string(),
  path: z.string(),
  title: z.string(),
  category: z.string(),
  blobUrl: z.string(),
  rawUrl: z.string(),
});

export const githubAgentSearchResponseSchema: z.ZodType<GithubAgentSearchResponse> = z.object({
  repos: z.array(knownGithubAgentRepoSchema),
  items: z.array(githubAgentSearchItemSchema),
  totalMatched: z.number(),
  warnings: z.array(z.string()),
});

export const githubAgentPreviewInputSchema = z.strictObject({
  url: z.string().trim().min(1).max(500),
});

export type GithubAgentPreviewInput = z.infer<typeof githubAgentPreviewInputSchema>;

export interface GithubAgentPreviewResponse {
  rawUrl: string;
  name: string;
  description: string;
  instructions: string;
  mode: Mode;
  capabilities: AgentCapability[];
  estimatedTokens: number;
}

export const githubAgentPreviewResponseSchema: z.ZodType<GithubAgentPreviewResponse> = z.object({
  rawUrl: z.string(),
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  mode: z.enum(['readonly', 'edit']),
  capabilities: z.array(z.enum(agentCapabilities)),
  estimatedTokens: z.number(),
});

function formatAgentTitleFromPath(path: string): string {
  const fileName = path.split('/').pop() ?? path;
  const base = fileName.replace(/\.md$/i, '');
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function matchKnownGithubAgentPaths(
  repo: KnownGithubAgentRepo,
  paths: readonly string[],
): GithubAgentSearchItem[] {
  const regexes = repo.includePatterns.map((pattern) => new RegExp(pattern, 'i'));
  const excluded = new Set(repo.excludeFileNames.map((name) => name.toLowerCase()));
  const items: GithubAgentSearchItem[] = [];

  for (const path of paths) {
    const fileName = (path.split('/').pop() ?? '').toLowerCase();
    if (excluded.has(fileName)) continue;
    if (!regexes.some((rx) => rx.test(path))) continue;
    const category = path.split('/').slice(0, -1).join(' / ') || repo.label;
    items.push({
      repoId: repo.id,
      repoLabel: repo.label,
      path,
      title: formatAgentTitleFromPath(path),
      category,
      blobUrl: `https://github.com/${repo.owner}/${repo.repo}/blob/${repo.branch}/${path}`,
      rawUrl: `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${repo.branch}/${path}`,
    });
  }

  return items;
}

function parseFrontmatterBlock(raw: string): {
  meta: Record<string, string>;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: normalized.trim() };
  const meta: Record<string, string> = {};
  for (const line of (match[1] ?? '').split('\n')) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
    const rawKey = kv?.[1];
    const rawVal = kv?.[2];
    if (!rawKey || rawVal === undefined) continue;
    const key = rawKey.toLowerCase();
    const value = rawVal.trim().replace(/^["']|["']$/g, '');
    if (value) meta[key] = value;
  }
  return { meta, body: (match[2] ?? '').trim() };
}

function sanitizeSingleLine(value: string, maxLen: number): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function parseGithubAgentMarkdown(
  rawMarkdown: string,
  sourcePath: string,
): Omit<GithubAgentPreviewResponse, 'rawUrl'> {
  const { meta, body } = parseFrontmatterBlock(rawMarkdown);
  const headingMatch = body.match(/^#\s+(.+)$/m);
  const fallbackName = formatAgentTitleFromPath(sourcePath) || 'Imported Agent';
  const rawName = meta.name || headingMatch?.[1]?.trim() || fallbackName;
  const name = sanitizeSingleLine(rawName, 80) || 'Imported Agent';

  let rawDescription = meta.description || '';
  if (!rawDescription) {
    const firstParagraph = body
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .find((block) => block && !block.startsWith('#') && !block.startsWith('```'));
    rawDescription = firstParagraph ?? '';
  }
  const description = sanitizeSingleLine(rawDescription, 1000);

  const instructions = (body || rawMarkdown.trim()).slice(0, 32_000).trim() || name;
  const toolsHint = (meta.tools ?? '').toLowerCase();
  const wantsEdit = /\b(edit|write|bash|notebookedit|multiedit)\b/.test(toolsHint);
  const mode: Mode = wantsEdit ? 'edit' : 'readonly';
  const capabilities: AgentCapability[] = wantsEdit
    ? ['read', 'search', 'context', 'write', 'command']
    : ['read', 'search', 'context'];

  return {
    name,
    description,
    instructions,
    mode,
    capabilities,
    estimatedTokens: Math.max(1, Math.ceil(instructions.length / 3.2)),
  };
}
