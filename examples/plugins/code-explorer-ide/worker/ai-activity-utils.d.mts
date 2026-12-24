/**
 * @file Code Explorer IDE worker ai-activity-utils.mjs 类型声明。
 * @implementation 为测试与 NodeNext TypeScript 校验提供 ai-activity-utils.mjs 导出函数的精确类型签名。
 * @updated 2026-12-22T23:02:00-08:00
 */
export interface AiTouchedEntry {
  readonly path: string;
  readonly toolName: string;
  readonly runId: string | null;
  readonly at: number;
}

export function normalizeWorkspaceRelativePath(rawPath: unknown, workspacePath?: string): string | null;
export function isFileMutatingTool(toolName: unknown): boolean;
export function extractTouchedPathsFromToolInput(
  toolName: unknown,
  toolInput: unknown,
  workspacePath?: string,
): string[];
export function mergeAiTouchedFiles(
  existing: readonly AiTouchedEntry[] | undefined,
  incomingPaths: readonly string[],
  meta: { readonly toolName?: string; readonly runId?: string | null; readonly at?: number },
  maxItems?: number,
): AiTouchedEntry[];
