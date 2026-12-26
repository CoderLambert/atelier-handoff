/**
 * @file 聚合导出扩展、智能体、绑定继承与市场导入双语词条目录。
 * @implementation 按子域拆分为目录与编辑、智能体、绑定继承与市场导入四个子目录后聚合导出，保持原有 key 路径 100% 兼容。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { extensionsCatalogAndDetail } from './extensions/catalog-and-detail.js';
import { extensionsAgents } from './extensions/agents.js';
import { extensionsBindingsAndInheritance } from './extensions/bindings-and-inheritance.js';
import { extensionsMarketAndImport } from './extensions/market-and-import.js';

export const extensions = {
  ...extensionsCatalogAndDetail,
  ...extensionsAgents,
  ...extensionsBindingsAndInheritance,
  ...extensionsMarketAndImport,
} as const;
