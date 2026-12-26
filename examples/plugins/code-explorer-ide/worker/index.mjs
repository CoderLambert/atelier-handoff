/**
 * @file Code Explorer IDE — Tier 2 Extension Host Worker。
 * @implementation 提供工作区文件读写/监听、Git 状态与差异查询、流式分块读取、有界全局搜索替换与双引擎 Agent Hook，并对监听目录协调串行化、路径/OID 校验及 hostCall 超时做安全加固。
 * @updated 2026-12-26T00:30:00-06:00
 */

import {
  buildSearchRegex,
  createPathFilter,
  findAllContentMatches,
  findAllLineMatches,
  isMultilineQuery,
  replaceInContent,
} from './search-utils.mjs';
import { extractTouchedPathsFromToolInput, mergeAiTouchedFiles } from './ai-activity-utils.mjs';

const pendingHostCalls = new Map();
const activeStreams = new Map();
let hostCallSeq = 0;
let recentToolCalls = 0;
const pendingAiToolPaths = new Map();
let aiTouchedFiles = [];
const MAX_WATCHED_DIRS = 12;
const watchedFileSet = new Set();
const activeDirWatchers = new Map();
const pendingWatchChanges = new Map();
let watchFlushTimer = null;
let watchGeneration = 0;
let watchReconcileChain = Promise.resolve();

function normalizeWatchedRelPath(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

function parentDirOf(relPath) {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(0, idx) : '';
}

function scheduleFlushWatchChanges() {
  if (watchFlushTimer) return;
  watchFlushTimer = setTimeout(() => {
    watchFlushTimer = null;
    if (pendingWatchChanges.size === 0) return;
    const changes = Array.from(pendingWatchChanges.entries()).map(([path, eventType]) => ({
      path,
      eventType,
    }));
    pendingWatchChanges.clear();
    emitWorkerEvent('workspace.filesChanged', { changes });
  }, 120);
}

async function runReconcileWatchedFiles(rawPaths, generation) {
  if (generation !== watchGeneration) {
    return {
      watchedFiles: watchedFileSet.size,
      watchedDirs: activeDirWatchers.size,
    };
  }
  watchedFileSet.clear();
  const neededDirs = new Set();
  if (Array.isArray(rawPaths)) {
    for (const raw of rawPaths) {
      const norm = normalizeWatchedRelPath(raw);
      if (!norm) continue;
      watchedFileSet.add(norm);
      if (neededDirs.size < MAX_WATCHED_DIRS) {
        neededDirs.add(parentDirOf(norm));
      }
    }
  }

  for (const [dir, subId] of Array.from(activeDirWatchers.entries())) {
    if (!neededDirs.has(dir)) {
      activeDirWatchers.delete(dir);
      try {
        await hostCall('fs', 'unwatch', { subscriptionId: subId });
      } catch {
        // Ignore already-closed watcher handles.
      }
    }
  }

  for (const dir of neededDirs) {
    if (generation !== watchGeneration) {
      break;
    }
    if (activeDirWatchers.has(dir)) continue;
    try {
      const res = await hostCall('fs', 'watch', { path: dir });
      if (res && typeof res.subscriptionId === 'string') {
        if (generation !== watchGeneration) {
          try {
            await hostCall('fs', 'unwatch', { subscriptionId: res.subscriptionId });
          } catch {
            // Ignore cleanup failure on superseded watch handle.
          }
          break;
        }
        activeDirWatchers.set(dir, res.subscriptionId);
      }
    } catch {
      // Directory may not exist yet or watcher quota reached; ignore gracefully.
    }
  }

  return {
    watchedFiles: watchedFileSet.size,
    watchedDirs: activeDirWatchers.size,
  };
}

function reconcileWatchedFiles(rawPaths) {
  const generation = ++watchGeneration;
  const task = watchReconcileChain.then(
    () => runReconcileWatchedFiles(rawPaths, generation),
    () => runReconcileWatchedFiles(rawPaths, generation),
  );
  watchReconcileChain = task.catch(() => {});
  return task;
}

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'coverage',
  'target',
  '.venv',
  '__pycache__',
  '.idea',
]);

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.bmp',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp3',
  '.mp4',
  '.wav',
  '.mov',
  '.sqlite',
  '.db',
  '.wasm',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
]);

const DEFAULT_HOST_CALL_TIMEOUT_MS = (() => {
  const envVal = Number(process.env.ATELIER_WORKER_HOST_CALL_TIMEOUT_MS);
  if (Number.isFinite(envVal) && envVal >= 50 && envVal <= 300_000) {
    return Math.trunc(envVal);
  }
  return 30_000;
})();

function hostCall(service, method, params, timeoutMs = DEFAULT_HOST_CALL_TIMEOUT_MS) {
  const id = `ce-hc-${++hostCallSeq}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (!pendingHostCalls.has(id)) return;
      pendingHostCalls.delete(id);
      const err = new Error(`Host call ${service}.${method} timed out after ${timeoutMs}ms.`);
      err.code = 'HOST_CALL_TIMEOUT';
      reject(err);
    }, timeoutMs);
    timer.unref?.();
    pendingHostCalls.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
    process.send?.({ kind: 'host-call', id, service, method, params });
  });
}

process.on('disconnect', () => {
  for (const [id, entry] of Array.from(pendingHostCalls.entries())) {
    pendingHostCalls.delete(id);
    const err = new Error('Worker IPC channel disconnected.');
    err.code = 'IPC_DISCONNECTED';
    entry.reject(err);
  }
});

function emitWorkerEvent(event, payload) {
  process.send?.({ kind: 'worker.event', event, payload });
}

function hasBinaryExt(name) {
  const lower = String(name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 && BINARY_EXTS.has(lower.slice(dot));
}

function normalizeRelativePath(raw, fieldName = 'path') {
  if (typeof raw !== 'string') {
    throw new Error(`Parameter "${fieldName}" must be a non-empty string.`);
  }
  const normalized = raw.trim().replace(/\\/gu, '/').replace(/^\.\//u, '');
  if (!normalized) {
    throw new Error(`Parameter "${fieldName}" cannot be empty.`);
  }
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('~') ||
    /^[a-zA-Z]:/u.test(normalized) ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new Error(`Invalid relative path for "${fieldName}": ${raw}`);
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Invalid relative path for "${fieldName}": ${raw}`);
    }
  }
  return segments.join('/');
}

async function statIfExists(targetPath) {
  try {
    return await hostCall('fs', 'stat', { path: targetPath });
  } catch (err) {
    const code = err && typeof err === 'object' ? err.code : undefined;
    if (code === 'FILE_UNAVAILABLE' || code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

function sortDirEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return [...entries].sort((a, b) => {
    const aDir = Boolean(a?.isDirectory || a?.kind === 'directory');
    const bDir = Boolean(b?.isDirectory || b?.kind === 'directory');
    if (aDir !== bDir) return aDir ? -1 : 1;
    return String(a?.name || '').localeCompare(String(b?.name || ''));
  });
}

async function listAllFiles(options) {
  const maxFiles = Math.max(1, Math.min(10000, Number(options?.maxFiles) || 5000));
  // Fast path: single host-side ripgrep/git/parallel-walk IPC call (~15-40ms instead of 300+ serial IPCs).
  try {
    const fast = await hostCall('fs', 'listAllFiles', { maxFiles });
    if (fast && Array.isArray(fast.files)) {
      return {
        files: fast.files,
        truncated: Boolean(fast.truncated),
        totalCount: fast.files.length,
      };
    }
  } catch {
    // Older host without fs.listAllFiles -> fall back to parallelized BFS below.
  }

  const queue = [''];
  const files = [];
  let truncated = false;
  const CONCURRENCY = 8;

  while (queue.length > 0 && files.length < maxFiles) {
    const batch = queue.splice(0, CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (currentDir) => {
        try {
          const entries = await hostCall('fs', 'readdir', { path: currentDir });
          return { currentDir, entries, err: null };
        } catch (err) {
          return { currentDir, entries: null, err };
        }
      }),
    );
    for (const { currentDir, entries, err } of results) {
      if (err) {
        if (currentDir === '') throw err;
        continue;
      }
      const sorted = sortDirEntries(entries);
      for (const entry of sorted) {
        if (files.length >= maxFiles) {
          truncated = true;
          break;
        }
        const name = String(entry?.name || '');
        if (!name) continue;
        const entryPath = currentDir ? `${currentDir}/${name}` : name;
        const isDir = Boolean(entry?.isDirectory || entry?.kind === 'directory');
        if (isDir) {
          if (!IGNORED_DIRS.has(name)) queue.push(entryPath);
          continue;
        }
        files.push(entryPath);
      }
      if (truncated) break;
    }
  }
  if (!truncated && queue.length > 0 && files.length >= maxFiles) {
    truncated = true;
  }

  return {
    files,
    truncated,
    totalCount: files.length,
  };
}

async function searchWorkspace(options) {
  const rawQuery = typeof options?.query === 'string' ? options.query.trim() : '';
  if (!rawQuery) {
    return { query: '', matches: [], scannedFiles: 0, truncated: false, truncatedReason: null };
  }

  const caseSensitive = Boolean(options?.caseSensitive);
  const useRegex = Boolean(options?.regex);
  const wholeWord = Boolean(options?.wholeWord);
  const includeRaw = typeof options?.include === 'string' ? options.include : '';
  const excludeRaw = typeof options?.exclude === 'string' ? options.exclude : '';
  const maxMatches = Math.max(1, Math.min(200, Number(options?.maxMatches) || 100));
  const maxFiles = Math.max(10, Math.min(800, Number(options?.maxFiles) || 400));
  const maxFileBytes = 256 * 1024;

  // Validate regex upfront so invalid user regexes fail deterministically even before spawning rg.
  const matcher = buildSearchRegex({
    query: rawQuery,
    caseSensitive,
    regex: useRegex,
    wholeWord,
  });

  // Prefer host-side ripgrep (`rg --json`) which respects `.gitignore` and native speed;
  // seamlessly fall back to JS directory walker when `rg` is unavailable.
  try {
    const rgResult = await hostCall('fs', 'search', {
      query: rawQuery,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      include: includeRaw || undefined,
      exclude: excludeRaw || undefined,
      maxMatches,
    });
    if (rgResult && typeof rgResult === 'object' && rgResult.engine === 'ripgrep') {
      return rgResult;
    }
  } catch {
    // Host does not expose fs.search or rg unavailable -> fall back to JS walker below.
  }

  const pathFilter = createPathFilter(includeRaw, excludeRaw);

  const queue = [''];
  const matches = [];
  let scannedFiles = 0;
  let truncated = false;
  let truncatedReason = null;

  while (queue.length > 0 && scannedFiles < maxFiles && matches.length < maxMatches) {
    const currentDir = queue.shift();
    let entries;
    try {
      entries = await hostCall('fs', 'readdir', { path: currentDir });
    } catch {
      continue;
    }
    const sorted = sortDirEntries(entries);
    for (const entry of sorted) {
      if (scannedFiles >= maxFiles) {
        truncated = true;
        truncatedReason = truncatedReason || 'maxFiles';
        break;
      }
      if (matches.length >= maxMatches) {
        truncated = true;
        truncatedReason = truncatedReason || 'maxMatches';
        break;
      }
      const name = String(entry?.name || '');
      if (!name) continue;
      const entryPath = currentDir ? `${currentDir}/${name}` : name;
      const isDir = Boolean(entry?.isDirectory || entry?.kind === 'directory');
      if (isDir) {
        if (!IGNORED_DIRS.has(name)) queue.push(entryPath);
        continue;
      }
      if (hasBinaryExt(name)) continue;
      if (!pathFilter.matchesPath(entryPath)) continue;

      let stat;
      try {
        stat = await hostCall('fs', 'stat', { path: entryPath });
      } catch {
        continue;
      }
      if (!stat?.isFile || Number(stat.size || 0) > maxFileBytes) continue;

      scannedFiles += 1;
      let content;
      try {
        content = String(await hostCall('fs', 'readFile', { path: entryPath }));
      } catch {
        continue;
      }
      if (content.includes('\u0000')) continue;

      if (isMultilineQuery(rawQuery, useRegex)) {
        const hits = findAllContentMatches(content, matcher, maxMatches - matches.length);
        for (const hit of hits) {
          matches.push({
            path: entryPath,
            line: hit.line,
            column: hit.column,
            matchText: hit.matchText,
            matchLength: hit.matchLength,
            preview: hit.preview,
          });
          if (matches.length >= maxMatches) {
            truncated = true;
            truncatedReason = 'maxMatches';
            break;
          }
        }
      } else {
        const lines = content.replace(/\r\n/gu, '\n').split('\n');
        for (let i = 0; i < lines.length && matches.length < maxMatches; i += 1) {
          const lineText = lines[i];
          const hits = findAllLineMatches(lineText, matcher);
          for (const hit of hits) {
            matches.push({
              path: entryPath,
              line: i + 1,
              column: hit.column,
              matchText: hit.matchText,
              matchLength: hit.matchLength,
              preview: lineText.trim().slice(0, 180),
            });
            if (matches.length >= maxMatches) {
              truncated = true;
              truncatedReason = 'maxMatches';
              break;
            }
          }
        }
      }
    }
  }

  if (!truncated && queue.length > 0 && scannedFiles >= maxFiles) {
    truncated = true;
    truncatedReason = 'maxFiles';
  }

  return { query: rawQuery, matches, scannedFiles, truncated, truncatedReason };
}

async function replaceWorkspace(options) {
  const rawQuery = typeof options?.query === 'string' ? options.query.trim() : '';
  if (!rawQuery) {
    throw new Error('Search query cannot be empty.');
  }
  const replacement = typeof options?.replacement === 'string' ? options.replacement : '';
  const caseSensitive = Boolean(options?.caseSensitive);
  const useRegex = Boolean(options?.regex);
  const wholeWord = Boolean(options?.wholeWord);
  const maxFileBytes = 256 * 1024;
  const singleMatch =
    options?.singleMatch && typeof options.singleMatch === 'object' ? options.singleMatch : null;
  if (singleMatch && (!Array.isArray(options?.paths) || options.paths.length !== 1)) {
    throw new Error('singleMatch replacement requires exactly one target path in "paths".');
  }

  // Validate regex early before touching any file.
  buildSearchRegex({ query: rawQuery, caseSensitive, regex: useRegex, wholeWord });

  const skipSet = new Set(
    Array.isArray(options?.skipPaths)
      ? options.skipPaths
          .filter((p) => typeof p === 'string' && p.trim())
          .map((p) => normalizeRelativePath(p, 'skipPaths'))
      : [],
  );

  let targetPaths = [];
  let truncated = false;
  let truncatedReason = null;
  if (Array.isArray(options?.paths) && options.paths.length > 0) {
    const seen = new Set();
    for (const rawPath of options.paths) {
      const normalized = normalizeRelativePath(rawPath, 'paths');
      if (!seen.has(normalized)) {
        seen.add(normalized);
        targetPaths.push(normalized);
      }
    }
  } else {
    const scan = await searchWorkspace({
      query: rawQuery,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      include: options?.include,
      exclude: options?.exclude,
      maxMatches: 200,
      maxFiles: Number(options?.maxFiles) || 400,
    });
    targetPaths = [...new Set(scan.matches.map((m) => m.path))];
    truncated = Boolean(scan.truncated);
    truncatedReason = scan.truncatedReason ?? null;
  }

  const replacedFiles = [];
  const skippedFiles = [];
  let totalReplacements = 0;

  for (const relPath of targetPaths) {
    if (skipSet.has(relPath)) {
      skippedFiles.push({ path: relPath, reason: 'dirty-tab' });
      continue;
    }
    const baseName = relPath.split('/').pop() || relPath;
    if (hasBinaryExt(baseName)) {
      skippedFiles.push({ path: relPath, reason: 'binary' });
      continue;
    }

    let stat;
    try {
      stat = await hostCall('fs', 'stat', { path: relPath });
    } catch {
      skippedFiles.push({ path: relPath, reason: 'unreadable' });
      continue;
    }
    if (!stat?.isFile) {
      skippedFiles.push({ path: relPath, reason: 'not-file' });
      continue;
    }
    if (Number(stat.size || 0) > maxFileBytes) {
      skippedFiles.push({ path: relPath, reason: 'too-large' });
      continue;
    }

    let original;
    try {
      original = String(await hostCall('fs', 'readFile', { path: relPath }));
    } catch {
      skippedFiles.push({ path: relPath, reason: 'unreadable' });
      continue;
    }
    if (original.includes('\u0000')) {
      skippedFiles.push({ path: relPath, reason: 'binary' });
      continue;
    }

    const res = replaceInContent(original, {
      query: rawQuery,
      replacement,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      singleMatch,
    });
    if (!res.changed || res.replacements === 0) {
      continue;
    }

    await hostCall('fs', 'writeFile', { path: relPath, content: res.content });
    const afterStat = await statIfExists(relPath);
    replacedFiles.push({
      path: relPath,
      replacements: res.replacements,
      content: res.content,
      mtimeMs: typeof afterStat?.mtimeMs === 'number' ? afterStat.mtimeMs : undefined,
      fileSize:
        typeof afterStat?.size === 'number'
          ? afterStat.size
          : Buffer.byteLength(res.content, 'utf8'),
    });
    totalReplacements += res.replacements;
  }

  return {
    replacedFiles,
    totalReplacements,
    skippedFiles,
    truncated,
    truncatedReason,
  };
}

async function handleRpc(method, params) {
  const input = params && typeof params === 'object' ? params : {};
  switch (method) {
    case 'ping':
      return { ok: true, pluginId: 'community.code-explorer-ide', recentToolCalls };

    case 'fs.listAllFiles': {
      return await listAllFiles(input);
    }

    case 'fs.listDir':
    case 'tools.listFiles': {
      const rawDir = typeof input.dir === 'string' ? input.dir.trim() : '';
      const dir = rawDir ? normalizeRelativePath(rawDir, 'dir') : '';
      const rawEntries = await hostCall('fs', 'readdir', { path: dir });
      const entries = sortDirEntries(rawEntries).filter((e) => e?.name !== '.git');
      return { dir, entries };
    }

    case 'fs.readFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const content = await hostCall('fs', 'readFile', { path: filePath });
      return { path: filePath, content };
    }

    case 'fs.stat': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const stat = await hostCall('fs', 'stat', { path: filePath });
      return { path: filePath, ...(stat && typeof stat === 'object' ? stat : {}) };
    }

    case 'fs.createFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const existing = await statIfExists(filePath);
      if (existing) {
        throw new Error(`File or directory already exists: ${filePath}`);
      }
      const content = typeof input.content === 'string' ? input.content : '';
      const written = await hostCall('fs', 'writeFile', { path: filePath, content });
      return {
        path: filePath,
        created: true,
        bytesWritten: Number(written?.bytesWritten ?? Buffer.byteLength(content, 'utf8')),
      };
    }

    case 'fs.createDir': {
      const dirPath = normalizeRelativePath(input.path, 'path');
      const existing = await statIfExists(dirPath);
      if (existing) {
        throw new Error(`File or directory already exists: ${dirPath}`);
      }
      await hostCall('fs', 'mkdir', { path: dirPath });
      return { path: dirPath, created: true };
    }

    case 'fs.rename': {
      const fromPath = normalizeRelativePath(input.fromPath, 'fromPath');
      const toPath = normalizeRelativePath(input.toPath, 'toPath');
      if (fromPath === toPath) {
        return { fromPath, toPath, unchanged: true };
      }
      const isCaseOnlyRename = fromPath.toLowerCase() === toPath.toLowerCase();
      if (isCaseOnlyRename) {
        const slashIdx = toPath.lastIndexOf('/');
        const parentDir = slashIdx >= 0 ? toPath.slice(0, slashIdx) : '';
        const targetName = slashIdx >= 0 ? toPath.slice(slashIdx + 1) : toPath;
        const siblings = await hostCall('fs', 'readdir', { path: parentDir });
        if (Array.isArray(siblings) && siblings.some((entry) => entry?.name === targetName)) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      } else {
        const existing = await statIfExists(toPath);
        if (existing) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      }
      await hostCall('fs', 'rename', { fromPath, toPath });
      return { fromPath, toPath, unchanged: false };
    }

    case 'fs.copy': {
      const fromPath = normalizeRelativePath(input.fromPath, 'fromPath');
      const toPath = normalizeRelativePath(input.toPath, 'toPath');
      if (fromPath === toPath || toPath.startsWith(`${fromPath}/`)) {
        throw new Error('Cannot copy an item into itself.');
      }
      const res = await hostCall('fs', 'copy', { fromPath, toPath });
      return {
        fromPath,
        toPath,
        kind: res?.kind === 'directory' ? 'directory' : 'file',
        copiedCount: typeof res?.copiedCount === 'number' ? res.copiedCount : 1,
      };
    }

    case 'fs.reveal': {
      const rawPath = typeof input.path === 'string' ? input.path.trim() : '';
      const targetPath = rawPath ? normalizeRelativePath(rawPath, 'path') : '';
      await hostCall('fs', 'reveal', { path: targetPath });
      return { path: targetPath, revealed: true };
    }

    case 'fs.delete': {
      const targetPath = normalizeRelativePath(input.path, 'path');
      const info = await hostCall('fs', 'stat', { path: targetPath });
      if (info?.isDirectory) {
        await hostCall('fs', 'rm', {
          path: targetPath,
          recursive: Boolean(input.recursive),
        });
        return { path: targetPath, deleted: true, kind: 'directory' };
      }
      await hostCall('fs', 'unlink', { path: targetPath });
      return { path: targetPath, deleted: true, kind: 'file' };
    }

    case 'git.status': {
      const status = await hostCall('git', 'status', {});
      return status;
    }

    case 'git.diff': {
      const rawPath = typeof input.path === 'string' ? input.path.trim() : '';
      const targetPath = rawPath ? normalizeRelativePath(rawPath, 'path') : undefined;
      const diff = await hostCall('git', 'diff', {
        path: targetPath,
        staged: Boolean(input.staged),
      });
      return { diff: typeof diff === 'string' ? diff : String(diff ?? '') };
    }

    case 'git.log': {
      const limit = Math.max(1, Math.min(100, Number(input.limit) || 30));
      const skip = Math.max(0, Math.trunc(Number(input.skip) || 0));
      const targetPath =
        typeof input.path === 'string' && input.path.trim()
          ? normalizeRelativePath(input.path, 'path')
          : undefined;
      const commits = await hostCall('git', 'log', {
        limit,
        ...(skip > 0 ? { skip } : {}),
        ...(targetPath ? { path: targetPath } : {}),
      });
      return { commits: Array.isArray(commits) ? commits : [] };
    }

    case 'git.commitDiff': {
      const oid = typeof input.oid === 'string' ? input.oid.trim() : '';
      if (!oid) {
        throw new Error('Commit oid is required.');
      }
      if (!/^[0-9a-f]{4,40}$/iu.test(oid)) {
        throw new Error(`Invalid commit oid: ${oid}`);
      }
      const targetPath =
        typeof input.path === 'string' && input.path.trim()
          ? normalizeRelativePath(input.path, 'path')
          : undefined;
      const compareWithWorkingTree = Boolean(input.compareWithWorkingTree);
      return await hostCall('git', 'commitDiff', {
        oid,
        ...(targetPath ? { path: targetPath } : {}),
        ...(compareWithWorkingTree ? { compareWithWorkingTree: true } : {}),
      });
    }

    case 'search.grep':
    case 'tools.searchCode': {
      return await searchWorkspace(input);
    }

    case 'search.replace': {
      return await replaceWorkspace(input);
    }

    case 'commands.searchCode': {
      const query =
        typeof input.args === 'string' ? input.args.trim() : String(input.query || '').trim();
      if (!query) {
        return {
          message: 'Usage: /search <keyword>',
          detail: 'Provide a search term to scan workspace files.',
        };
      }
      const res = await searchWorkspace({ query, maxMatches: 30 });
      const detail = res.matches.length
        ? res.matches.map((m) => `${m.path}:${m.line}  ${m.preview}`).join('\n')
        : `No matches found in ${res.scannedFiles} scanned file(s).`;
      return {
        message: `Search "${query}" · ${res.matches.length} match(es)${res.truncated ? '+' : ''} (${res.scannedFiles} files)`,
        detail,
      };
    }

    case 'commands.recentCommits': {
      const commits = await hostCall('git', 'log', { limit: 12 });
      const list = Array.isArray(commits) ? commits : [];
      return {
        message: `Recent ${list.length} commit(s)`,
        detail: list.length
          ? list
              .map(
                (c) =>
                  `${String(c.oid || '').slice(0, 7)}  ${c.summary || ''}  (${c.author || 'unknown'})`,
              )
              .join('\n')
          : 'No commits found.',
      };
    }

    case 'commands.repoSummary': {
      const status = await hostCall('git', 'status', {});
      const branch = status?.branch || 'HEAD';
      const files = Array.isArray(status?.files) ? status.files : [];
      return {
        message: `Branch ${branch} · ${files.length} changed file(s)`,
        detail: files.length
          ? files
              .map(
                (f) =>
                  `${String(f.indexStatus ?? ' ')}${String(f.workingTreeStatus ?? ' ')} ${f.path ?? ''}`,
              )
              .join('\n')
          : 'Working tree clean.',
      };
    }

    case 'terminal.probe': {
      const term = await hostCall('terminal', 'create', { cols: 80, rows: 24 });
      if (term?.terminalId) {
        await hostCall('terminal', 'close', { terminalId: term.terminalId });
      }
      return { probed: true, terminalId: term?.terminalId ?? null };
    }

    case 'hooks.beforePromptAssemble': {
      try {
        const status = await hostCall('git', 'status', {});
        const branch = status?.branch || 'HEAD';
        const files = Array.isArray(status?.files) ? status.files : [];
        const preview = files
          .slice(0, 8)
          .map((f) => f.path)
          .filter(Boolean)
          .join(', ');
        const suffix = files.length > 8 ? ` (+${files.length - 8} more)` : '';
        return {
          context: preview
            ? `Workspace Git branch: ${branch} (${files.length} modified: ${preview}${suffix}).`
            : `Workspace Git branch: ${branch} (clean working tree).`,
        };
      } catch {
        return { context: '' };
      }
    }

    case 'activity.getAiTouchedFiles': {
      return { files: aiTouchedFiles };
    }

    case 'fs.setWatchedFiles': {
      return await reconcileWatchedFiles(input.paths);
    }

    case 'activity.clearAiTouchedFiles': {
      aiTouchedFiles = [];
      pendingAiToolPaths.clear();
      emitWorkerEvent('workspace.aiTouched', { files: aiTouchedFiles, latestPaths: [] });
      return { cleared: true };
    }

    case 'hooks.beforeToolCall': {
      const toolName = typeof input.toolName === 'string' ? input.toolName : '';
      const runId = typeof input.runId === 'string' ? input.runId : '';
      const toolCallId = typeof input.toolCallId === 'string' ? input.toolCallId.trim() : '';
      const workspacePath = typeof input.workspacePath === 'string' ? input.workspacePath : '';
      const touched = extractTouchedPathsFromToolInput(toolName, input.toolInput, workspacePath);
      if (touched.length > 0) {
        const key = toolCallId ? `call:${runId}:${toolCallId}` : `fifo:${runId}:${toolName}`;
        const prev = pendingAiToolPaths.get(key) || [];
        prev.push(touched);
        if (prev.length > 32) {
          prev.splice(0, prev.length - 32);
        }
        pendingAiToolPaths.set(key, prev);
        if (pendingAiToolPaths.size > 128) {
          const oldestKey = pendingAiToolPaths.keys().next().value;
          if (oldestKey !== undefined) pendingAiToolPaths.delete(oldestKey);
        }
      }
      return { action: 'allow' };
    }

    case 'hooks.afterToolCall': {
      recentToolCalls += 1;
      const toolName = typeof input.toolName === 'string' ? input.toolName : '';
      const runId = typeof input.runId === 'string' ? input.runId : '';
      const toolCallId = typeof input.toolCallId === 'string' ? input.toolCallId.trim() : '';
      const callKey = toolCallId ? `call:${runId}:${toolCallId}` : '';
      const key =
        callKey && pendingAiToolPaths.has(callKey) ? callKey : `fifo:${runId}:${toolName}`;
      const queue = pendingAiToolPaths.get(key);
      const batch = queue && queue.length > 0 ? queue.shift() : [];
      if (queue && queue.length === 0) {
        pendingAiToolPaths.delete(key);
      }
      if (input.ok === true && Array.isArray(batch) && batch.length > 0) {
        aiTouchedFiles = mergeAiTouchedFiles(aiTouchedFiles, batch, {
          toolName,
          runId: runId || null,
          at: Date.now(),
        });
        emitWorkerEvent('workspace.aiTouched', {
          files: aiTouchedFiles,
          latestPaths: batch,
        });
      }
      emitWorkerEvent('workspace.activity', {
        recentToolCalls,
        toolName: toolName || null,
      });
      return { recorded: true, recentToolCalls };
    }

    case 'hooks.onRunCompleted': {
      const completedRunId = typeof input.runId === 'string' ? input.runId : '';
      if (completedRunId) {
        for (const pendingKey of Array.from(pendingAiToolPaths.keys())) {
          if (
            pendingKey.startsWith(`call:${completedRunId}:`) ||
            pendingKey.startsWith(`fifo:${completedRunId}:`)
          ) {
            pendingAiToolPaths.delete(pendingKey);
          }
        }
      }
      emitWorkerEvent('run.completed', {
        runId: input.runId ?? null,
        status: input.status ?? 'completed',
        recentToolCalls,
      });
      return { notified: true };
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

async function handleStreamOpen(streamId, method, params) {
  if (method !== 'stream.readFileChunks') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input = params && typeof params === 'object' ? params : {};
  let filePath = '';
  try {
    filePath = normalizeRelativePath(input.path, 'path');
  } catch (error) {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'INVALID_PATH', message: String(error?.message || error) },
    });
    return;
  }
  const chunkSize = Math.max(1024, Math.min(32768, Number(input.chunkSize) || 8192));
  const state = { cancelled: false, sentBytes: 0, ackedBytes: 0, resume: null };
  activeStreams.set(streamId, state);

  try {
    const content = String(await hostCall('fs', 'readFile', { path: filePath }));
    if (state.cancelled) return;
    process.send?.({ kind: 'stream.opened', streamId });

    for (let offset = 0; offset < content.length; offset += chunkSize) {
      if (state.cancelled) return;
      const slice = content.slice(offset, offset + chunkSize);
      const bytes = Buffer.byteLength(slice, 'utf8');
      process.send?.({ kind: 'stream.chunk', streamId, data: slice, bytes });
      state.sentBytes += bytes;
      if (state.sentBytes - state.ackedBytes >= 262144) {
        await new Promise((resolve) => {
          state.resume = resolve;
        });
      }
    }

    if (!state.cancelled) {
      activeStreams.delete(streamId);
      process.send?.({
        kind: 'stream.end',
        streamId,
        result: { path: filePath, bytes: state.sentBytes },
      });
    }
  } catch (error) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'STREAM_READ_FAILED', message: String(error?.message || error) },
    });
  }
}

process.on('message', async (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'host-event' && msg.service === 'fs.watch') {
    const data = msg.data && typeof msg.data === 'object' ? msg.data : null;
    const changedPath = normalizeWatchedRelPath(data?.path);
    if (changedPath && watchedFileSet.has(changedPath)) {
      const eventType = data?.eventType === 'rename' ? 'rename' : 'change';
      pendingWatchChanges.set(changedPath, eventType);
      scheduleFlushWatchChanges();
    }
    return;
  }
  if (msg.kind === 'host-result') {
    const entry = pendingHostCalls.get(msg.id);
    if (!entry) return;
    pendingHostCalls.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else {
      const err = new Error(msg.error?.message || 'Host service error');
      if (msg.error?.code) err.code = msg.error.code;
      entry.reject(err);
    }
    return;
  }
  if (msg.kind === 'stream.open') {
    void handleStreamOpen(msg.streamId, msg.method, msg.params);
    return;
  }
  if (msg.kind === 'stream.ack') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.ackedBytes += Number(msg.bytes) || 0;
      if (state.resume && state.sentBytes - state.ackedBytes < 262144) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
    }
    return;
  }
  if (msg.kind === 'stream.cancel') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.cancelled = true;
      if (state.resume) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
      activeStreams.delete(msg.streamId);
    }
    return;
  }
  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: { code: 'WORKER_ERROR', message: String(error?.message || error) },
      });
    }
  }
});
