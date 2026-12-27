/**
 * @file 提供 API Studio 内置 API Hub 公共模板库目录与筛选工具。
 * @implementation 聚合 OpenAI、Anthropic、GitHub、Stripe、Petstore v3 与 JSONPlaceholder 六套标准 OpenAPI 3.0.3 模板并导出目录与筛选 API。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { anthropicMessagesTemplate, openaiChatTemplate } from './hub-templates/ai-templates.js';
import {
  jsonPlaceholderDemoTemplate,
  swaggerPetstoreV3Template,
} from './hub-templates/demo-templates.js';
import { githubRestTemplate } from './hub-templates/github-template.js';
import { stripePaymentsTemplate } from './hub-templates/stripe-template.js';
import {
  API_HUB_CATEGORIES,
  type ApiHubCategory,
  type ApiHubTemplate,
} from './hub-templates/types.js';

export { API_HUB_CATEGORIES };
export type { ApiHubCategory, ApiHubTemplate };

export const API_HUB_TEMPLATES: readonly ApiHubTemplate[] = [
  openaiChatTemplate,
  anthropicMessagesTemplate,
  githubRestTemplate,
  stripePaymentsTemplate,
  swaggerPetstoreV3Template,
  jsonPlaceholderDemoTemplate,
];

export function filterHubTemplates(
  templates: readonly ApiHubTemplate[],
  query: string,
  category: ApiHubCategory,
): ApiHubTemplate[] {
  const normalized = query.trim().toLowerCase();
  return templates.filter((tpl) => {
    if (category !== 'all' && tpl.category !== category) {
      return false;
    }
    if (!normalized) return true;
    const haystack = [
      tpl.name,
      tpl.provider,
      tpl.authSummary,
      tpl.baseUrl,
      tpl.description.zh,
      tpl.description.en,
      ...tpl.tags,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function findHubTemplateById(
  templateId: string,
  templates: readonly ApiHubTemplate[] = API_HUB_TEMPLATES,
): ApiHubTemplate | undefined {
  const key = templateId.trim();
  if (!key) return undefined;
  return templates.find((tpl) => tpl.id === key);
}

export function serializeHubTemplateSpec(template: ApiHubTemplate): string {
  return JSON.stringify(template.openApiSpec);
}
