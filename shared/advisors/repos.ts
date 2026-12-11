/**
 * @file 定义已知可导入 GitHub 开源顾问/Skill 仓库目录及远程检索、预览、导入契约。
 * @implementation 零 Node 依赖纯模块，供前后端共用仓库元数据、域名推断与 Zod 请求/响应校验。
 * @updated 2026-12-11T05:58:00-08:00
 */
import { z } from 'zod';
import type { AdvisorCatalogItem, AdvisorCatalogResponse, AdvisorMode } from './schema.js';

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
    id: 'agency-agents',
    label: 'agency-agents',
    owner: 'msitarzewski',
    repo: 'agency-agents',
    branch: 'main',
    license: 'MIT',
    description: '工程、设计、安全、测试与产品全领域专业角色库',
    url: 'https://github.com/msitarzewski/agency-agents',
    includePatterns: [
      '^(engineering|design|security|product|testing|academic|marketing|sales|support|strategy|specialized|game-development|spatial-computing)/.+\\.md$',
    ],
    excludeFileNames: ['README.md', 'CONTRIBUTING.md', 'SECURITY.md'],
  },
  {
    id: 'superpowers',
    label: 'superpowers',
    owner: 'obra',
    repo: 'superpowers',
    branch: 'main',
    license: 'MIT',
    description: '系统化调试、TDD 与完成前验证等工程方法论 Skill',
    url: 'https://github.com/obra/superpowers',
    includePatterns: ['^skills/[^/]+/SKILL\\.md$'],
    excludeFileNames: ['README.md'],
  },
  {
    id: 'awesome-subagents',
    label: 'awesome-subagents',
    owner: 'VoltAgent',
    repo: 'awesome-claude-code-subagents',
    branch: 'main',
    license: 'MIT',
    description: '100+ 细分技术栈与专项工程子智能体合集',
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
    description: '插件化多领域专家 Agent 与专业工作流提示词',
    url: 'https://github.com/wshobson/agents',
    includePatterns: ['^plugins/[^/]+/(agents|skills)/.+\\.md$'],
    excludeFileNames: ['README.md', 'CHANGELOG.md'],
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

export function inferAdvisorDomainFromPath(path: string): string {
  const lower = path.toLowerCase();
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
    .replace(/^(engineering|design|security|testing|product|academic|marketing)-/i, '')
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
