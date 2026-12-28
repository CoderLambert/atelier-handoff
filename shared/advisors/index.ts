/**
 * @file 共享专家顾问契约、解析器、覆盖块编译器、外部转换器与 GitHub 仓库目录的唯一出口。
 * @implementation 显式命名聚合 schema、parse、compile、convert 与 repos，供 server、frontend 与 CLI 脚本统一引用。
 * @updated 2026-12-26T04:16:00-08:00
 */
export {
  advisorSourceSchema,
  advisorModeSchema,
  advisorIdSchema,
  advisorFrontmatterSchema,
  advisorSectionsSchema,
  advisorDefinitionSchema,
  builtinAdvisorDomains,
  advisorLoadIssueSchema,
  advisorDomainMetaSchema,
  advisorCatalogResponseSchema,
  runAdvisorMemberSnapshotSchema,
  runAdvisorSnapshotSchema,
  isCompositeAdvisor,
  ADVISOR_TOKEN_WARN_THRESHOLD,
} from './schema.js';
export type {
  AdvisorSource,
  AdvisorMode,
  AdvisorFrontmatter,
  AdvisorSections,
  AdvisorDefinition,
  AdvisorLoadIssue,
  AdvisorDomainMeta,
  AdvisorCatalogItem,
  AdvisorCatalogResponse,
  RunAdvisorMemberSnapshot,
  RunAdvisorSnapshot,
} from './schema.js';

export { estimateAdvisorTokens, parseAdvisorMarkdown } from './parse.js';
export type { ParsedAdvisorDocument } from './parse.js';

export { compileAdvisorOverlay, formatAdvisorCopyPrompt } from './compile.js';

export { convertExternalAgentMarkdown, normalizeGithubRawUrl } from './convert.js';
export type { ConvertAdvisorOptions } from './convert.js';

export {
  KNOWN_ADVISOR_REPOS,
  knownGithubAdvisorRepoSchema,
  githubAdvisorSearchItemSchema,
  githubAdvisorSearchResponseSchema,
  githubAdvisorPreviewInputSchema,
  githubAdvisorPreviewResponseSchema,
  advisorImportInputSchema,
  advisorImportResponseSchema,
  inferAdvisorDomainFromPath,
  formatGithubFileTitle,
  matchKnownGithubRepoPaths,
  mergeImportedAdvisorIntoCatalog,
} from './repos.js';
export type {
  KnownGithubAdvisorRepo,
  GithubAdvisorSearchItem,
  GithubAdvisorSearchResponse,
  GithubAdvisorPreviewInput,
  GithubAdvisorPreviewResponse,
  AdvisorImportInput,
  AdvisorImportResponse,
} from './repos.js';
