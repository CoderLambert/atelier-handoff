/**
 * @file 显式命名聚合导出 shared/extensions 核心类型、Schema、校验器与诊断工具。
 * @implementation 汇总 types、schemas、validation 与 diagnostics 四个子模块，零 export *。
 * @updated 2026-12-26T06:15:00-06:00
 */
export {
  githubSkillVersionSchema,
  retainedSkillSelections,
  skillToolBindingSchema,
  toolBindingsResponseSchema,
  usedExtensionSchema,
  type AllowedMcpTool,
  type DiscoveredTool,
  type Extension,
  type ExtensionBase,
  type ExtensionOrigin,
  type ExtensionSelection,
  type GithubSkillVersion,
  type McpTransport,
  type SkillPackage,
  type SkillToolBinding,
  type ToolBindingsResponse,
  type UsedExtension,
} from './types.js';

export {
  allowedMcpToolSchema,
  checkMcpHttpUrl,
  discoveredToolSchema,
  EXTENSION_ALLOWED_TOOLS_MAX,
  EXTENSION_ARG_LENGTH_MAX,
  EXTENSION_ARGS_MAX,
  EXTENSION_BODY_MAX,
  EXTENSION_COMMAND_MAX,
  EXTENSION_DESCRIPTION_MAX,
  EXTENSION_ENV_NAME_MAX,
  EXTENSION_ENV_NAMES_MAX,
  EXTENSION_NAME_MAX,
  EXTENSION_SOURCE_MAX,
  EXTENSION_URL_MAX,
  extensionEnvNamePattern,
  extensionEnvNameSchema,
  extensionInputSchema,
  extensionItemResponseSchema,
  extensionNamePattern,
  extensionNameSchema,
  extensionOriginSchema,
  extensionSchema,
  extensionSelectionsSchema,
  extensionsResponseSchema,
  extensionToolNamePattern,
  extensionToolNameSchema,
  extensionVersionSchema,
  githubSkillVersionWireSchema,
  isAbsoluteExecutablePath,
  markdownExtensionInputSchema,
  mcpExtensionInputSchema,
  mcpHttpTransportSchema,
  mcpSseTransportSchema,
  mcpStdioTransportSchema,
  mcpTestResultSchema,
  mcpTransportSchema,
  mcpTransportWireSchema,
  publicImportExtensionResponseSchema,
  skillPackageSchema,
  type ExtensionInput,
} from './schemas.js';

export { validateExtensionInput, type ExtensionValidationCode } from './validation.js';

export {
  classifyExtensionDiagnostic,
  extensionDiagnosticMessages,
  type ClassifiedExtensionDiagnostic,
  type ExtensionDiagnosticCode,
} from './diagnostics.js';
