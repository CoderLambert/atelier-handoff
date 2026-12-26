/**
 * @file 提供联网搜索草稿配置的连通性探活与临时密钥脱敏。
 * @implementation 在不落盘的情况下校验临时 webSearch 配置与 Tavily/Brave 密钥，发起无缓存测试查询并对返回消息中的敏感密钥脱敏。
 * @updated 2026-12-26T13:15:00Z
 */
import {
  AppError,
  webSearchConfigSchema,
  type AppConfig,
  type WebSearchConfig,
  type WebSearchSecretProvider,
} from '#shared/types.js';
import type { WebSearchTestResult } from '#shared/providers/providers.js';
import { searchGateway } from './search.js';

export interface WebSearchProbeOverride {
  webSearch?: WebSearchConfig;
  webSearchSecrets?: Partial<Record<WebSearchSecretProvider, string | null>>;
}

export function createWebSearchProbe(effectiveConfig: () => AppConfig) {
  return async function testWebSearch(
    override?: WebSearchProbeOverride,
  ): Promise<WebSearchTestResult> {
    const base = effectiveConfig();
    let webSearch = base.webSearch;
    if (override?.webSearch !== undefined) {
      const parsed = webSearchConfigSchema.safeParse(override.webSearch);
      if (!parsed.success) {
        throw new AppError('INVALID_WEB_SEARCH', '联网搜索配置无效，请检查地址或域名列表格式。');
      }
      webSearch = {
        provider: parsed.data.provider,
        ...(parsed.data.searxngUrl
          ? { searxngUrl: parsed.data.searxngUrl.replace(/\/+$/u, '') }
          : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
        ...(parsed.data.hostedProviderId ? { hostedProviderId: parsed.data.hostedProviderId } : {}),
        ...(parsed.data.preferredDomains?.length
          ? { preferredDomains: parsed.data.preferredDomains }
          : {}),
        ...(parsed.data.blockedDomains?.length
          ? { blockedDomains: parsed.data.blockedDomains }
          : {}),
      };
    }
    const testConfig: AppConfig = { ...base, ...(webSearch ? { webSearch } : {}) };
    const draftSecrets = override?.webSearchSecrets;
    const redactSecrets = (text: string): string => {
      let safe = text;
      for (const secret of [draftSecrets?.tavily, draftSecrets?.brave]) {
        const trimmed = secret?.trim();
        if (trimmed) safe = safe.split(trimmed).join('[REDACTED]');
      }
      return safe;
    };
    const startedAt = Date.now();
    try {
      const result = await searchGateway(
        testConfig,
        { query: 'OpenAI' },
        AbortSignal.timeout(15_000),
        {
          disableCache: true,
          ...(draftSecrets?.tavily !== undefined ? { tavilyApiKey: draftSecrets.tavily } : {}),
          ...(draftSecrets?.brave !== undefined ? { braveApiKey: draftSecrets.brave } : {}),
        },
      );
      const latencyMs = Date.now() - startedAt;
      return {
        ok: result.sources.length > 0,
        backend: result.diagnostics?.backend,
        ...(result.diagnostics?.model ? { model: result.diagnostics.model } : {}),
        latencyMs,
        sourceCount: result.sources.length,
        ...(result.sources.length === 0 && result.message
          ? { message: redactSecrets(result.message) }
          : {}),
      };
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const rawMessage = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        latencyMs,
        sourceCount: 0,
        message: redactSecrets(rawMessage),
      };
    }
  };
}
