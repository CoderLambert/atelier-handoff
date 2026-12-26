/**
 * @file Code Explorer IDE Worker 端 AI 工具修改文件提取与最近修改列表维护纯函数。
 * @implementation 从 Agent Hook beforeToolCall/afterToolCall 载荷中安全提取被写入/编辑的相对路径，自动归一绝对路径并拒绝越界路径，维护按时间倒序去重的有界列表。
 * @updated 2026-12-26T03:35:00-06:00
 */

export interface AiTouchedFileEntry {
  path: string;
  toolName: string;
  runId: string | null;
  at: number;
}

export interface AiTouchedFileMeta {
  at?: number;
  toolName?: string;
  runId?: string | null;
}

const FILE_MUTATING_TOOL_NAMES = new Set([
  'write',
  'edit',
  'multiedit',
  'notebookedit',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
  'create_file',
  'edit_file',
  'str_replace_editor',
  'apply_patch',
  'patch_file',
  'fs.writefile',
  'fs.createfile',
  'fs.rename',
]);

function normalizeSlashes(value: unknown): string {
  return String(value || '')
    .replace(/\\/gu, '/')
    .replace(/\/+/gu, '/');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Normalizes a raw path from tool input into a workspace-relative POSIX path, or null if outside workspace.
 */
export function normalizeWorkspaceRelativePath(
  rawPath: unknown,
  workspacePath?: string | null,
): string | null {
  const trimmed = normalizeSlashes(String(rawPath || '').trim());
  if (!trimmed || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null;

  let rel = trimmed;
  const ws = normalizeSlashes(String(workspacePath || '').trim()).replace(/\/+$/u, '');
  if (ws && (rel === ws || rel.startsWith(`${ws}/`))) {
    rel = rel.slice(ws.length);
  } else if (rel.startsWith('/') || rel.startsWith('~') || /^[A-Za-z]:\//u.test(rel)) {
    return null;
  }

  rel = rel
    .replace(/^(\.\/)+/u, '')
    .replace(/^\/+/u, '')
    .replace(/\/+$/u, '');
  if (!rel || rel === '.' || rel === '..') return null;
  if (rel.split('/').some((seg) => seg === '..')) return null;
  return rel;
}

/**
 * Checks whether a tool name represents a file-mutating agent tool.
 */
export function isFileMutatingTool(toolName: unknown): boolean {
  const normalized = String(toolName || '')
    .trim()
    .toLowerCase();
  if (!normalized) return false;
  if (FILE_MUTATING_TOOL_NAMES.has(normalized)) return true;
  const tail = normalized.split(/[:/.]/u).pop() || '';
  return FILE_MUTATING_TOOL_NAMES.has(tail);
}

/**
 * Extracts workspace-relative file paths from an agent tool call input payload.
 */
export function extractTouchedPathsFromToolInput(
  toolName: unknown,
  toolInput: unknown,
  workspacePath?: string | null,
): string[] {
  if (!isFileMutatingTool(toolName)) return [];
  if (!isRecord(toolInput)) return [];

  const candidates: string[] = [];
  const collectString = (val: unknown): void => {
    if (typeof val === 'string' && val.trim()) {
      candidates.push(val);
    }
  };

  for (const key of [
    'file_path',
    'filePath',
    'path',
    'TargetFile',
    'targetFile',
    'notebook_path',
    'toPath',
  ]) {
    collectString(toolInput[key]);
  }

  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) {
      if (isRecord(edit)) {
        collectString(edit.file_path);
        collectString(edit.filePath);
        collectString(edit.path);
      }
    }
  }

  if (Array.isArray(toolInput.files)) {
    for (const file of toolInput.files) {
      if (typeof file === 'string') collectString(file);
      else if (isRecord(file)) {
        collectString(file.path);
        collectString(file.file_path);
      }
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of candidates) {
    const rel = normalizeWorkspaceRelativePath(raw, workspacePath);
    if (rel && !seen.has(rel)) {
      seen.add(rel);
      result.push(rel);
    }
  }
  return result;
}

/**
 * Prepends newly touched file paths into a deduped, bounded list (newest first).
 */
export function mergeAiTouchedFiles(
  existing: readonly AiTouchedFileEntry[] | null | undefined,
  incomingPaths: readonly string[],
  meta?: AiTouchedFileMeta,
  maxItems = 50,
): AiTouchedFileEntry[] {
  const now = typeof meta?.at === 'number' ? meta.at : Date.now();
  const toolName = typeof meta?.toolName === 'string' ? meta.toolName : 'edit';
  const runId = typeof meta?.runId === 'string' ? meta.runId : null;

  const byPath = new Map<string, AiTouchedFileEntry>();
  for (const p of incomingPaths) {
    if (typeof p === 'string' && p.trim()) {
      byPath.set(p, { path: p, toolName, runId, at: now });
    }
  }
  for (const item of existing || []) {
    if (item && typeof item.path === 'string' && !byPath.has(item.path)) {
      byPath.set(item.path, item);
    }
  }
  return Array.from(byPath.values()).slice(0, Math.max(1, maxItems));
}
