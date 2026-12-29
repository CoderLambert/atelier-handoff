/**
 * @file 计算提交差异详情中每个文件卡片的折叠键与初始/全量折叠集合。
 * @implementation 统一带路径、无路径补丁片段与提交文件摘要的折叠标识，默认仅展开前 3 个符合体积与行数阈值的非二进制文件以防止卡顿。
 * @updated 2026-12-28T23:50:00-08:00
 */
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import type { PatchFile } from '../diff-model';

const OVERSIZED_RAW_COLLAPSE_THRESHOLD = 50_000;
const LARGE_TEXT_LINE_THRESHOLD = 200;
const LARGE_BLOB_SIZE_THRESHOLD = 100_000;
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

export function commitFileKey(
  file: Pick<GitCommitFileSummary, 'path' | 'previousPath'>,
  index: number,
): string {
  return `${index}:${file.path}`;
}

export function getInitialCollapsedSummaryKeys(
  files: readonly GitCommitFileSummary[],
): Set<string> {
  if (files.length <= 1) return new Set();
  const collapsed = new Set<string>();
  let expandedCount = 0;
  files.forEach((file, index) => {
    const totalLines = (file.added ?? 0) + (file.removed ?? 0);
    const blobSize = file.blobSize ?? 0;
    const eligible =
      !file.binary &&
      !file.submodule &&
      totalLines <= LARGE_TEXT_LINE_THRESHOLD &&
      blobSize <= LARGE_BLOB_SIZE_THRESHOLD;
    if (eligible && expandedCount < AUTO_EXPAND_FIRST_FILES) {
      expandedCount += 1;
    } else {
      collapsed.add(commitFileKey(file, index));
    }
  });
  return collapsed;
}

export function getAllCollapsedSummaryKeys(files: readonly GitCommitFileSummary[]): Set<string> {
  const all = new Set<string>();
  files.forEach((file, index) => {
    all.add(commitFileKey(file, index));
  });
  return all;
}
