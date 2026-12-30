/**
 * @file 定义 Git 看板、开发会话、暂存提交、分支对比、Hunk、冲突写回、Blame 与 PR 的共享契约。
 * @implementation 校验本机引用、工作树、文件层级与内容来源、索引与分层丢弃、分支对比、Hunk 补丁、冲突写回、Blame/历史、PR/CI 与提交图标签。
 * @updated 2026-12-29T20:26:00-06:00
 */
import { z } from 'zod';
import { uiLocaleSchema } from '../i18n/locale.js';

export const gitOid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u);
export const gitSha256 = z.string().regex(/^[a-f0-9]{64}$/u);
export const gitBranchName = z
  .string()
  .min(1)
  .max(240)
  .regex(/^[^\x00-\x20\x7f~-][^\x00-\x20\x7f]*$/u);
const GIT_FORBIDDEN_REF_CHARS = /[\x00-\x20\x7f~^:?*[\\]/u;
export const gitSafeRef = z.union([
  gitOid,
  gitBranchName.refine((ref) => {
    if (
      ref === '@' ||
      ref.startsWith('/') ||
      ref.endsWith('/') ||
      ref.endsWith('.') ||
      ref.endsWith('.lock') ||
      ref.includes('..') ||
      ref.includes('//') ||
      ref.includes('@{') ||
      ref.includes('/.') ||
      ref.startsWith('.') ||
      GIT_FORBIDDEN_REF_CHARS.test(ref)
    ) {
      return false;
    }
    return ref.split('/').every((part) => part.length > 0 && !part.endsWith('.lock'));
  }),
]);
export const gitPath = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (path) =>
      !path.includes('\0') &&
      path
        .split('/')
        .every(
          (part) => part !== '' && part !== '..' && part !== '.' && part.toLowerCase() !== '.git',
        ),
  );
export const gitDiffLayer = z.enum(['staged', 'unstaged', 'untracked', 'conflict']);
export const gitDiscardLayer = z.enum(['working', 'staged', 'untracked', 'all']);
export type GitDiscardLayer = z.infer<typeof gitDiscardLayer>;
export const gitWorkingFileSource = z.enum(['worktree', 'index', 'head']);
export const gitCommitFileSource = z.enum(['commit', 'parent']);
export const gitFileContentResponse = z.strictObject({ text: z.string() });
export type GitWorkingFileSource = z.infer<typeof gitWorkingFileSource>;
export type GitCommitFileSource = z.infer<typeof gitCommitFileSource>;
export const gitFileIndexRequest = z.strictObject({
  path: gitPath,
  layer: z.enum(['staged', 'unstaged', 'untracked']),
});
export type GitFileIndexRequest = z.infer<typeof gitFileIndexRequest>;
export const gitFileIndexReceipt = z.strictObject({ updated: z.literal(true) });
export const gitFileDiscardTarget = gitFileIndexRequest.extend({
  discardLayer: gitDiscardLayer.optional(),
});
export type GitFileDiscardTarget = z.infer<typeof gitFileDiscardTarget>;
export const gitFileDiscardRequest = z.strictObject({
  targets: z.array(gitFileDiscardTarget).min(1),
});
export type GitFileDiscardRequest = z.infer<typeof gitFileDiscardRequest>;
export const gitCheckoutMode = z.enum(['linked', 'in_place']);
export const gitStartPoint = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('head') }),
  z.strictObject({ kind: z.literal('branch'), name: gitBranchName }),
  z.strictObject({ kind: z.literal('commit'), oid: gitOid }),
]);
export const developmentPreview = z.strictObject({
  requestId: z.uuid(),
  mode: gitCheckoutMode,
  sourceWorktreeId: z.uuid().optional(),
  branch: gitBranchName,
  base: gitStartPoint,
  directoryLabel: z.string().max(80).optional(),
});
export const developmentCreate = developmentPreview.extend({ expectedOid: gitOid });
export const gitReclaimRequest = z.strictObject({ requestId: z.uuid() });
export const gitRestoreRequest = gitReclaimRequest.extend({
  branch: gitBranchName.optional(),
  projectId: z.string().min(1).optional(),
});
export const gitCacheRequest = z.strictObject({
  path: gitPath,
  rebuildable: z.boolean().default(true),
});
export type DevelopmentPreview = z.infer<typeof developmentPreview>;
export type DevelopmentCreate = z.infer<typeof developmentCreate>;
export type GitStartPoint = z.infer<typeof gitStartPoint>;
export type GitRestoreRequest = z.infer<typeof gitRestoreRequest>;
export type GitDiffLayer = z.infer<typeof gitDiffLayer>;
export type GitCheckoutMode = z.infer<typeof gitCheckoutMode>;

export const gitRetentionReason = z.enum([
  'ignored',
  'inUse',
  'changed',
  'unsupported',
  'snapshotFailed',
  'interrupted',
  'relocated',
]);
export type GitRetentionReason = z.infer<typeof gitRetentionReason>;
export const gitWorktreeStateSchema = z.enum([
  'ready',
  'busy',
  'missing',
  'snapshotted',
  'changed',
]);
export type GitWorktreeState = z.infer<typeof gitWorktreeStateSchema>;

export const gitWorktreeSchema = z.object({
  id: z.string(),
  path: z.string(),
  branch: z.string().nullable(),
  head: z.string().nullable(),
  scope: z.enum(['project', 'managed', 'external']),
  state: gitWorktreeStateSchema,
  locked: z.boolean(),
  retained: gitRetentionReason.optional(),
  canReclaim: z.boolean().optional(),
  retainedPath: z.string().optional(),
  sessionCount: z.number().int().nonnegative().optional(),
  unarchivedSessionCount: z.number().int().nonnegative().optional(),
  allSessionsArchived: z.boolean().optional(),
  branchMerged: z.boolean().optional(),
});
export type GitWorktree = z.infer<typeof gitWorktreeSchema>;

export const gitWorktreeIdParam = z.union([z.uuid(), z.string().regex(/^external-[a-f0-9]{64}$/u)]);
export type GitWorktreeIdParam = z.infer<typeof gitWorktreeIdParam>;

export const gitRemoveWorktreeMode = z.enum(['reclaim', 'unbind_remove']);
export type GitRemoveWorktreeMode = z.infer<typeof gitRemoveWorktreeMode>;

export const gitRemoveWorktreeRequest = z.strictObject({
  requestId: z.uuid(),
  mode: gitRemoveWorktreeMode.optional(),
  force: z.boolean().default(false),
  deleteBranch: z.boolean().default(false),
});
export type GitRemoveWorktreeRequest = z.input<typeof gitRemoveWorktreeRequest>;

export const gitRemoveWorktreeResponse = z.strictObject({
  removedWorktreeId: z.string(),
  action: z.enum(['reclaimed', 'removed']),
  unboundSessionIds: z.array(z.string()),
  deletedBranch: z.string().nullable(),
  branchDeleteError: z.string().optional(),
});
export type GitRemoveWorktreeResponse = z.infer<typeof gitRemoveWorktreeResponse>;

export const gitBranchSchema = z.object({
  name: z.string(),
  kind: z.enum(['local', 'remote']),
  oid: z.string(),
  committedAt: z.string().optional(),
  worktreeId: z.string().optional(),
  ahead: z.number().int().nonnegative().optional(),
  behind: z.number().int().nonnegative().optional(),
  merged: z.boolean().optional(),
});
export type GitBranch = z.infer<typeof gitBranchSchema>;

export const gitOverviewSchema = z.object({
  worktrees: z.array(gitWorktreeSchema),
  branches: z.array(gitBranchSchema),
  isRepository: z.boolean().optional(),
});
export type GitOverview = z.infer<typeof gitOverviewSchema>;

export const gitFileSchema = z.object({
  path: z.string(),
  previousPath: z.string().optional(),
  index: z.string(),
  worktree: z.string(),
  kind: z.enum(['tracked', 'untracked', 'conflict']),
});
export type GitFile = z.infer<typeof gitFileSchema>;

export const gitFileStatusSchema = z.object({
  files: z.array(gitFileSchema),
  ignored: z.array(z.string()),
  rebuildable: z.array(z.string()),
});
export type GitFileStatus = z.infer<typeof gitFileStatusSchema>;

export const gitDiffSchema = z.object({
  text: z.string(),
  binary: z.boolean(),
});
export type GitDiff = z.infer<typeof gitDiffSchema>;

export const gitCommitRef = z.strictObject({
  kind: z.enum(['head', 'local', 'remote', 'tag']),
  name: z.string().min(1),
});
export type GitCommitRef = z.infer<typeof gitCommitRef>;

export const gitCommitSchema = z.object({
  oid: z.string(),
  author: z.string(),
  date: z.string(),
  subject: z.string(),
  parents: z.array(z.string()).optional(),
  refs: z.array(gitCommitRef).optional(),
});
export type GitCommit = z.infer<typeof gitCommitSchema>;

export interface GitHistoryQuery {
  query?: string;
  author?: string;
  since?: string;
  firstParent?: boolean;
  path?: string;
  pickaxe?: string;
}

export const gitHistorySchema = z.object({
  items: z.array(gitCommitSchema),
  nextOffset: z.number().nullable(),
  authors: z.array(z.string()).optional(),
  totalCount: z.number().optional(),
});
export type GitHistory = z.infer<typeof gitHistorySchema>;

export const gitSessionWorkspaceSchema = z.object({
  id: z.string(),
  path: z.string(),
  branch: z.string(),
  mode: gitCheckoutMode,
  state: gitWorktreeStateSchema,
  retained: gitRetentionReason.optional(),
  needsBranch: z.boolean().optional(),
  retainedPath: z.string().optional(),
});
export type GitSessionWorkspace = z.infer<typeof gitSessionWorkspaceSchema>;

export const gitDevelopmentPreviewSchema = z.object({
  path: z.string(),
  oid: z.string(),
  branch: z.string(),
});
export type GitDevelopmentPreview = z.infer<typeof gitDevelopmentPreviewSchema>;

export const gitCommitDraftRequest = z.strictObject({
  locale: uiLocaleSchema,
  generate: z.boolean().default(true),
  includeUnstaged: z.boolean().default(false),
});
const gitStagedVersion = z.string().regex(/^[a-f0-9]{64}$/u);
export const gitCommitTitle = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^\r\n\0]+$/u);
export const gitCommitBody = z
  .string()
  .max(8000)
  .refine((text) => !text.includes('\0'));
export const gitCommitMessage = z.strictObject({
  title: gitCommitTitle,
  body: gitCommitBody.default(''),
});
export const gitCommitRequest = gitCommitMessage.extend({
  version: gitStagedVersion,
  includeUnstaged: z.boolean().default(false),
});
export const gitCommitScopeStats = z.strictObject({
  fileCount: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
});
export const gitCommitSummary = z.strictObject({
  branch: z.string().nullable(),
  staged: gitCommitScopeStats,
  all: gitCommitScopeStats,
});
export const gitStagedFile = z.strictObject({
  path: gitPath,
  previousPath: gitPath.optional(),
  added: z.number().int().nonnegative().nullable(),
  removed: z.number().int().nonnegative().nullable(),
});
export const gitCommitDraft = z.strictObject({
  version: gitStagedVersion,
  branch: z.string().nullable(),
  files: z.array(gitStagedFile).max(120),
  fileCount: z.number().int().positive(),
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  suggestion: gitCommitMessage.nullable(),
  partial: z.boolean(),
});
export const gitCommitReceipt = z.strictObject({ oid: gitOid });
export type GitCommitDraftRequest = z.input<typeof gitCommitDraftRequest>;
export type GitCommitDraft = z.infer<typeof gitCommitDraft>;
export type GitCommitRequest = z.input<typeof gitCommitRequest>;
export type GitCommitSummary = z.infer<typeof gitCommitSummary>;
export type GitStagedFile = z.infer<typeof gitStagedFile>;

export const gitCommitFileStatusSchema = z.enum(['A', 'M', 'D', 'R', 'C', 'T', 'U', 'X', 'B']);
export type GitCommitFileStatus = z.infer<typeof gitCommitFileStatusSchema>;

export const gitCommitFileSummarySchema = z.strictObject({
  path: gitPath,
  previousPath: gitPath.optional(),
  status: gitCommitFileStatusSchema,
  oldMode: z.string(),
  newMode: z.string(),
  added: z.number().int().nonnegative().nullable(),
  removed: z.number().int().nonnegative().nullable(),
  binary: z.boolean(),
  submodule: z.boolean(),
  blobSize: z.number().int().nonnegative().nullable(),
});
export type GitCommitFileSummary = z.infer<typeof gitCommitFileSummarySchema>;

export const gitCommitDetailSummarySchema = z.strictObject({
  oid: gitOid,
  files: z.array(gitCommitFileSummarySchema),
  totalAdded: z.number().int().nonnegative(),
  totalRemoved: z.number().int().nonnegative(),
});
export type GitCommitDetailSummary = z.infer<typeof gitCommitDetailSummarySchema>;

export const gitCompareRequest = z.strictObject({
  baseRef: gitSafeRef,
  headRef: gitSafeRef,
  ignoreWhitespace: z.boolean().optional(),
});
export type GitCompareRequest = z.infer<typeof gitCompareRequest>;

export const gitCompareFileSummary = gitCommitFileSummarySchema;
export type GitCompareFileSummary = z.infer<typeof gitCompareFileSummary>;

export const gitCompareSummary = z.strictObject({
  baseRef: gitSafeRef,
  headRef: gitSafeRef,
  baseOid: gitOid,
  headOid: gitOid,
  mergeBaseOid: gitOid.nullable(),
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  files: z.array(gitCompareFileSummary),
  totalAdded: z.number().int().nonnegative(),
  totalRemoved: z.number().int().nonnegative(),
});
export type GitCompareSummary = z.infer<typeof gitCompareSummary>;

export const gitCompareFilePairResponse = z.strictObject({
  originalText: z.string(),
  modifiedText: z.string(),
  binary: z.boolean(),
  truncated: z.boolean().optional(),
});
export type GitCompareFilePairResponse = z.infer<typeof gitCompareFilePairResponse>;

export const gitHunkAction = z.enum(['stage', 'unstage', 'discard']);
export type GitHunkAction = z.infer<typeof gitHunkAction>;

export const gitHunkApplyRequest = z.strictObject({
  path: gitPath,
  action: gitHunkAction,
  patch: z
    .string()
    .min(1)
    .max(2_000_000)
    .refine((text) => !text.includes('\0')),
});
export type GitHunkApplyRequest = z.infer<typeof gitHunkApplyRequest>;

export const gitConflictWriteRequest = z.strictObject({
  path: gitPath,
  content: z
    .string()
    .max(5_000_000)
    .refine((text) => !text.includes('\0')),
  expectedSha256: gitSha256,
  stageAfterWrite: z.boolean().optional(),
});
export type GitConflictWriteRequest = z.infer<typeof gitConflictWriteRequest>;

export const gitConflictWriteReceipt = z.strictObject({
  updated: z.literal(true),
  staged: z.boolean(),
  sha256: gitSha256,
});
export type GitConflictWriteReceipt = z.infer<typeof gitConflictWriteReceipt>;

export const gitFileBlameBlock = z
  .strictObject({
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    oid: gitOid,
    author: z.string(),
    authorTimeMs: z.number().int().nonnegative(),
    summary: z.string(),
  })
  .refine((block) => block.endLine >= block.startLine, {
    message: 'endLine must be greater than or equal to startLine',
  });
export type GitFileBlameBlock = z.infer<typeof gitFileBlameBlock>;

export const gitFileBlameResponse = z.strictObject({
  path: gitPath,
  blocks: z.array(gitFileBlameBlock),
  truncated: z.boolean().optional(),
});
export type GitFileBlameResponse = z.infer<typeof gitFileBlameResponse>;

export const gitFileHistoryResponse = z.strictObject({
  path: gitPath,
  items: z.array(gitCommitSchema),
  nextOffset: z.number().int().nonnegative().nullable(),
});
export type GitFileHistoryResponse = z.infer<typeof gitFileHistoryResponse>;

export const gitHttpUrl = z.string().refine(
  (value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  },
  { message: 'URL must use http: or https: protocol' },
);

export const gitPrCheckItem = z.strictObject({
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  url: gitHttpUrl.optional(),
});
export type GitPrCheckItem = z.infer<typeof gitPrCheckItem>;

export const gitPrStatus = z.strictObject({
  number: z.number().int().positive(),
  title: z.string(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  url: gitHttpUrl,
  isDraft: z.boolean(),
  headRefName: z.string(),
  baseRefName: z.string(),
  reviewDecision: z.string().nullable().optional(),
  checks: z.array(gitPrCheckItem),
});
export type GitPrStatus = z.infer<typeof gitPrStatus>;

export const gitPrCurrentResponse = z.strictObject({
  available: z.boolean(),
  reason: z.string().optional(),
  pr: gitPrStatus.nullable(),
});
export type GitPrCurrentResponse = z.infer<typeof gitPrCurrentResponse>;

export const gitPrCreateRequest = z.strictObject({
  title: gitCommitTitle,
  body: gitCommitBody.default(''),
  baseRef: gitSafeRef.optional(),
  headRef: gitSafeRef.optional(),
  draft: z.boolean().default(false),
});
export type GitPrCreateRequest = z.input<typeof gitPrCreateRequest>;

export const gitPrCreateResponse = z.strictObject({
  number: z.number().int().positive(),
  url: gitHttpUrl,
});
export type GitPrCreateResponse = z.infer<typeof gitPrCreateResponse>;

export const gitTagSchema = z.strictObject({
  name: z.string().min(1),
  oid: gitOid,
  targetOid: gitOid.optional(),
  annotated: z.boolean(),
  message: z.string().optional(),
  createdAt: z.string().optional(),
});
export type GitTag = z.infer<typeof gitTagSchema>;
