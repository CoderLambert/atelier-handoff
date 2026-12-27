/**
 * @file 定义 API Studio SQLite 存储层的公开接口、常量与内部事务上下文类型。
 * @implementation 导出 Schema 版本号、FTS5 检索命中结果类型、ApiStudioDb 契约接口与内部 SqliteContext 句柄。
 * @updated 2026-12-26T19:45:00-08:00
 */
import type { DatabaseSync } from 'node:sqlite';
import type {
  ApiCollection,
  ApiDataModel,
  ApiEndpoint,
  ApiEnvironment,
  ApiFolder,
  ApifoxConfig,
  CollectionIndexPayload,
  CollectionSummary,
  CookieJarEntry,
  DataModelIndexItem,
  HistoryEntry,
  HttpMethod,
  SchemaUsageRef,
} from '../../../shared/types.js';

export interface SqliteContext {
  readonly db: DatabaseSync;
  runInTransaction<T>(fn: () => T): T;
}

export const API_STUDIO_DB_SCHEMA_VERSION = 3;

export interface FtsEndpointSearchHit {
  collectionId: string;
  collectionName: string;
  endpointId: string;
  name: string;
  method: HttpMethod;
  url: string;
  description?: string;
  hasResponseSchema: boolean;
}

export interface FtsSchemaSearchHit {
  schemaId: string;
  collectionId: string;
  collectionName: string;
  name: string;
  folderPath?: string;
  rootType: string;
  description?: string;
}

export interface ApiStudioDb {
  readonly dbPath: string;
  isEmpty(): boolean;
  hasMigratedFromKv(): boolean;
  markMigratedFromKv(): void;
  listCollectionSummaries(): CollectionSummary[];
  getCollectionIndex(collectionId: string): CollectionIndexPayload | null;
  getFullCollection(collectionId: string): ApiCollection | null;
  loadAllFullCollections(): ApiCollection[];
  upsertCollection(collection: ApiCollection): void;
  replaceCollectionFolders(collectionId: string, folders: ApiFolder[]): void;
  updateCollectionMeta(
    collectionId: string,
    patch: {
      name?: string;
      version?: string;
      description?: string;
      servers?: ApiCollection['servers'];
      defaults?: ApiCollection['defaults'];
      wsSessions?: ApiCollection['wsSessions'];
      source?: ApiCollection['source'];
      updatedAt?: string;
    },
  ): void;
  deleteCollection(collectionId: string): boolean;
  getEndpoint(endpointId: string): {
    collectionId: string;
    collectionName: string;
    endpoint: ApiEndpoint;
  } | null;
  upsertEndpoint(collectionId: string, endpoint: ApiEndpoint): void;
  deleteEndpoint(collectionId: string, endpointId: string): boolean;
  searchEndpointsFts(options: {
    query?: string;
    collectionId?: string;
    method?: string;
    limit?: number;
  }): FtsEndpointSearchHit[];
  listSchemas(collectionId: string): DataModelIndexItem[];
  getSchema(schemaId: string): {
    collectionId: string;
    collectionName: string;
    schema: ApiDataModel;
  } | null;
  getSchemaByName(collectionId: string, name: string): ApiDataModel | null;
  getSchemaMapForCollection(collectionId: string): Record<string, Record<string, unknown>>;
  upsertSchema(
    collectionId: string,
    model: ApiDataModel,
  ): { renamedFrom?: string; rewrittenEndpoints: number; rewrittenSchemas: number };
  deleteSchema(collectionId: string, schemaId: string): boolean;
  getSchemaUsages(collectionId: string, schemaName: string): SchemaUsageRef[];
  searchSchemasFts(options: {
    query?: string;
    collectionId?: string;
    limit?: number;
  }): FtsSchemaSearchHit[];
  listEnvironments(): ApiEnvironment[];
  replaceEnvironments(environments: readonly ApiEnvironment[]): void;
  getMeta<T>(key: string): T | null;
  setMeta(key: string, value: unknown): void;
  listHistory(limit?: number): HistoryEntry[];
  appendHistory(entry: HistoryEntry): void;
  replaceHistory(entries: readonly HistoryEntry[]): void;
  clearHistory(): void;
  replaceAllState(input: {
    collections: readonly ApiCollection[];
    environments: readonly ApiEnvironment[];
    activeEnvironmentId: string | null;
    activeCollectionId?: string | null;
    apifoxConfig?: ApifoxConfig;
    cookieJar?: readonly CookieJarEntry[];
    history?: readonly HistoryEntry[];
  }): void;
  close(): void;
}
