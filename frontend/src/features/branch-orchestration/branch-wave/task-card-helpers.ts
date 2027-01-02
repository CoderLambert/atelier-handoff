/**
 * @file 提供分支任务卡片的路径折叠截断与任务内容单行摘要提取纯函数。
 * @implementation 限制默认展示的独占路径数量并计算剩余折叠计数，以及从多行任务 Prompt 中提取干净的首行预览文案。
 * @updated 2027-01-02T12:40:00+08:00
 */

export const DEFAULT_VISIBLE_EXCLUSIVE_PATHS = 3;

export function sliceVisiblePaths(
  paths: readonly string[],
  expanded: boolean,
  limit = DEFAULT_VISIBLE_EXCLUSIVE_PATHS,
): { readonly visible: readonly string[]; readonly hiddenCount: number } {
  if (expanded || paths.length <= limit) {
    return { visible: paths, hiddenCount: 0 };
  }
  return {
    visible: paths.slice(0, limit),
    hiddenCount: paths.length - limit,
  };
}

export function extractTaskPromptPreview(promptText: string): string {
  for (const rawLine of promptText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const cleaned = trimmed.replace(/^#{1,6}\s+/, '').trim();
    if (cleaned) return cleaned;
  }
  return '';
}
