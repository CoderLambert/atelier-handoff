/**
 * @file API Studio SQLite 集合仓储的行类型定义与行映射辅助函数。
 * @implementation 提供 folders / collection summaries / endpoints / schemas / FTS hits 的只读查询与结构化映射，供查询与接口操作子模块复用。
 * @updated 2026-12-29T23:26:00-08:00
 */
import type {
  ApiCollection,
  ApiDataModel,
  ApiFolder,
  CollectionSummary,
  DataModelIndexItem,
  EndpointIndexItem,
  HttpMethod,
} from '../../../../shared/types.js';
import { safeJsonParse } from '../query-codec.js';
import type { FtsEndpointSearchHit, SqliteContext } from '../types.js';

export type FolderRow = {
  id: string;
  name: string;
  parent_id: string | null;
  source_json: string | null;
  defaults_json: string | null;
};

export type CollectionRow = {
  id: string;
  name: string;
  version: string | null;
  description: string;
  meta_json: string;
  updated_at: string;
  endpoint_count?: number;
};

export type EndpointIndexRow = {
  id: string;
  folder_id: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  description: string;
  tags_json: string;
  cases_summary_json: string;
  has_response_schema: number;
  updated_at: string;
};

export type SchemaIndexRow = {
  id: string;
  collection_id: string;
  name: string;
  folder_path: string;
  description: string;
  root_type: string;
  updated_at: string;
};

export type FullSchemaRow = {
  id: string;
  collection_id: string;
  name: string;
  folder_path: string;
  description: string;
  schema_json: string;
  source_json: string | null;
  updated_at: string;
};

export type EndpointSearchRow = {
  collection_id: string;
  collection_name: string;
  endpoint_id: string;
  name: string;
  method: HttpMethod;
  url: string;
  description: string;
  has_response_schema: number;
};

export function loadFoldersForCollection(
  db: SqliteContext['db'],
  collectionId: string,
): ApiFolder[] {
  const rows = db
    .prepare(
      'SELECT id, name, parent_id, source_json, defaults_json FROM folders WHERE collection_id = ? ORDER BY sort_order ASC',
    )
    .all(collectionId) as FolderRow[];
  return rows.map((r) => {
    const source = r.source_json ? safeJsonParse(r.source_json, undefined) : undefined;
    const defaults = r.defaults_json ? safeJsonParse(r.defaults_json, undefined) : undefined;
    return {
      id: r.id,
      name: r.name,
      ...(r.parent_id !== null ? { parentId: r.parent_id } : { parentId: null }),
      ...(defaults ? { defaults } : {}),
      ...(source ? { source } : {}),
    };
  });
}

export function buildCollectionSummaryFromRow(
  db: SqliteContext['db'],
  row: CollectionRow,
): CollectionSummary {
  const meta = safeJsonParse<{
    servers?: ApiCollection['servers'];
    defaults?: ApiCollection['defaults'];
    wsSessions?: ApiCollection['wsSessions'];
    source?: ApiCollection['source'];
  }>(row.meta_json, {});
  const folders = loadFoldersForCollection(db, row.id);
  const endpointCount =
    typeof row.endpoint_count === 'number'
      ? row.endpoint_count
      : Number(
          (
            db
              .prepare('SELECT COUNT(*) AS cnt FROM endpoints WHERE collection_id = ?')
              .get(row.id) as { cnt?: number } | undefined
          )?.cnt ?? 0,
        );
  return {
    id: row.id,
    name: row.name,
    ...(row.version ? { version: row.version } : {}),
    ...(row.description ? { description: row.description } : {}),
    ...(meta.servers ? { servers: meta.servers } : {}),
    ...(meta.defaults ? { defaults: meta.defaults } : {}),
    folders,
    ...(meta.wsSessions ? { wsSessions: meta.wsSessions } : {}),
    ...(meta.source ? { source: meta.source } : {}),
    endpointCount,
    schemaCount: Number(
      (
        db.prepare('SELECT COUNT(*) AS cnt FROM schemas WHERE collection_id = ?').get(row.id) as
          | { cnt?: number }
          | undefined
      )?.cnt ?? 0,
    ),
    updatedAt: row.updated_at,
  };
}

export function mapEndpointIndexRow(r: EndpointIndexRow): EndpointIndexItem {
  const tags = safeJsonParse<string[]>(r.tags_json, []);
  const cases = safeJsonParse<Array<{ id: string; name: string }>>(r.cases_summary_json, []);
  return {
    id: r.id,
    folderId: r.folder_id,
    name: r.name,
    method: r.method,
    url: r.url,
    ...(r.description ? { description: r.description.slice(0, 160) } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    hasResponseSchema: r.has_response_schema === 1,
    ...(cases.length > 0 ? { caseCount: cases.length, cases } : {}),
    updatedAt: r.updated_at,
  };
}

export function mapSchemaIndexRow(r: SchemaIndexRow): DataModelIndexItem {
  return {
    id: r.id,
    collectionId: r.collection_id,
    name: r.name,
    ...(r.folder_path ? { folderPath: r.folder_path } : {}),
    ...(r.description ? { description: r.description.slice(0, 160) } : {}),
    rootType: r.root_type || 'object',
    updatedAt: r.updated_at,
  };
}

export function mapFullSchemaRow(r: FullSchemaRow): ApiDataModel {
  return {
    id: r.id,
    collectionId: r.collection_id,
    name: r.name,
    ...(r.folder_path ? { folderPath: r.folder_path } : {}),
    ...(r.description ? { description: r.description } : {}),
    schema: safeJsonParse<Record<string, unknown>>(r.schema_json, {
      type: 'object',
      properties: {},
    }),
    ...(r.source_json ? { source: safeJsonParse(r.source_json, undefined) } : {}),
    updatedAt: r.updated_at,
  };
}

export function mapFtsEndpointSearchRow(r: EndpointSearchRow): FtsEndpointSearchHit {
  return {
    collectionId: r.collection_id,
    collectionName: r.collection_name,
    endpointId: r.endpoint_id,
    name: r.name,
    method: r.method,
    url: r.url,
    ...(r.description ? { description: r.description } : {}),
    hasResponseSchema: r.has_response_schema === 1,
  };
}
