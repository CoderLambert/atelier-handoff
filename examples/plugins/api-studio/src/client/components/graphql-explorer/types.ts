/**
 * @file GraphQL Schema Explorer 子组件共享类型与标签常量。
 * @implementation 集中定义标签页枚举、选中目标与字段详情模型，避免子模块之间产生循环依赖。
 * @updated 2026-12-29T23:33:16-08:00
 */
import type { GraphqlSchemaField } from '../../../shared/graphql.js';

export type ExplorerTab = 'queries' | 'mutations' | 'subscriptions' | 'types';

export const EXPLORER_TABS: readonly ExplorerTab[] = [
  'queries',
  'mutations',
  'subscriptions',
  'types',
];

export interface SelectionTarget {
  kind: 'query' | 'mutation' | 'subscription' | 'type';
  name: string;
}

export interface ActiveFieldSelection {
  rootKind: 'query' | 'mutation' | 'subscription';
  field: GraphqlSchemaField;
}
