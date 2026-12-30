/**
 * @file 提供分支对比（base...head）的确定性 AI 预审清单与上下文摘要生成。
 * @implementation 复用 readGitCompareSummary 读取变更统计，按安全（含写命令敏感模块）、契约/依赖、缺测试与变更规模规则生成检查项，并以代理对安全方式将 promptContext 严格控制在 12,000 字符内。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { z } from 'zod';
import { gitSafeRef, type GitCompareFileSummary } from '#shared/git/git-workbench.js';
import type { LocalGit } from './git-cli.js';
import { readGitCompareSummary } from './git-compare.js';

export const MAX_COMPARE_PROMPT_CONTEXT_CHARS = 12_000;
const LARGE_DIFF_LINE_THRESHOLD = 400;
const LARGE_DIFF_FILE_THRESHOLD = 15;
const MAX_CHECKLIST_PATHS = 20;

export const compareAiReviewRequest = z.strictObject({
  baseRef: gitSafeRef,
  headRef: gitSafeRef,
  maxFiles: z.number().int().min(1).max(30).default(12),
});
export type CompareAiReviewRequest = z.input<typeof compareAiReviewRequest>;

export const compareAiReviewChecklistSeverity = z.enum(['high', 'medium', 'info']);
export type CompareAiReviewChecklistSeverity = z.infer<typeof compareAiReviewChecklistSeverity>;

export const compareAiReviewChecklistCategory = z.enum([
  'security',
  'schema',
  'config',
  'tests',
  'scale',
  'general',
]);
export type CompareAiReviewChecklistCategory = z.infer<typeof compareAiReviewChecklistCategory>;

export const compareAiReviewChecklistItem = z.strictObject({
  id: z.string().min(1),
  severity: compareAiReviewChecklistSeverity,
  category: compareAiReviewChecklistCategory,
  title: z.string().min(1),
  detail: z.string().min(1),
  paths: z.array(z.string()),
});
export type CompareAiReviewChecklistItem = z.infer<typeof compareAiReviewChecklistItem>;

export const compareAiReviewResponse = z.strictObject({
  baseRef: gitSafeRef,
  headRef: gitSafeRef,
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  fileCount: z.number().int().nonnegative(),
  totalAdded: z.number().int().nonnegative(),
  totalRemoved: z.number().int().nonnegative(),
  checklist: z.array(compareAiReviewChecklistItem),
  promptContext: z.string().max(MAX_COMPARE_PROMPT_CONTEXT_CHARS),
});
export type CompareAiReviewResponse = z.infer<typeof compareAiReviewResponse>;

const SECURITY_PATH_PATTERN =
  /(^|\/)(auth|token|crypto|security|permission|permissions|middleware|rbac|oauth|session|secret|credential|git-hunk-ops|git-conflict-write|git-tags|exec|spawn)([^/]*)\b|(^|\/)server\/http\//iu;
const SCHEMA_PATH_PATTERN =
  /(^|\/)(shared\/|migrations?\/|schema\/|prisma\/|drizzle\/|package\.json$|package-lock\.json$|pnpm-lock\.yaml$|yarn\.lock$|bun\.lockb?$)|(\.sql$|\.prisma$)/iu;
const CONFIG_PATH_PATTERN =
  /(^|\/)(\.env(\.[^/]*)?|tsconfig(\.[^/]*)?\.json$|vite\.config\.[^/]+$|oxlintrc\.json$|\.oxlintrc\.json$|\.oxfmtrc\.json$|Dockerfile|\.github\/workflows\/)/iu;
const TEST_PATH_PATTERN = /\.(test|spec)\.[cm]?[jt]sx?$/iu;
const SOURCE_PATH_PATTERN = /\.[cm]?[jt]sx?$/iu;

function isDeclarationFile(path: string): boolean {
  return path.endsWith('.d.ts') || path.endsWith('.d.mts') || path.endsWith('.d.cts');
}

function buildChecklist(
  files: readonly GitCompareFileSummary[],
  totalAdded: number,
  totalRemoved: number,
): CompareAiReviewChecklistItem[] {
  const checklist: CompareAiReviewChecklistItem[] = [];
  const paths = files.map((file) => file.path);

  const securityPaths = paths.filter((path) => SECURITY_PATH_PATTERN.test(path));
  if (securityPaths.length > 0) {
    checklist.push({
      id: 'security-sensitive-paths',
      severity: 'high',
      category: 'security',
      title: 'Security or route boundary files changed',
      detail:
        'Verify authentication, authorization, input validation, and error handling for all modified sensitive or HTTP route files.',
      paths: securityPaths.slice(0, MAX_CHECKLIST_PATHS),
    });
  }

  const schemaPaths = paths.filter((path) => SCHEMA_PATH_PATTERN.test(path));
  if (schemaPaths.length > 0) {
    checklist.push({
      id: 'schema-or-dependency-changes',
      severity: 'medium',
      category: 'schema',
      title: 'Shared contracts, schema, or dependencies changed',
      detail:
        'Check backward compatibility, migration safety, lockfile consistency, and downstream consumers.',
      paths: schemaPaths.slice(0, MAX_CHECKLIST_PATHS),
    });
  }

  const configPaths = paths.filter((path) => CONFIG_PATH_PATTERN.test(path));
  if (configPaths.length > 0) {
    checklist.push({
      id: 'config-changes',
      severity: 'info',
      category: 'config',
      title: 'Build, tooling, or environment configuration changed',
      detail: 'Confirm defaults remain safe across local development and production builds.',
      paths: configPaths.slice(0, MAX_CHECKLIST_PATHS),
    });
  }

  const hasTestChange = paths.some((path) => TEST_PATH_PATTERN.test(path));
  const untestedSourcePaths = paths.filter(
    (path) =>
      SOURCE_PATH_PATTERN.test(path) && !TEST_PATH_PATTERN.test(path) && !isDeclarationFile(path),
  );
  if (untestedSourcePaths.length > 0 && !hasTestChange) {
    checklist.push({
      id: 'missing-test-updates',
      severity: 'medium',
      category: 'tests',
      title: 'Source files modified without test updates',
      detail: 'Add or update .test./.spec. coverage for changed behavior and edge cases.',
      paths: untestedSourcePaths.slice(0, MAX_CHECKLIST_PATHS),
    });
  }

  const churn = totalAdded + totalRemoved;
  if (churn > LARGE_DIFF_LINE_THRESHOLD || files.length > LARGE_DIFF_FILE_THRESHOLD) {
    checklist.push({
      id: 'large-diff-scale',
      severity: 'medium',
      category: 'scale',
      title: 'Large diff scope',
      detail: `Change touches ${files.length} files (+${totalAdded}/-${totalRemoved} lines). Consider splitting review by module or verifying incremental safety.`,
      paths: paths.slice(0, MAX_CHECKLIST_PATHS),
    });
  }

  const hasElevatedRisk = checklist.some(
    (item) => item.severity === 'high' || item.severity === 'medium',
  );
  if (!hasElevatedRisk) {
    checklist.push({
      id: 'general-clean-diff',
      severity: 'info',
      category: 'general',
      title: 'No elevated automated risk triggers',
      detail: `Reviewed ${files.length} changed file(s) (+${totalAdded}/-${totalRemoved}). Focus on functional correctness and clarity.`,
      paths: paths.slice(0, MAX_CHECKLIST_PATHS),
    });
  }

  return checklist;
}

function truncateUtf16Safe(value: string, maxCodeUnits: number): string {
  if (value.length <= maxCodeUnits) {
    return value;
  }
  let end = maxCodeUnits;
  if (end > 0) {
    const code = value.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return value.slice(0, end);
}

function buildPromptContext(params: {
  baseRef: string;
  headRef: string;
  ahead: number;
  behind: number;
  files: readonly GitCompareFileSummary[];
  totalAdded: number;
  totalRemoved: number;
  maxFiles: number;
  checklist: readonly CompareAiReviewChecklistItem[];
}): string {
  const lines: string[] = [
    `# Pre-Review Context: \`${params.baseRef}...${params.headRef}\``,
    '',
    `- Ahead: ${params.ahead} | Behind: ${params.behind}`,
    `- Files changed: ${params.files.length} (+${params.totalAdded}/-${params.totalRemoved})`,
    '',
    '## Checklist',
    ...params.checklist.map(
      (item) =>
        `- [${item.severity.toUpperCase()}] (${item.category}) ${item.title}: ${item.detail}`,
    ),
    '',
    '## Top Changed Files',
  ];

  const topFiles = [...params.files]
    .sort((a, b) => (b.added ?? 0) + (b.removed ?? 0) - ((a.added ?? 0) + (a.removed ?? 0)))
    .slice(0, params.maxFiles);

  for (const file of topFiles) {
    const stat = file.binary ? 'binary' : `+${file.added ?? 0}/-${file.removed ?? 0}`;
    lines.push(`- \`${file.status}\` \`${file.path}\` (${stat})`);
  }

  const omitted = params.files.length - topFiles.length;
  if (omitted > 0) {
    lines.push(`- ... and ${omitted} more file(s)`);
  }

  const full = lines.join('\n');
  if (full.length <= MAX_COMPARE_PROMPT_CONTEXT_CHARS) {
    return full;
  }

  const truncationSuffix = '\n\n... [truncated]';
  return (
    truncateUtf16Safe(full, MAX_COMPARE_PROMPT_CONTEXT_CHARS - truncationSuffix.length) +
    truncationSuffix
  );
}

export async function buildComparePreReview(
  git: LocalGit,
  req: CompareAiReviewRequest,
  signal?: AbortSignal,
): Promise<CompareAiReviewResponse> {
  const parsed = compareAiReviewRequest.parse(req);
  const summary = await readGitCompareSummary(
    git,
    { baseRef: parsed.baseRef, headRef: parsed.headRef },
    signal,
  );
  const checklist = buildChecklist(summary.files, summary.totalAdded, summary.totalRemoved);
  const promptContext = buildPromptContext({
    baseRef: summary.baseRef,
    headRef: summary.headRef,
    ahead: summary.ahead,
    behind: summary.behind,
    files: summary.files,
    totalAdded: summary.totalAdded,
    totalRemoved: summary.totalRemoved,
    maxFiles: parsed.maxFiles,
    checklist,
  });

  return compareAiReviewResponse.parse({
    baseRef: summary.baseRef,
    headRef: summary.headRef,
    ahead: summary.ahead,
    behind: summary.behind,
    fileCount: summary.files.length,
    totalAdded: summary.totalAdded,
    totalRemoved: summary.totalRemoved,
    checklist,
    promptContext,
  });
}
