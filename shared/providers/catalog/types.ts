/**
 * @file 定义跨端共享的声明式模型提供商目录契约。
 * @implementation 统一描述主流提供商的标识、协议、默认端点、鉴权、模型发现方式与 models.dev 映射，前后端共同消费同一份纯数据声明。
 * @updated 2026-12-05T01:28:00+08:00
 */
import type { ProviderAuthScheme, ProviderDiscoveryMode, ProviderProtocol } from '../providers.js';

export type ProviderCatalogCategory = 'china' | 'local' | 'global';

export interface ProviderHostRule {
  readonly hostPattern: RegExp;
  readonly planPathPattern?: RegExp;
  readonly planModelsDevIds?: readonly string[];
  readonly modelsDevIds: readonly string[];
}

export interface ProviderCatalogEntry<TKey extends string = string> {
  readonly presetKey: TKey;
  readonly defaultId: string;
  readonly aliases?: readonly string[];
  readonly category: ProviderCatalogCategory;
  readonly defaultName: string;
  readonly protocol: ProviderProtocol;
  readonly baseUrl: string;
  readonly authScheme: ProviderAuthScheme;
  readonly apiKeyEnv: string;
  readonly discovery: ProviderDiscoveryMode;
  readonly fallbackModels?: readonly string[];
  readonly modelsDevIds: readonly string[];
  readonly hostRules?: readonly ProviderHostRule[];
}
