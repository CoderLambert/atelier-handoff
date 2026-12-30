/**
 * @file 提供 OpenAPI / JSON Schema 引擎的统一导出入口。
 * @implementation 聚合重导出 `schema-engine/ref-resolver.ts`、`example-generator.ts`、`validator.ts` 与 `infer.ts`，保持既有导入路径 100% 兼容。
 * @updated 2026-12-29T23:25:00-08:00
 */
export { resolveSchemaRef } from './schema-engine/ref-resolver.js';
export { generateExampleFromSchema } from './schema-engine/example-generator.js';
export {
  validateResponseAgainstSchema,
  type SchemaValidationOptions,
} from './schema-engine/validator.js';
export { inferJsonSchemaFromValue } from './schema-engine/infer.js';
