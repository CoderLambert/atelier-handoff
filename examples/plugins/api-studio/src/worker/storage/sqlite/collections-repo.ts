/**
 * @file API Studio SQLite 集合、目录与接口仓储门面入口。
 * @implementation 聚合 collections-repo/ 下只读查询、集合变更与接口 CRUD/FTS5 子模块，保持 CollectionsRepo 与 createCollectionsRepo 契约不变。
 * @updated 2026-12-29T23:26:00-08:00
 */
import type { ApiCollection } from '../../../shared/types.js';
import { createCollectionMutations } from './collections-repo/collection-mutations.js';
import { createCollectionQueries } from './collections-repo/collection-queries.js';
import { createEndpointOps } from './collections-repo/endpoint-ops.js';
import type { ApiStudioDb, SqliteContext } from './types.js';

export type CollectionsRepo = Pick<
  ApiStudioDb,
  | 'listCollectionSummaries'
  | 'getCollectionIndex'
  | 'getFullCollection'
  | 'loadAllFullCollections'
  | 'upsertCollection'
  | 'replaceCollectionFolders'
  | 'updateCollectionMeta'
  | 'deleteCollection'
  | 'getEndpoint'
  | 'upsertEndpoint'
  | 'deleteEndpoint'
  | 'searchEndpointsFts'
> & {
  upsertCollectionInternal(collection: ApiCollection, sortOrder?: number): void;
};

export function createCollectionsRepo(ctx: SqliteContext): CollectionsRepo {
  return {
    ...createCollectionMutations(ctx),
    ...createCollectionQueries(ctx),
    ...createEndpointOps(ctx),
  };
}
