/**
 * @file 计算提交差异详情中每个文件卡片的折叠键与初始/全量折叠集合。
 * @implementation 统一带路径与无路径回退片段的折叠标识，并默认折叠超大原始补丁以防止界面溢展示与卡顿。
 * @updated 2026-12-28T16:46:00-08:00
 */
import type { PatchFile } from '../diff-model';

const OVERSIZED_RAW_COLLAPSE_THRESHOLD = 50_000;
const LARGE_TEXT_LINE_THRESHOLD = 200;
const AUTO_COLLAPSE_FILE_COUNT_THRESHOLD = 4;
const AUTO_EXPAND_FIRST_FILES = 3;

export function patchFileKey(file: PatchFile, index: number): string {
  return file.path ? `${index}:${file.path}` : `file-${index}`;
}

export function getInitialCollapsedKeys(files: readonly PatchFile[]): Set<string> {
  if (files.length <= 1) return new Set();
  const collapsed = new Set<string>();
  const manyFiles = files.length > AUTO_COLLAPSE_FILE_COUNT_THRESHOLD;
  files.forEach((file, index) => {
    const isOversizedRaw =
      file.kind === 'raw' && !file.binary && file.text.length > OVERSIZED_RAW_COLLAPSE_THRESHOLD;
    const isLargeText =
      file.kind === 'text' && file.added + file.removed > LARGE_TEXT_LINE_THRESHOLD;
    if (
      isOversizedRaw ||
      (manyFiles && (index >= AUTO_EXPAND_FIRST_FILES || isLargeText || file.kind === 'raw'))
    ) {
      collapsed.add(patchFileKey(file, index));
    }
  });
  return collapsed;
}

export function getAllCollapsedKeys(files: readonly PatchFile[]): Set<string> {
  const all = new Set<string>();
  files.forEach((file, index) => {
    all.add(patchFileKey(file, index));
  });
  return all;
}
