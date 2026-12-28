/**
 * @file 定义已知可导入 GitHub 开源顾问/Skill 仓库目录及远程检索、预览、导入契约。
 * @implementation 零 Node 依赖纯模块，供前后端共用仓库元数据、域名推断与 Zod 请求/响应校验。
 * @updated 2026-12-11T07:25:00-08:00
 */
import { z } from 'zod';
import {
  advisorDefinitionSchema,
  advisorModeSchema,
  type AdvisorCatalogItem,
  type AdvisorCatalogResponse,
  type AdvisorMode,
} from './schema.js';

export interface KnownGithubAdvisorRepo {
  id: string;
  label: string;
  owner: string;
  repo: string;
  branch: string;
  license: string;
  description: string;
  url: string;
  /** 仅匹配属于顾问/Skill 的路径前缀或正则模式 */
  includePatterns: readonly string[];
  excludeFileNames: readonly string[];
}

export const KNOWN_ADVISOR_REPOS: readonly KnownGithubAdvisorRepo[] = [
  {
    id: 'agency-agents-zh',
    label: 'agency-agents-zh (中文)',
    owner: 'jnMetaCode',
    repo: 'agency-agents-zh',
    branch: 'main',
    license: 'MIT',
    description: '270+ 中文专业角色库（工程、设计、安全、产品、金融等 20+ 领域）',
    url: 'https://github.com/jnMetaCode/agency-agents-zh',
    includePatterns: [
      '^(academic|design|engineering|finance|game-development|gis|healthcare|hr|legal|marketing|paid-media|product|project-management|research|sales|security|spatial-computing|specialized|strategy|supply-chain|support|testing)/.+\\.md$',
    ],
    excludeFileNames: ['README.md', 'CONTRIBUTING.md', 'SECURITY.md'],
  },
  {
    id: 'agency-agents',
    label: 'agency-agents (EN)',
    owner: 'msitarzewski',
    repo: 'agency-agents',
    branch: 'main',
    license: 'MIT',
    description: '英文原版全领域专业角色库（工程、设计、安全、测试与产品）',
    url: 'https://github.com/msitarzewski/agency-agents',
    includePatterns: [
      '^(engineering|design|security|product|testing|academic|marketing|sales|support|strategy|specialized|game-development|spatial-computing)/.+\\.md$',
    ],
    excludeFileNames: ['README.md', 'CONTRIBUTING.md', 'SECURITY.md'],
  },
  {
    id: 'anthropics-skills',
    label: 'Anthropic Official Skills',
    owner: 'anthropics',
    repo: 'skills',
    branch: 'main',
    license: 'Apache-2.0',
    description:
      'Anthropic 官方 Agent Skills（含 frontend-design、web-artifacts-builder 等高质量设计/工程技能）',
    url: 'https://github.com/anthropics/skills',
    includePatterns: ['^skills/[^/]+/SKILL\.md$'],
    excludeFileNames: ['README.md', 'CONTRIBUTING.md', 'SECURITY.md'],
  },
  {
    id: 'vercel-agent-skills',
    label: 'Vercel Agent Skills',
    owner: 'vercel-labs',
    repo: 'agent-skills',
    branch: 'main',
    license: 'MIT',
    description:
      'Vercel 官方 Agent Skills（含 web-design-guidelines、react-best-practices 等前端规范）',
    url: 'https://github.com/vercel-labs/agent-skills',
    includePatterns: ['^skills/[^/]+/SKILL\.md$'],
    excludeFileNames: ['README.md', 'CONTRIBUTING.md', 'SECURITY.md'],
  },
];

export interface GithubAdvisorSearchItem {
  repoId: string;
  repoLabel: string;
  path: string;
  title: string;
  category: string;
  suggestedDomain: string;
  blobUrl: string;
  rawUrl: string;
}

export interface GithubAdvisorSearchResponse {
  repos: readonly KnownGithubAdvisorRepo[];
  items: GithubAdvisorSearchItem[];
  totalMatched: number;
  warnings: string[];
}

export const knownGithubAdvisorRepoSchema: z.ZodType<KnownGithubAdvisorRepo> = z.object({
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

export const githubAdvisorSearchItemSchema: z.ZodType<GithubAdvisorSearchItem> = z.object({
  repoId: z.string(),
  repoLabel: z.string(),
  path: z.string(),
  title: z.string(),
  category: z.string(),
  suggestedDomain: z.string(),
  blobUrl: z.string(),
  rawUrl: z.string(),
});

export const githubAdvisorSearchResponseSchema: z.ZodType<GithubAdvisorSearchResponse> = z.object({
  repos: z.array(knownGithubAdvisorRepoSchema),
  items: z.array(githubAdvisorSearchItemSchema),
  totalMatched: z.number(),
  warnings: z.array(z.string()),
});

export const githubAdvisorPreviewInputSchema = z.strictObject({
  url: z.string().trim().min(1).max(500),
  id: z.string().trim().min(1).max(80).optional(),
  domain: z.string().trim().min(1).max(40).optional(),
  mode: z.enum(['advisory', 'execution']).optional(),
});

export type GithubAdvisorPreviewInput = z.infer<typeof githubAdvisorPreviewInputSchema>;

export interface GithubAdvisorPreviewResponse {
  rawUrl: string;
  markdown: string;
  estimatedTokens: number;
  frontmatter: {
    id: string;
    name: string;
    domain: string;
    mode: AdvisorMode;
    summary: string;
    triggers: string[];
  };
  sections: {
    mission: string;
    criticalRules: string[];
    checklist: string[];
  };
}

export const githubAdvisorPreviewResponseSchema: z.ZodType<GithubAdvisorPreviewResponse> = z.object(
  {
    rawUrl: z.string(),
    markdown: z.string(),
    estimatedTokens: z.number(),
    frontmatter: z.object({
      id: z.string(),
      name: z.string(),
      domain: z.string(),
      mode: advisorModeSchema,
      summary: z.string(),
      triggers: z.array(z.string()),
    }),
    sections: z.object({
      mission: z.string(),
      criticalRules: z.array(z.string()),
      checklist: z.array(z.string()),
    }),
  },
);

export const advisorImportInputSchema = z.strictObject({
  markdown: z.string().trim().min(10).max(120_000),
  target: z.enum(['user', 'project']),
  projectId: z.string().trim().min(1).max(120).optional(),
  overwrite: z.boolean().optional(),
});

export type AdvisorImportInput = z.infer<typeof advisorImportInputSchema>;

export interface AdvisorImportResponse {
  item: AdvisorCatalogItem;
  savedPath: string;
}

export const advisorImportResponseSchema: z.ZodType<AdvisorImportResponse> = z.object({
  item: advisorDefinitionSchema,
  savedPath: z.string(),
});

const KNOWN_ADVISOR_DOMAINS = new Set([
  'academic',
  'design',
  'engineering',
  'finance',
  'game-development',
  'gis',
  'healthcare',
  'hr',
  'legal',
  'marketing',
  'paid-media',
  'product',
  'project-management',
  'research',
  'sales',
  'security',
  'spatial-computing',
  'specialized',
  'strategy',
  'supply-chain',
  'support',
  'testing',
]);

export function inferAdvisorDomainFromPath(path: string): string {
  const lower = path.toLowerCase();
  const topDir = lower.split('/')[0] ?? '';
  if (KNOWN_ADVISOR_DOMAINS.has(topDir)) return topDir;
  if (/(security|appsec|threat|auth|secrets|audit)/.test(lower)) return 'security';
  if (/(design|ui-|ux-|accessibility|a11y|frontend-design)/.test(lower)) return 'design';
  if (/(product|sprint|feedback|pm\b)/.test(lower)) return 'product';
  if (/(data-|analytics|sql|bi-|etl|warehouse)/.test(lower)) return 'analytics';
  if (/(testing|qa-|test-|reality-checker|playwright|benchmark)/.test(lower)) return 'testing';
  return 'engineering';
}

export function formatGithubFileTitle(path: string): string {
  const segments = path.split('/');
  const fileName = segments.pop() ?? path;
  const base =
    fileName.toUpperCase() === 'SKILL.MD' && segments.length > 0
      ? (segments[segments.length - 1] ?? fileName)
      : fileName.replace(/\.md$/i, '');
  return base
    .replace(
      /^(engineering|design|security|testing|product|academic|marketing|finance|hr|legal|sales|support|strategy|specialized|research|healthcare|gis|paid-media|project-management|supply-chain|game-development|spatial-computing)-/i,
      '',
    )
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function matchKnownGithubRepoPaths(
  repo: KnownGithubAdvisorRepo,
  paths: readonly string[],
): GithubAdvisorSearchItem[] {
  const regexes = repo.includePatterns.map((pattern) => new RegExp(pattern, 'i'));
  const excluded = new Set(repo.excludeFileNames.map((name) => name.toLowerCase()));
  const items: GithubAdvisorSearchItem[] = [];

  for (const path of paths) {
    const fileName = (path.split('/').pop() ?? '').toLowerCase();
    if (excluded.has(fileName)) continue;
    if (!regexes.some((rx) => rx.test(path))) continue;
    const category = path.split('/').slice(0, -1).join(' / ') || repo.label;
    items.push({
      repoId: repo.id,
      repoLabel: repo.label,
      path,
      title: formatGithubFileTitle(path),
      category,
      suggestedDomain: inferAdvisorDomainFromPath(path),
      blobUrl: `https://github.com/${repo.owner}/${repo.repo}/blob/${repo.branch}/${path}`,
      rawUrl: `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${repo.branch}/${path}`,
    });
  }

  return items;
}

export function mergeImportedAdvisorIntoCatalog(
  previous: AdvisorCatalogResponse | undefined,
  imported: AdvisorCatalogItem,
  workspaceFree: boolean,
): AdvisorCatalogResponse | undefined {
  if (!previous) return previous;
  if (workspaceFree && (imported.source === 'project' || imported.mode !== 'advisory')) {
    return previous;
  }
  const withoutOld = previous.items.filter((item) => item.id !== imported.id);
  const items = [...withoutOld, imported].sort(
    (a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name, 'zh-CN'),
  );
  return { ...previous, items };
}
