/**
 * @file GraphQL 请求体构造、Introspection 解析与代码生成统一入口。
 * @implementation 聚合 shared/graphql/{payload,schema,generator}.ts 的具名导出，保持零 export *。
 * @updated 2026-12-26T19:35:00-08:00
 */
export {
  GRAPHQL_INTROSPECTION_QUERY,
  buildGraphqlRequestPayload,
  buildRedactedGraphqlPayload,
  extractGraphqlVariableSecrets,
  redactGraphqlBodyConfig,
  redactGraphqlVariablesString,
  type GraphqlPayloadBuildResult,
} from './graphql/payload.js';
export {
  formatGraphqlTypeRef,
  getSchemaType,
  hasGraphqlIntrospectionSchema,
  parseGraphqlIntrospection,
  unwrapGraphqlTypeRef,
  type GraphqlEnumValue,
  type GraphqlGeneratedOperation,
  type GraphqlInputValue,
  type GraphqlSchemaField,
  type GraphqlSchemaModel,
  type GraphqlSchemaParseResult,
  type GraphqlSchemaSearchHit,
  type GraphqlSchemaStats,
  type GraphqlSchemaType,
  type GraphqlTypeKind,
  type GraphqlTypeRef,
} from './graphql/schema.js';
export {
  generateGraphqlFieldSnippet,
  generateGraphqlOperation,
  insertGraphqlFieldSnippet,
  searchGraphqlSchema,
} from './graphql/generator.js';
