/**
 * @file 提供 API Studio 数据模型（Data Models / OpenAPI components.schemas）的统一导出入口。
 * @implementation 聚合重导出 `data-models/refs.ts`、`data-models/jsonc.ts` 与 `data-models/codegen.ts`，保持既有导入路径与公开 API 100% 兼容。
 * @updated 2026-12-29T23:25:00-08:00
 */
export {
  SCHEMA_REF_PREFIX,
  SWAGGER_DEF_REF_PREFIX,
  buildSchemaRootDoc,
  collectEndpointSchemaRefs,
  collectSchemaRefs,
  dereferenceSchemaOnce,
  extractRefSchemaName,
  findSchemaUsages,
  inferSchemaRootType,
  makeSchemaRef,
  normalizeComponentRef,
  resolveSchemaDeep,
  rewriteSchemaRefs,
} from './data-models/refs.js';
export {
  inferSchemaFromJsonc,
  parseJsoncWithComments,
  smartMergeSchemas,
} from './data-models/jsonc.js';
export {
  generateTypeScriptFromSchema,
  generateZodFromSchema,
} from './data-models/codegen.js';
