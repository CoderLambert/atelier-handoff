/**
 * @file 提供授权项目目录浏览、模糊文件查找与全文内容检索能力。
 * @implementation 复用 path-policy 路径安全边界，支持中止信号控制的目录枚举与跨文件文本检索。
 * @updated 2026-12-26T20:08:00-08:00
 */
import { lstat, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import { MAX_TEXT, isSensitiveProjectParts, resolveProjectPath } from './path-policy.js';
import { readProjectText } from './project-read.js';

export async function listProjectFiles(root: string, input = '') {
  const target = await resolveProjectPath(root, input, { directory: true });
  const entries = await readdir(target, { withFileTypes: true });
  const baseParts = relative(root, target).split(sep).filter(Boolean);
  const items = [];
  for (const entry of entries.sort(
    (a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name),
  )) {
    if (
      isSensitiveProjectParts([...baseParts, entry.name], { directory: entry.isDirectory() }) ||
      entry.isSymbolicLink() ||
      (!entry.isDirectory() && !entry.isFile())
    )
      continue;
    const full = join(target, entry.name);
    let stat;
    try {
      stat = await lstat(full);
    } catch {
      continue;
    }
    if (stat.isFile() && stat.nlink !== 1) continue;
    items.push({
      name: entry.name,
      path: relative(root, full),
      isDirectory: entry.isDirectory(),
      size: stat.size,
    });
    if (items.length >= 500) break;
  }
  return { path: relative(root, target), items };
}
export async function findProjectFiles(root: string, query = '', limit = 50) {
  const toPosix = (p: string) => p.replace(/\\/g, '/');
  const rawQuery = query.trim().replace(/^[/\\]+/, '');
  const normalized = toPosix(rawQuery);

  const hasSlash = normalized.includes('/');
  let startDir = '';
  let filter = normalized.toLowerCase();

  if (hasSlash) {
    const lastSlash = normalized.lastIndexOf('/');
    const candidateDir = normalized.slice(0, lastSlash);
    const filterPart = normalized.slice(lastSlash + 1).toLowerCase();
    try {
      await resolveProjectPath(root, candidateDir, { directory: true });
      startDir = candidateDir;
      filter = filterPart;
    } catch {
      startDir = '';
      filter = normalized.toLowerCase();
    }
  }

  const directDirs: { name: string; path: string; isDirectory: boolean; size: number }[] = [];
  const directFiles: { name: string; path: string; isDirectory: boolean; size: number }[] = [];
  const nestedMatches: { name: string; path: string; isDirectory: boolean; size: number }[] = [];
  let examined = 0;

  let startEntries;
  try {
    const target = await resolveProjectPath(root, startDir, { directory: true });
    startEntries = await readdir(target, { withFileTypes: true });
  } catch {
    return { path: startDir, items: [] };
  }

  const sortedStart = [...startEntries].sort(
    (a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name),
  );

  for (const entry of sortedStart) {
    const rel = startDir ? `${startDir}/${entry.name}` : entry.name;
    if (
      isSensitiveProjectParts(rel.split('/').filter(Boolean), { directory: entry.isDirectory() }) ||
      entry.isSymbolicLink() ||
      (!entry.isDirectory() && !entry.isFile())
    )
      continue;

    examined++;
    const lowerName = entry.name.toLowerCase();
    const isMatch = !filter || lowerName.includes(filter);

    if (entry.isDirectory()) {
      if (isMatch) {
        directDirs.push({
          name: entry.name,
          path: rel,
          isDirectory: true,
          size: 0,
        });
      }
    } else if (entry.isFile()) {
      if (isMatch) {
        let stat;
        try {
          stat = await lstat(join(root, rel));
        } catch {
          continue;
        }
        if (!stat.isFile() || stat.nlink !== 1) continue;
        directFiles.push({
          name: entry.name,
          path: rel,
          isDirectory: false,
          size: stat.size,
        });
      }
    }
  }

  const walk = async (dir: string, depth: number) => {
    if (
      depth > 8 ||
      examined >= 2000 ||
      directDirs.length + directFiles.length + nestedMatches.length >= limit
    )
      return;

    let entries;
    try {
      const target = await resolveProjectPath(root, dir, { directory: true });
      entries = await readdir(target, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const rel = `${dir}/${entry.name}`;
      if (
        isSensitiveProjectParts(rel.split('/').filter(Boolean), {
          directory: entry.isDirectory(),
        }) ||
        entry.isSymbolicLink() ||
        (!entry.isDirectory() && !entry.isFile())
      )
        continue;

      examined++;
      const lowerName = entry.name.toLowerCase();
      const lowerRel = rel.toLowerCase();
      const isMatch = !filter || lowerName.includes(filter) || lowerRel.includes(filter);

      if (entry.isDirectory()) {
        if (isMatch && filter) {
          nestedMatches.push({
            name: entry.name,
            path: rel,
            isDirectory: true,
            size: 0,
          });
        }
        await walk(rel, depth + 1);
        if (directDirs.length + directFiles.length + nestedMatches.length >= limit) return;
      } else if (entry.isFile()) {
        if (isMatch) {
          let stat;
          try {
            stat = await lstat(join(root, rel));
          } catch {
            continue;
          }
          if (!stat.isFile() || stat.nlink !== 1) continue;
          nestedMatches.push({
            name: entry.name,
            path: rel,
            isDirectory: false,
            size: stat.size,
          });
          if (directDirs.length + directFiles.length + nestedMatches.length >= limit) return;
        }
      }
    }
  };

  for (const entry of sortedStart) {
    const rel = startDir ? `${startDir}/${entry.name}` : entry.name;
    if (
      entry.isDirectory() &&
      !isSensitiveProjectParts(rel.split('/').filter(Boolean), { directory: true }) &&
      !entry.isSymbolicLink()
    ) {
      await walk(rel, 1);
      if (directDirs.length + directFiles.length + nestedMatches.length >= limit) break;
    }
  }

  let results: { name: string; path: string; isDirectory: boolean; size: number }[];
  if (filter) {
    const combined = [...directDirs, ...directFiles, ...nestedMatches];
    combined.sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aExact = aName === filter;
      const bExact = bName === filter;
      if (aExact !== bExact) return aExact ? -1 : 1;
      const aStarts = aName.startsWith(filter);
      const bStarts = bName.startsWith(filter);
      if (aStarts !== bStarts) return aStarts ? -1 : 1;
      const aContains = aName.includes(filter);
      const bContains = bName.includes(filter);
      if (aContains !== bContains) return aContains ? -1 : 1;
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.path.localeCompare(b.path);
    });
    results = combined.slice(0, limit);
  } else {
    results = [...directDirs, ...directFiles, ...nestedMatches].slice(0, limit);
  }

  return { path: startDir, items: results };
}
export async function searchProject(root: string, query: string, signal: AbortSignal) {
  const matches: { path: string; line: number; text: string }[] = [];
  let examined = 0;
  let truncated = false;
  const walk = async (directory: string, depth: number) => {
    if (depth > 12 || examined >= 1500 || matches.length >= 100) {
      truncated = true;
      return;
    }
    signal.throwIfAborted();
    const { items } = await listProjectFiles(root, directory);
    for (const item of items) {
      signal.throwIfAborted();
      if (++examined > 1500 || matches.length >= 100) {
        truncated = true;
        break;
      }
      if (item.isDirectory) await walk(item.path, depth + 1);
      else if (item.size <= MAX_TEXT) {
        try {
          const text = await readProjectText(root, item.path);
          for (const [index, line] of text.split('\n').entries())
            if (line.toLowerCase().includes(query.toLowerCase())) {
              matches.push({ path: item.path, line: index + 1, text: line.slice(0, 300) });
              if (matches.length >= 100) break;
            }
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
        }
      }
    }
  };
  await walk('', 0);
  return { matches, truncated, examined };
}
