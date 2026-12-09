/**
 * @file 提供 MCP 市场的分类图标、文案键与传输配置格式化辅助。
 * @implementation 映射 6 类精选场景图标与色调，提取 PublicEntry 中的传输端点、npx 包命令与环境变量列表。
 * @updated 2026-12-09T01:28:00-06:00
 */
import type { McpTransport } from '@shared/types';
import type {
  McpAuthHint,
  McpCuratedItem,
  McpMarketCategory,
  McpTransportHint,
} from '@shared/extensions/mcp-catalog';

export const mcpCategoryLabelKeys = {
  'docs-search': 'mcpMarket.category.docsSearch',
  'dev-engineering': 'mcpMarket.category.devEngineering',
  'browser-automation': 'mcpMarket.category.browserAutomation',
  'database-data': 'mcpMarket.category.databaseData',
  'collaboration-docs': 'mcpMarket.category.collaborationDocs',
  'cloud-ops': 'mcpMarket.category.cloudOps',
} as const satisfies Record<McpMarketCategory, string>;

export const mcpCategoryTone = {
  'docs-search': 'writing',
  'dev-engineering': 'development',
  'browser-automation': 'design',
  'database-data': 'data',
  'collaboration-docs': 'writing',
  'cloud-ops': 'development',
} as const satisfies Record<McpMarketCategory, string>;

export const mcpTransportHintKeys = {
  http: 'mcpMarket.transportHttp',
  stdio: 'mcpMarket.transportStdio',
} as const satisfies Record<McpTransportHint, string>;

export const mcpAuthHintKeys = {
  none: 'mcpMarket.authNone',
  'api-key': 'mcpMarket.authApiKey',
  oauth: 'mcpMarket.authOauth',
} as const satisfies Record<McpAuthHint, string>;

export function curatedSummary(item: McpCuratedItem, locale: string): string {
  return locale.toLowerCase().startsWith('zh') ? item.summaryZh : item.summaryEn;
}

export function formatMcpTransportSpec(transport: McpTransport): {
  mode: 'http' | 'stdio';
  endpoint: string;
  envNames: string[];
} {
  if (transport.type === 'http' || transport.type === 'sse') {
    return {
      mode: 'http',
      endpoint: transport.url,
      envNames: transport.tokenEnv ? [transport.tokenEnv] : [],
    };
  }
  const commandName = transport.command.split(/[\\/]/).at(-1) || transport.command;
  const args = transport.args?.length ? ` ${transport.args.join(' ')}` : '';
  return {
    mode: 'stdio',
    endpoint: `${commandName}${args}`,
    envNames: transport.envNames ?? [],
  };
}
