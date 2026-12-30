/**
 * @file examples/plugins/code-explorer-ide/src/worker/rpc-handlers.ts
 * @implementation Code Explorer IDE Worker RPC 请求处理（文件系统、搜索替换、Git 与 AI 钩子）。
 * @updated 2026-12-27T10:40:00-06:00
 */

import { extractTouchedPathsFromToolInput, mergeAiTouchedFiles } from './ai-activity-utils.js';
import { listDirTree } from './dir-tree.js';
import { reconcileWatchedFiles } from './file-watcher.js';
import {
  bridge,
  getAiTouchedFiles,
  getRecentToolCalls,
  incrementRecentToolCalls,
  pendingAiToolPaths,
  setAiTouchedFiles,
  type GitCommitPayload,
  type GitStatusPayload,
} from './state.js';
import {
  listAllFiles,
  normalizeRelativePath,
  replaceWorkspace,
  searchWorkspace,
  sortDirEntries,
  statIfExists,
  type HostDirEntry,
  type HostStatResult,
} from './workspace-ops.js';

export async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input: Record<string, unknown> =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};
  switch (method) {
    case 'ping':
      return {
        ok: true,
        pluginId: 'community.code-explorer-ide',
        recentToolCalls: getRecentToolCalls(),
      };

    case 'fs.listAllFiles':
      return await listAllFiles(bridge, input);

    case 'fs.listDirTree':
      return await listDirTree(bridge, input);

    case 'fs.listDir':
    case 'tools.listFiles': {
      const rawDir = typeof input.dir === 'string' ? input.dir.trim() : '';
      const dir = rawDir ? normalizeRelativePath(rawDir, 'dir') : '';
      const rawEntries = await bridge.hostCall<HostDirEntry[]>('fs', 'readdir', { path: dir });
      const entries = sortDirEntries(rawEntries).filter((e) => e?.name !== '.git');
      return { dir, entries };
    }

    case 'fs.readFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const content = await bridge.hostCall<string>('fs', 'readFile', { path: filePath });
      return { path: filePath, content };
    }

    case 'fs.stat': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const stat = await bridge.hostCall<HostStatResult>('fs', 'stat', { path: filePath });
      return { path: filePath, ...(stat && typeof stat === 'object' ? stat : {}) };
    }

    case 'fs.writeFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      if (typeof input.content !== 'string') {
        throw new Error('content must be a string');
      }
      if (typeof input.expectedMtimeMs === 'number' && Number.isFinite(input.expectedMtimeMs)) {
        const currentStat = await statIfExists(bridge, filePath);
        if (
          currentStat &&
          typeof currentStat.mtimeMs === 'number' &&
          Math.abs(currentStat.mtimeMs - input.expectedMtimeMs) > 1
        ) {
          throw new Error(`File modified on disk since last read: ${filePath}`);
        }
      }
      const written = await bridge.hostCall<{ bytesWritten?: number }>('fs', 'writeFile', {
        path: filePath,
        content: input.content,
      });
      const updatedStat = await statIfExists(bridge, filePath);
      return {
        path: filePath,
        size: Number(
          updatedStat?.size ?? written?.bytesWritten ?? Buffer.byteLength(input.content, 'utf8'),
        ),
        ...(typeof updatedStat?.mtimeMs === 'number' ? { mtimeMs: updatedStat.mtimeMs } : {}),
      };
    }

    case 'fs.createFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const existing = await statIfExists(bridge, filePath);
      if (existing) {
        throw new Error(`File or directory already exists: ${filePath}`);
      }
      const content = typeof input.content === 'string' ? input.content : '';
      const written = await bridge.hostCall<{ bytesWritten?: number }>('fs', 'writeFile', {
        path: filePath,
        content,
      });
      return {
        path: filePath,
        created: true,
        bytesWritten: Number(written?.bytesWritten ?? Buffer.byteLength(content, 'utf8')),
      };
    }

    case 'fs.writeBinaryFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      if (typeof input.contentBase64 !== 'string' || input.contentBase64.length === 0) {
        throw new Error('contentBase64 must be a non-empty string');
      }
      const slashIdx = filePath.lastIndexOf('/');
      if (slashIdx > 0) {
        const parentDir = filePath.slice(0, slashIdx);
        const parentStat = await statIfExists(bridge, parentDir);
        if (!parentStat) {
          await bridge.hostCall('fs', 'mkdir', { path: parentDir });
        }
      }
      const written = await bridge.hostCall<{ bytesWritten?: number }>('fs', 'writeFile', {
        path: filePath,
        content: input.contentBase64,
        encoding: 'base64',
      });
      return {
        path: filePath,
        bytesWritten: Number(written?.bytesWritten ?? 0),
      };
    }

    case 'fs.createDir': {
      const dirPath = normalizeRelativePath(input.path, 'path');
      const existing = await statIfExists(bridge, dirPath);
      if (existing) {
        throw new Error(`File or directory already exists: ${dirPath}`);
      }
      await bridge.hostCall('fs', 'mkdir', { path: dirPath });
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
        const siblings = await bridge.hostCall<HostDirEntry[]>('fs', 'readdir', {
          path: parentDir,
        });
        if (Array.isArray(siblings) && siblings.some((entry) => entry?.name === targetName)) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      } else {
        const existing = await statIfExists(bridge, toPath);
        if (existing) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      }
      await bridge.hostCall('fs', 'rename', { fromPath, toPath });
      return { fromPath, toPath, unchanged: false };
    }

    case 'fs.copy': {
      const fromPath = normalizeRelativePath(input.fromPath, 'fromPath');
      const toPath = normalizeRelativePath(input.toPath, 'toPath');
      if (fromPath === toPath || toPath.startsWith(`${fromPath}/`)) {
        throw new Error('Cannot copy an item into itself.');
      }
      const res = await bridge.hostCall<{ kind?: string; copiedCount?: number }>('fs', 'copy', {
        fromPath,
        toPath,
      });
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
      await bridge.hostCall('fs', 'reveal', { path: targetPath });
      return { path: targetPath, revealed: true };
    }

    case 'fs.delete': {
      const targetPath = normalizeRelativePath(input.path, 'path');
      const info = await bridge.hostCall<HostStatResult>('fs', 'stat', { path: targetPath });
      if (info?.isDirectory) {
        await bridge.hostCall('fs', 'rm', {
          path: targetPath,
          recursive: Boolean(input.recursive),
        });
        return { path: targetPath, deleted: true, kind: 'directory' };
      }
      await bridge.hostCall('fs', 'unlink', { path: targetPath });
      return { path: targetPath, deleted: true, kind: 'file' };
    }

    case 'git.status':
      return await bridge.hostCall<GitStatusPayload>('git', 'status', {});

    case 'git.diff': {
      const rawPath = typeof input.path === 'string' ? input.path.trim() : '';
      const targetPath = rawPath ? normalizeRelativePath(rawPath, 'path') : undefined;
      const diff = await bridge.hostCall<unknown>('git', 'diff', {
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
      const commits = await bridge.hostCall<GitCommitPayload[]>('git', 'log', {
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
      return await bridge.hostCall('git', 'commitDiff', {
        oid,
        ...(targetPath ? { path: targetPath } : {}),
        ...(compareWithWorkingTree ? { compareWithWorkingTree: true } : {}),
      });
    }

    case 'search.grep':
    case 'tools.searchCode':
      return await searchWorkspace(bridge, input);

    case 'search.replace':
      return await replaceWorkspace(bridge, input);

    case 'commands.searchCode': {
      const query =
        typeof input.args === 'string' ? input.args.trim() : String(input.query || '').trim();
      if (!query) {
        return {
          message: 'Usage: /search <keyword>',
          detail: 'Provide a search term to scan workspace files.',
        };
      }
      const res = await searchWorkspace(bridge, { query, maxMatches: 30 });
      const detail = res.matches.length
        ? res.matches.map((m) => `${m.path}:${m.line}  ${m.preview}`).join('\n')
        : `No matches found in ${res.scannedFiles} scanned file(s).`;
      return {
        message: `Search "${query}" · ${res.matches.length} match(es)${res.truncated ? '+' : ''} (${res.scannedFiles} files)`,
        detail,
      };
    }

    case 'commands.recentCommits': {
      const commits = await bridge.hostCall<GitCommitPayload[]>('git', 'log', { limit: 12 });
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
      const status = await bridge.hostCall<GitStatusPayload>('git', 'status', {});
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
      const term = await bridge.hostCall<{ terminalId?: string }>('terminal', 'create', {
        cols: 80,
        rows: 24,
      });
      if (term?.terminalId) {
        await bridge.hostCall('terminal', 'close', { terminalId: term.terminalId });
      }
      return { probed: true, terminalId: term?.terminalId ?? null };
    }

    case 'hooks.beforePromptAssemble': {
      try {
        const status = await bridge.hostCall<GitStatusPayload>('git', 'status', {});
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

    case 'activity.getAiTouchedFiles':
      return { files: getAiTouchedFiles() };

    case 'fs.setWatchedFiles':
      return await reconcileWatchedFiles(input.paths);

    case 'activity.clearAiTouchedFiles': {
      setAiTouchedFiles([]);
      pendingAiToolPaths.clear();
      bridge.emitEvent('workspace.aiTouched', { files: getAiTouchedFiles(), latestPaths: [] });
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
      incrementRecentToolCalls();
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
        setAiTouchedFiles(
          mergeAiTouchedFiles(getAiTouchedFiles(), batch, {
            toolName,
            runId: runId || null,
            at: Date.now(),
          }),
        );
        bridge.emitEvent('workspace.aiTouched', {
          files: getAiTouchedFiles(),
          latestPaths: batch,
        });
      }
      bridge.emitEvent('workspace.activity', {
        recentToolCalls: getRecentToolCalls(),
        toolName: toolName || null,
      });
      return { recorded: true, recentToolCalls: getRecentToolCalls() };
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
      bridge.emitEvent('run.completed', {
        runId: input.runId ?? null,
        status: input.status ?? 'completed',
        recentToolCalls: getRecentToolCalls(),
      });
      return { notified: true };
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
