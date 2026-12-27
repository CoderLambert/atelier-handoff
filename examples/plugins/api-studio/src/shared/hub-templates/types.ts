/**
 * @file 定义 API Hub 公共模板库的核心类型与分类常量。
 * @implementation 导出 ApiHubCategory、ApiHubTemplate 与 API_HUB_CATEGORIES 供模板目录与筛选逻辑复用。
 * @updated 2026-12-27T05:25:00-06:00
 */

export type ApiHubCategory = 'all' | 'ai' | 'devtools' | 'payments' | 'demo';

export interface ApiHubTemplate {
  id: string;
  name: string;
  provider: string;
  category: Exclude<ApiHubCategory, 'all'>;
  version: string;
  authSummary: string;
  baseUrl: string;
  endpointCount: number;
  description: {
    zh: string;
    en: string;
  };
  tags: string[];
  /** Verified official full OpenAPI specification URL (fetched safely via worker with local cache). */
  officialSpecUrl?: string;
  /** Human-readable estimate of endpoints in the official full spec (e.g. "1,000+"). */
  officialEndpointEstimate?: string;
  /** Human-readable approximate download size for the official full spec. */
  officialSpecSizeHint?: string;
  openApiSpec: Record<string, unknown>;
}

export const API_HUB_CATEGORIES: readonly ApiHubCategory[] = [
  'all',
  'ai',
  'devtools',
  'payments',
  'demo',
];
