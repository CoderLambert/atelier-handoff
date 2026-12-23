/**
 * @file Code Explorer IDE Worker 端 AI 工具修改文件提取与最近修改列表维护纯函数。
 * @implementation 从 Agent Hook beforeToolCall/afterToolCall 载荷中安全提取被写入/编辑的相对路径，自动归一绝对路径并拒绝越界路径，维护按时间倒序去重的有界列表。
 * @updated 2026-12-21T01:28:00-08:00
 */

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

function normalizeSlashes(value) {
  return String(value || '')
    .replace(/\\/gu, '/')
    .replace(/\/+/gu, '/');
}

/**
 * Normalizes a raw path from tool input into a workspace-relative POSIX path, or null if outside workspace.
 */
export function normalizeWorkspaceRelativePath(rawPath, workspacePath) {
  const trimmed = normalizeSlashes(String(rawPath || '').trim());
  if (!trimmed || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null;

  let rel = trimmed;
  const ws = normalizeSlashes(String(workspacePath || '').trim()).replace(/\/+$/u, '');
  if (ws && (rel === ws || rel.startsWith(`${ws}/`))) {
    rel = rel.slice(ws.length);
  } else if (rel.startsWith('/') || rel.startsWith('~') || /^[A-Za-z]:\//u.test(rel)) {
    // Absolute path outside workspace root.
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
export function isFileMutatingTool(toolName) {
  const normalized = String(toolName || '')
    .trim()
    .toLowerCase();
  if (!normalized) return false;
  if (FILE_MUTATING_TOOL_NAMES.has(normalized)) return true;
  // Support namespaced MCP / plugin tools ending with a known mutating verb.
  const tail = normalized.split(/[:/.]/u).pop() || '';
  return FILE_MUTATING_TOOL_NAMES.has(tail);
}

/**
 * Extracts workspace-relative file paths from an agent tool call input payload.
 */
export function extractTouchedPathsFromToolInput(toolName, toolInput, workspacePath) {
  if (!isFileMutatingTool(toolName)) return [];
  if (!toolInput || typeof toolInput !== 'object') return [];

  const candidates = [];
  const collectString = (val) => {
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
      if (edit && typeof edit === 'object') {
        collectString(edit.file_path);
        collectString(edit.filePath);
        collectString(edit.path);
      }
    }
  }

  if (Array.isArray(toolInput.files)) {
    for (const file of toolInput.files) {
      if (typeof file === 'string') collectString(file);
      else if (file && typeof file === 'object') {
        collectString(file.path);
        collectString(file.file_path);
      }
    }
  }

  const seen = new Set();
  const result = [];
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
export function mergeAiTouchedFiles(existing, incomingPaths, meta, maxItems = 50) {
  const now = typeof meta?.at === 'number' ? meta.at : Date.now();
  const toolName = typeof meta?.toolName === 'string' ? meta.toolName : 'edit';
  const runId = typeof meta?.runId === 'string' ? meta.runId : null;

  const byPath = new Map();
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
