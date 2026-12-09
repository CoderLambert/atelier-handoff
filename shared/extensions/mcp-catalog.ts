/**
 * @file 提供内置精选 MCP 市场目录及纯过滤/排序逻辑。
 * @implementation 维护经官方 MCP Registry 实测兼容的分类推荐清单，支持关键词/分类检索、GitHub 链接识别与兼容优先排序。
 * @updated 2026-12-09T01:22:00-06:00
 */
import type { PublicEntry } from './public-extensions.js';

export type McpMarketCategory =
  | 'docs-search'
  | 'dev-engineering'
  | 'browser-automation'
  | 'database-data'
  | 'collaboration-docs'
  | 'cloud-ops';

export type McpTransportHint = 'http' | 'stdio';
export type McpAuthHint = 'none' | 'api-key' | 'oauth';

export interface McpCuratedItem {
  readonly id: string;
  readonly source: string;
  readonly title: string;
  readonly publisher: string;
  readonly category: McpMarketCategory;
  readonly transportHint: McpTransportHint;
  readonly authHint: McpAuthHint;
  readonly summaryZh: string;
  readonly summaryEn: string;
  readonly tags: readonly string[];
  readonly official: boolean;
}

export const MCP_MARKET_CATEGORIES: readonly McpMarketCategory[] = [
  'docs-search',
  'dev-engineering',
  'browser-automation',
  'database-data',
  'collaboration-docs',
  'cloud-ops',
] as const;

export const MCP_CURATED_CATALOG: readonly McpCuratedItem[] = [
  // 文档与检索
  {
    id: 'io.github.upstash/context7',
    source: 'registry:=io.github.upstash/context7',
    title: 'Context7',
    publisher: 'Upstash',
    category: 'docs-search',
    transportHint: 'stdio',
    authHint: 'api-key',
    summaryZh: '实时拉取主流开源库最新版官方文档与代码示例，减少过时 API 幻觉。',
    summaryEn: 'Fetch up-to-date, version-specific documentation and code examples for libraries.',
    tags: ['docs', 'documentation', 'library', 'upstash', '文档', '代码库'],
    official: true,
  },
  {
    id: 'ai.exa/exa',
    source: 'registry:=ai.exa/exa',
    title: 'Exa Search',
    publisher: 'Exa',
    category: 'docs-search',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: '面向 AI 的语义网页搜索、正文抓取与多步深度研究远程服务。',
    summaryEn: 'Official Exa remote MCP for semantic web search, content fetching, and research.',
    tags: ['search', 'web', 'research', 'exa', '搜索', '研究'],
    official: true,
  },
  {
    id: 'io.github.brave/brave-search-mcp-server',
    source: 'registry:=io.github.brave/brave-search-mcp-server',
    title: 'Brave Search',
    publisher: 'Brave',
    category: 'docs-search',
    transportHint: 'stdio',
    authHint: 'api-key',
    summaryZh: '基于 Brave 独立索引的网页、图片、新闻与 AI 摘要检索服务。',
    summaryEn: 'Official Brave Search MCP for web, image, news, and AI summary queries.',
    tags: ['search', 'web', 'news', 'brave', '搜索', '新闻'],
    official: true,
  },
  {
    id: 'io.github.tavily-ai/tavily-mcp',
    source: 'registry:=io.github.tavily-ai/tavily-mcp',
    title: 'Tavily Search',
    publisher: 'Tavily',
    category: 'docs-search',
    transportHint: 'stdio',
    authHint: 'api-key',
    summaryZh: '专为 Agent 优化的实时网页搜索与内容抽取服务，适合调研与事实核验。',
    summaryEn: 'Real-time web search and extraction optimized for AI agents via Tavily.',
    tags: ['search', 'web', 'research', 'tavily', '搜索', '调研'],
    official: true,
  },
  {
    id: 'io.github.firecrawl/firecrawl-mcp-server',
    source: 'registry:=io.github.firecrawl/firecrawl-mcp-server',
    title: 'Firecrawl',
    publisher: 'Firecrawl',
    category: 'docs-search',
    transportHint: 'stdio',
    authHint: 'api-key',
    summaryZh: '抓取动态网页、全站爬取并转换为干净 Markdown 与结构化数据。',
    summaryEn: 'Scrape, crawl, and extract structured web content into clean Markdown.',
    tags: ['scrape', 'crawl', 'markdown', 'firecrawl', '爬虫', '网页抓取'],
    official: true,
  },
  {
    id: 'com.microsoft/microsoft-learn-mcp',
    source: 'registry:=com.microsoft/microsoft-learn-mcp',
    title: 'Microsoft Learn',
    publisher: 'Microsoft',
    category: 'docs-search',
    transportHint: 'http',
    authHint: 'none',
    summaryZh: '微软官方技术文档远程 MCP，实时检索 Azure、TypeScript、.NET 与官方示例。',
    summaryEn: 'Official Microsoft Learn MCP for real-time Microsoft docs and code samples.',
    tags: ['docs', 'microsoft', 'azure', 'typescript', 'dotnet', '文档'],
    official: true,
  },

  // 开发与工程
  {
    id: 'io.github.modelcontextprotocol/server-sequential-thinking',
    source: 'registry:=io.github.modelcontextprotocol/server-sequential-thinking',
    title: 'Sequential Thinking',
    publisher: 'Model Context Protocol',
    category: 'dev-engineering',
    transportHint: 'stdio',
    authHint: 'none',
    summaryZh: 'MCP 官方分步推理参考服务，支持复杂问题拆解、反思修正与分支探索。',
    summaryEn: 'Official MCP reference server for structured, revisable step-by-step reasoning.',
    tags: ['thinking', 'reasoning', 'planning', 'mcp', '推理', '规划'],
    official: true,
  },
  {
    id: 'io.github.modelcontextprotocol/server-memory',
    source: 'registry:=io.github.modelcontextprotocol/server-memory',
    title: 'Knowledge Graph Memory',
    publisher: 'Model Context Protocol',
    category: 'dev-engineering',
    transportHint: 'stdio',
    authHint: 'none',
    summaryZh: 'MCP 官方本地知识图谱记忆服务，以实体与关系持久化跨会话上下文。',
    summaryEn: 'Official MCP persistent memory server backed by a local entity knowledge graph.',
    tags: ['memory', 'knowledge-graph', 'context', 'mcp', '记忆', '知识图谱'],
    official: true,
  },
  {
    id: 'com.figma.mcp/mcp',
    source: 'registry:=com.figma.mcp/mcp',
    title: 'Figma',
    publisher: 'Figma',
    category: 'dev-engineering',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'Figma 官方远程 MCP，直接读取设计稿节点、布局与样式变量辅助前端还原。',
    summaryEn:
      'Official Figma MCP bringing design context, nodes, and tokens into coding workflows.',
    tags: ['design', 'ui', 'figma', 'css', 'frontend', '设计稿', '前端'],
    official: true,
  },
  {
    id: 'com.postman/postman-mcp-server',
    source: 'registry:=com.postman/postman-mcp-server',
    title: 'Postman',
    publisher: 'Postman',
    category: 'dev-engineering',
    transportHint: 'stdio',
    authHint: 'api-key',
    summaryZh: 'Postman 官方 MCP，访问接口集合、环境变量与 OpenAPI 规范辅助联调。',
    summaryEn: 'Official Postman MCP for inspecting collections, environments, and API specs.',
    tags: ['api', 'http', 'testing', 'postman', '接口', '调试'],
    official: true,
  },
  {
    id: 'io.github.Dave-London/pare-docker',
    source: 'registry:=io.github.Dave-London/pare-docker',
    title: 'Docker (Pare)',
    publisher: 'Pare Tools',
    category: 'dev-engineering',
    transportHint: 'stdio',
    authHint: 'none',
    summaryZh: '将本地 Docker 常用操作（ps、images、logs、build、compose）输出为结构化 JSON。',
    summaryEn:
      'Structured local Docker operations (ps, images, logs, build, compose) as typed JSON.',
    tags: ['docker', 'container', 'devops', 'compose', '容器', '运维'],
    official: false,
  },

  // 浏览器与自动化
  {
    id: 'io.github.microsoft/playwright-mcp',
    source: 'registry:=io.github.microsoft/playwright-mcp',
    title: 'Playwright',
    publisher: 'Microsoft',
    category: 'browser-automation',
    transportHint: 'stdio',
    authHint: 'none',
    summaryZh: '微软官方 Playwright MCP，基于无障碍树驱动真实浏览器操作、调试与 E2E 验证。',
    summaryEn:
      'Official Microsoft Playwright MCP for structured browser automation and E2E testing.',
    tags: ['browser', 'playwright', 'e2e', 'automation', 'testing', '浏览器', '自动化'],
    official: true,
  },
  {
    id: 'io.github.browserbase/mcp-server-browserbase',
    source: 'registry:=io.github.browserbase/mcp-server-browserbase',
    title: 'Browserbase',
    publisher: 'Browserbase',
    category: 'browser-automation',
    transportHint: 'stdio',
    authHint: 'api-key',
    summaryZh: 'Browserbase 官方云浏览器自动化服务，结合 Stagehand 执行云端网页操作与抓取。',
    summaryEn: 'Official Browserbase MCP for cloud browser sessions and Stagehand web automation.',
    tags: ['browser', 'cloud', 'stagehand', 'browserbase', '云浏览器', '自动化'],
    official: true,
  },

  // 数据库与数据
  {
    id: 'com.supabase/mcp',
    source: 'registry:=com.supabase/mcp',
    title: 'Supabase',
    publisher: 'Supabase',
    category: 'database-data',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'Supabase 官方远程 MCP，支持表结构检查、SQL 查询、迁移与边缘函数管理。',
    summaryEn:
      'Official Supabase MCP for SQL queries, schema inspection, migrations, and project ops.',
    tags: ['database', 'postgres', 'sql', 'supabase', '数据库'],
    official: true,
  },
  {
    id: 'io.github.arifulislamat/database-mcp-sqlite',
    source: 'registry:=io.github.arifulislamat/database-mcp-sqlite',
    title: 'SQLite',
    publisher: 'Database MCP',
    category: 'database-data',
    transportHint: 'stdio',
    authHint: 'none',
    summaryZh: '本地 SQLite 安全查询服务，默认只读并提供行数上限与语句超时保护。',
    summaryEn:
      'Safe local SQLite MCP server with read-only default, row caps, and statement timeouts.',
    tags: ['database', 'sqlite', 'sql', 'local', '数据库', '本地'],
    official: false,
  },

  // 协作与知识库
  {
    id: 'com.notion/mcp',
    source: 'registry:=com.notion/mcp',
    title: 'Notion',
    publisher: 'Notion',
    category: 'collaboration-docs',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'Notion 官方远程 MCP，搜索、阅读并更新工作区页面与数据库条目。',
    summaryEn: 'Official Notion MCP to search, read, and update workspace pages and databases.',
    tags: ['notes', 'wiki', 'docs', 'notion', '知识库', '笔记'],
    official: true,
  },
  {
    id: 'app.linear/linear',
    source: 'registry:=app.linear/linear',
    title: 'Linear',
    publisher: 'Linear',
    category: 'collaboration-docs',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'Linear 官方远程 MCP，查询、创建与跟进 Issue、项目周期和团队文档。',
    summaryEn: 'Official Linear MCP for finding and managing issues, projects, and documents.',
    tags: ['issues', 'tickets', 'project', 'linear', '工单', '项目管理'],
    official: true,
  },
  {
    id: 'com.atlassian/atlassian-mcp-server',
    source: 'registry:=com.atlassian/atlassian-mcp-server',
    title: 'Atlassian (Jira & Confluence)',
    publisher: 'Atlassian',
    category: 'collaboration-docs',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'Atlassian 官方远程 MCP，打通 Jira 工单、Confluence 文档与 Loom 协作流。',
    summaryEn: 'Official Atlassian MCP connecting Jira, Confluence, and Loom workflows.',
    tags: ['jira', 'confluence', 'atlassian', 'wiki', '工单', '文档'],
    official: true,
  },

  // 云服务与产品运营
  {
    id: 'com.vercel/vercel-mcp',
    source: 'registry:=com.vercel/vercel-mcp',
    title: 'Vercel',
    publisher: 'Vercel',
    category: 'cloud-ops',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'Vercel 官方远程 MCP，查看项目部署状态、构建日志与预览环境配置。',
    summaryEn: 'Official Vercel MCP for inspecting deployments, build logs, and project settings.',
    tags: ['deploy', 'hosting', 'frontend', 'vercel', '部署', '云服务'],
    official: true,
  },
  {
    id: 'com.cloudflare.mcp/mcp',
    source: 'registry:=com.cloudflare.mcp/mcp',
    title: 'Cloudflare Docs',
    publisher: 'Cloudflare',
    category: 'cloud-ops',
    transportHint: 'http',
    authHint: 'none',
    summaryZh: 'Cloudflare 官方文档远程 MCP，实时检索 Workers、Pages、R2 与 D1 技术文档。',
    summaryEn: 'Official Cloudflare Docs MCP for Workers, Pages, R2, D1, and edge services.',
    tags: ['cloudflare', 'workers', 'edge', 'docs', '云服务', '文档'],
    official: true,
  },
  {
    id: 'com.posthog/mcp',
    source: 'registry:=com.posthog/mcp',
    title: 'PostHog',
    publisher: 'PostHog',
    category: 'cloud-ops',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'PostHog 官方远程 MCP，查询产品指标、Feature Flags、A/B 实验与线上错误。',
    summaryEn:
      'Official PostHog MCP for product analytics, feature flags, experiments, and errors.',
    tags: ['analytics', 'flags', 'errors', 'posthog', '埋点', '数据分析'],
    official: true,
  },
  {
    id: 'com.stripe/mcp',
    source: 'registry:=com.stripe/mcp',
    title: 'Stripe',
    publisher: 'Stripe',
    category: 'cloud-ops',
    transportHint: 'http',
    authHint: 'oauth',
    summaryZh: 'Stripe 官方远程 MCP，查询和管理客户、商品、订阅账单与支付集成。',
    summaryEn: 'Official Stripe MCP for customers, products, billing, and payment workflows.',
    tags: ['payments', 'billing', 'stripe', '支付', '账单'],
    official: true,
  },
];

export function isGithubMcpUrl(input: string): boolean {
  return /^https:\/\/(?:github\.com|raw\.githubusercontent\.com)\//i.test(input.trim());
}

export function filterCuratedMcpCatalog(
  query: string,
  category: McpMarketCategory | '',
): McpCuratedItem[] {
  const normalized = query.trim().toLocaleLowerCase();
  return MCP_CURATED_CATALOG.filter((item) => {
    if (category && item.category !== category) return false;
    if (!normalized) return true;
    const haystack = [
      item.title,
      item.id,
      item.publisher,
      item.summaryZh,
      item.summaryEn,
      ...item.tags,
    ]
      .join(' ')
      .toLocaleLowerCase();
    return haystack.includes(normalized);
  });
}

export function sortMcpPreviewEntries(entries: readonly PublicEntry[]): PublicEntry[] {
  return [...entries].sort((a, b) => Number(Boolean(a.issue)) - Number(Boolean(b.issue)));
}
