/**
 * @file Code Explorer IDE 文件树纯逻辑：可见节点扁平化、键盘导航状态转移、路径校验与置顶路径迁移。
 * @implementation 保持零 React/DOM 依赖以便 node:test 直接覆盖 ↑/↓/←/→/Home/End/Enter/F2/Delete 导航与目录前缀重命名边界。
 * @updated 2026-12-20T22:06:00-08:00
 */
export interface TreeDirEntry {
  readonly name: string;
  readonly isDirectory?: boolean;
  readonly kind?: string;
}

export interface VisibleTreeNode {
  readonly path: string;
  readonly name: string;
  readonly depth: number;
  readonly isDirectory: boolean;
  readonly parentPath: string;
  readonly isExpanded: boolean;
}

export type TreeKeyAction =
  | { readonly type: 'focus'; readonly path: string }
  | { readonly type: 'expand'; readonly path: string }
  | { readonly type: 'collapse'; readonly path: string }
  | { readonly type: 'open'; readonly path: string }
  | { readonly type: 'toggle'; readonly path: string }
  | { readonly type: 'rename'; readonly path: string }
  | { readonly type: 'delete'; readonly path: string }
  | { readonly type: 'noop' };

export type EntryNameValidation =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly error: string };

export function normalizeTreePath(raw: string): string {
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

export function getParentDir(filePath: string): string {
  const norm = normalizeTreePath(filePath);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

export function getAncestorDirs(filePath: string): readonly string[] {
  const norm = normalizeTreePath(filePath);
  if (!norm) return [''];
  const parts = norm.split('/').filter(Boolean);
  const ancestors: string[] = [''];
  for (let i = 1; i < parts.length; i += 1) {
    ancestors.push(parts.slice(0, i).join('/'));
  }
  return ancestors;
}

export function validateEntryName(rawName: string): EntryNameValidation {
  const name = rawName.trim();
  if (!name) {
    return { ok: false, error: 'Name cannot be empty.' };
  }
  if (name === '.' || name === '..') {
    return { ok: false, error: 'Name cannot be "." or "..".' };
  }
  if (name.includes('/') || name.includes('\\')) {
    return { ok: false, error: 'Name cannot contain path separators ("/" or "\\").' };
  }
  if (/[\u0000-\u001f\u007f]/u.test(name)) {
    return { ok: false, error: 'Name contains invalid control characters.' };
  }
  return { ok: true, name };
}

export function flattenVisibleTree(
  dirCache: Readonly<Record<string, readonly TreeDirEntry[]>>,
  expanded: ReadonlySet<string>,
  filter: string,
): readonly VisibleTreeNode[] {
  const needle = filter.trim().toLowerCase();

  function walk(dirPath: string, depth: number): VisibleTreeNode[] {
    const entries = dirCache[dirPath];
    if (!entries) return [];

    const out: VisibleTreeNode[] = [];
    for (const entry of entries) {
      const entryPath = dirPath ? `${dirPath}/${entry.name}` : entry.name;
      const isDir = Boolean(entry.isDirectory || entry.kind === 'directory');
      const matchesFilter =
        !needle ||
        entry.name.toLowerCase().includes(needle) ||
        entryPath.toLowerCase().includes(needle);
      const isOpen = expanded.has(entryPath);

      if (isDir) {
        const children = isOpen ? walk(entryPath, depth + 1) : [];
        if (needle && !matchesFilter && children.length === 0) {
          continue;
        }
        out.push({
          path: entryPath,
          name: entry.name,
          depth,
          isDirectory: true,
          parentPath: dirPath,
          isExpanded: isOpen,
        });
        out.push(...children);
      } else {
        if (!matchesFilter) continue;
        out.push({
          path: entryPath,
          name: entry.name,
          depth,
          isDirectory: false,
          parentPath: dirPath,
          isExpanded: false,
        });
      }
    }
    return out;
  }

  return walk('', 0);
}

export function resolveTreeKeyAction(
  nodes: readonly VisibleTreeNode[],
  focusedPath: string | null,
  key: string,
): TreeKeyAction {
  if (nodes.length === 0) return { type: 'noop' };

  const currentIndex = focusedPath ? nodes.findIndex((n) => n.path === focusedPath) : -1;
  const current = currentIndex >= 0 ? nodes[currentIndex] : undefined;

  if (key === 'Home') {
    const first = nodes[0];
    return first ? { type: 'focus', path: first.path } : { type: 'noop' };
  }
  if (key === 'End') {
    const last = nodes[nodes.length - 1];
    return last ? { type: 'focus', path: last.path } : { type: 'noop' };
  }
  if (key === 'ArrowDown') {
    const nextIdx = currentIndex < 0 ? 0 : Math.min(nodes.length - 1, currentIndex + 1);
    const target = nodes[nextIdx];
    return target ? { type: 'focus', path: target.path } : { type: 'noop' };
  }
  if (key === 'ArrowUp') {
    const nextIdx = currentIndex < 0 ? nodes.length - 1 : Math.max(0, currentIndex - 1);
    const target = nodes[nextIdx];
    return target ? { type: 'focus', path: target.path } : { type: 'noop' };
  }

  if (!current) return { type: 'noop' };

  if (key === 'ArrowRight') {
    if (current.isDirectory) {
      if (!current.isExpanded) {
        return { type: 'expand', path: current.path };
      }
      const next = nodes[currentIndex + 1];
      if (next && next.parentPath === current.path) {
        return { type: 'focus', path: next.path };
      }
    }
    return { type: 'noop' };
  }

  if (key === 'ArrowLeft') {
    if (current.isDirectory && current.isExpanded) {
      return { type: 'collapse', path: current.path };
    }
    if (current.parentPath) {
      return { type: 'focus', path: current.parentPath };
    }
    return { type: 'noop' };
  }

  if (key === 'Enter') {
    return current.isDirectory
      ? { type: 'toggle', path: current.path }
      : { type: 'open', path: current.path };
  }

  if (key === 'F2') {
    return { type: 'rename', path: current.path };
  }

  if (key === 'Delete') {
    return { type: 'delete', path: current.path };
  }

  return { type: 'noop' };
}

export function remapPinnedPaths(
  pinned: readonly string[],
  fromPath: string,
  toPath: string,
): readonly string[] {
  const normFrom = normalizeTreePath(fromPath);
  const normTo = normalizeTreePath(toPath);
  if (!normFrom || !normTo || normFrom === normTo) return pinned;
  const prefix = `${normFrom}/`;
  let changed = false;
  const seen = new Set<string>();
  const next: string[] = [];
  for (const item of pinned) {
    const normItem = normalizeTreePath(item);
    let mapped = item;
    if (normItem === normFrom) {
      mapped = normTo;
      changed = true;
    } else if (normItem.startsWith(prefix)) {
      mapped = `${normTo}/${normItem.slice(prefix.length)}`;
      changed = true;
    }
    if (!seen.has(mapped)) {
      seen.add(mapped);
      next.push(mapped);
    }
  }
  return changed ? next : pinned;
}

export function removePinnedByPrefix(
  pinned: readonly string[],
  targetPath: string,
): readonly string[] {
  const normTarget = normalizeTreePath(targetPath);
  if (!normTarget) return pinned;
  const prefix = `${normTarget}/`;
  const next = pinned.filter((item) => {
    const normItem = normalizeTreePath(item);
    return normItem !== normTarget && !normItem.startsWith(prefix);
  });
  return next.length === pinned.length ? pinned : next;
}
