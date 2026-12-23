/**
 * @file 提供文件树右键菜单的纯函数辅助（剪贴板粘贴守卫、防冲突副本命名、目录搜索 glob 与对话引用格式化）。
 * @implementation 保持零 DOM/Worker 依赖，确保所有右键菜单动作边界与防环路规则可独立单测。
 * @updated 2026-12-22T18:33:00-08:00
 */
import { getParentDir, normalizeTreePath } from './file-tree-navigation';

export interface FileTreeClipboardEntry {
  readonly path: string;
  readonly mode: 'cut' | 'copy';
  readonly isDirectory: boolean;
}

export function buildDuplicateName(
  name: string,
  existingNames: ReadonlySet<string>,
  isDirectory: boolean,
): string {
  const dotIndex = isDirectory ? -1 : name.lastIndexOf('.');
  const hasExt = !isDirectory && dotIndex > 0;
  const stem = hasExt ? name.slice(0, dotIndex) : name;
  const ext = hasExt ? name.slice(dotIndex) : '';

  const firstCandidate = `${stem} copy${ext}`;
  if (!existingNames.has(firstCandidate)) {
    return firstCandidate;
  }
  for (let idx = 2; idx < 10_000; idx += 1) {
    const candidate = `${stem} copy ${idx}${ext}`;
    if (!existingNames.has(candidate)) {
      return candidate;
    }
  }
  return `${stem} copy ${Date.now()}${ext}`;
}

export function resolvePasteDestinationDir(targetPath: string, isDirectory: boolean): string {
  const clean = normalizeTreePath(targetPath);
  if (isDirectory) return clean;
  return getParentDir(clean);
}

export function canPasteIntoTarget(
  clipboard: FileTreeClipboardEntry | null,
  targetDir: string,
): boolean {
  if (!clipboard) return false;
  const sourcePath = normalizeTreePath(clipboard.path);
  const destDir = normalizeTreePath(targetDir);
  if (!sourcePath) return false;
  if (clipboard.isDirectory) {
    if (destDir === sourcePath || destDir.startsWith(`${sourcePath}/`)) {
      return false;
    }
  }
  if (clipboard.mode === 'cut' && getParentDir(sourcePath) === destDir) {
    return false;
  }
  return true;
}

export function buildChatPathReference(targetPath: string, isDirectory: boolean): string {
  const clean = normalizeTreePath(targetPath);
  if (!clean) return '';
  return isDirectory ? `\`@${clean}/\`` : `\`@${clean}\``;
}

export function buildFolderIncludeGlob(dirPath: string): string {
  const clean = normalizeTreePath(dirPath);
  return clean ? `${clean}/**` : '';
}
