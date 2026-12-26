/**
 * @file 宿主插件 Git 能力适配器（PluginHostGitPort）。
 * @implementation 复用 #server/modules/git/index.js 提供的 LocalGit、readGitStatus、readableDiff 与 DevelopmentWorktrees.writeCheckout 写租约，安全暴露状态、差异、提交历史、提交差异以及暂存/提交能力。
 * @updated 2026-12-26T07:25:00-06:00
 */
import { relative } from 'node:path';
import { AppError } from '#shared/errors.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import {
  assertNonRootPath,
  resolveProjectRoot,
  type PluginHostGitPort,
  type PluginHostProjectLookup,
} from '#server/modules/plugins/index.js';
import type { DevelopmentWorktrees } from '../development-worktrees.js';
import { LocalGit } from '../git-cli.js';
import {
  gitDiffDisplayOptions,
  gitLogRecordFormat,
  parseGitLogRecords,
  readableDiff,
  readGitStatus,
} from '../git-reader.js';

function parseNameStatusZ(raw: string): { status: string; path: string }[] {
  const tokens = raw.split('\0');
  const out: { status: string; path: string }[] = [];
  const seen = new Set<string>();
  let i = 0;
  while (i < tokens.length) {
    const statusToken = (tokens[i++] ?? '').trim();
    if (!statusToken) continue;
    const statusCode = statusToken.slice(0, 1) || 'M';
    if (statusCode === 'R' || statusCode === 'C') {
      i += 1; // skip oldPath
      const newPath = (tokens[i++] ?? '').replace(/\\/gu, '/');
      if (newPath && !seen.has(newPath)) {
        seen.add(newPath);
        out.push({ status: statusCode, path: newPath });
      }
    } else {
      const filePath = (tokens[i++] ?? '').replace(/\\/gu, '/');
      if (filePath && !seen.has(filePath)) {
        seen.add(filePath);
        out.push({ status: statusCode, path: filePath });
      }
    }
  }
  return out;
}

export function createPluginHostGitAdapter(options: {
  projects: PluginHostProjectLookup;
  worktrees: Pick<DevelopmentWorktrees, 'activeWriteSummary' | 'writeCheckout'>;
}): PluginHostGitPort {
  const { projects, worktrees } = options;

  return {
    async status(projectId: string) {
      const { root } = await resolveProjectRoot(projects, projectId);
      let git: LocalGit;
      try {
        git = await LocalGit.open(root);
      } catch (error) {
        if (error instanceof AppError && error.code === 'GIT_NOT_REPOSITORY') {
          return { isRepository: false, branch: '', files: [] };
        }
        throw error;
      }
      const [status, branch] = await Promise.all([
        readGitStatus(git),
        git.text(['branch', '--show-current'], { allowExit: [1] }).then((v) => v.trim()),
      ]);
      return {
        isRepository: true,
        branch,
        files: status.files.map((file) => ({
          path: file.path,
          indexStatus: file.index,
          workingTreeStatus: file.worktree,
        })),
      };
    },

    async diff(projectId: string, relativePath?: string) {
      const { root } = await resolveProjectRoot(projects, projectId);
      const git = await LocalGit.open(root);
      if (relativePath) {
        const target = await resolveProjectPath(root, relativePath, { anyType: true });
        const rel = relative(root, target);
        return git.text(['diff', '--', rel]);
      }
      return git.text(['diff']);
    },

    async log(
      projectId: string,
      limit = 20,
      logOptions?: { readonly path?: string; readonly skip?: number },
    ) {
      const { root } = await resolveProjectRoot(projects, projectId);
      let git: LocalGit;
      try {
        git = await LocalGit.open(root);
      } catch (error) {
        if (error instanceof AppError && error.code === 'GIT_NOT_REPOSITORY') {
          return [];
        }
        throw error;
      }
      const head = await git.oid('HEAD');
      if (!head) return [];
      const bounded = Math.min(Math.max(Math.trunc(limit), 1), 100);
      const skip = Math.max(0, Math.trunc(logOptions?.skip ?? 0));
      const logArgs = [
        'log',
        gitLogRecordFormat,
        '-z',
        `--max-count=${bounded}`,
        ...(skip > 0 ? [`--skip=${skip}`] : []),
      ];
      if (logOptions?.path && logOptions.path.trim()) {
        const target = await resolveProjectPath(root, logOptions.path.trim(), { anyType: true });
        const rel = relative(root, target);
        logArgs.push('--follow', head, '--', rel);
      } else {
        logArgs.push(head, '--');
      }
      const raw = await git.text(logArgs, { allowExit: [1] });
      if (!raw) return [];
      return parseGitLogRecords(raw).map((commit) => ({
        oid: commit.oid,
        summary: commit.subject,
        author: commit.author,
        authoredAt: commit.date,
      }));
    },

    async commitDiff(
      projectId: string,
      oid: string,
      diffOptions?: { readonly path?: string; readonly compareWithWorkingTree?: boolean },
    ) {
      const trimmedOid = typeof oid === 'string' ? oid.trim() : '';
      if (!/^[0-9a-f]{4,40}$/iu.test(trimmedOid)) {
        throw new AppError('INVALID_INPUT', '无效的提交 OID。', 400);
      }
      const { root } = await resolveProjectRoot(projects, projectId);
      const git = await LocalGit.open(root);
      const resolvedOid = await git.oid(trimmedOid);
      if (!resolvedOid) {
        throw new AppError('NOT_FOUND', '未找到对应的 Git 提交。', 404);
      }

      if (diffOptions?.path && diffOptions.path.trim()) {
        const target = await resolveProjectPath(root, diffOptions.path.trim(), { anyType: true });
        const rel = relative(root, target).replace(/\\/gu, '/');
        let historicalPath = rel;
        let fileStatus = 'M';

        const directStatusRaw = await git.text(
          [
            'show',
            '--format=',
            '--name-status',
            '-z',
            '--diff-merges=first-parent',
            '-M',
            resolvedOid,
            '--',
            rel,
          ],
          { allowExit: [1] },
        );
        const directEntries = parseNameStatusZ(directStatusRaw);
        if (directEntries.length > 0 && directEntries[0]) {
          fileStatus = directEntries[0].status;
          historicalPath = directEntries[0].path;
        } else {
          // Resolve pre-rename historical path via --follow when viewing an older commit of a renamed file.
          const head = await git.oid('HEAD');
          if (head) {
            const followRaw = await git.text(
              [
                'log',
                '--follow',
                '--format=%H',
                '--name-status',
                '-z',
                '--max-count=500',
                head,
                '--',
                rel,
              ],
              { allowExit: [1] },
            );
            const tokens = followRaw.split('\0');
            for (let idx = 0; idx < tokens.length; idx += 1) {
              const token = (tokens[idx] ?? '').trim();
              if (token === resolvedOid) {
                const statusToken = (tokens[idx + 1] ?? '').trim();
                const code = statusToken.slice(0, 1) || 'M';
                if (code === 'R' || code === 'C') {
                  const newPath = (tokens[idx + 3] ?? '').replace(/\\/gu, '/');
                  if (newPath) historicalPath = newPath;
                } else {
                  const pth = (tokens[idx + 2] ?? '').replace(/\\/gu, '/');
                  if (pth) historicalPath = pth;
                }
                fileStatus = code;
                break;
              }
            }
          }
        }

        const rawDiff = diffOptions.compareWithWorkingTree
          ? await git.text(
              [
                'diff',
                ...gitDiffDisplayOptions,
                '-M',
                resolvedOid,
                '--',
                ...(historicalPath !== rel ? [historicalPath, rel] : [rel]),
              ],
              { allowExit: [1] },
            )
          : await git.text(
              [
                'show',
                '--format=',
                '--diff-merges=first-parent',
                ...gitDiffDisplayOptions,
                '-M',
                resolvedOid,
                '--',
                historicalPath,
              ],
              { allowExit: [1] },
            );
        const parsed = readableDiff(rawDiff);
        return {
          oid: resolvedOid,
          diff: parsed.text,
          binary: parsed.binary,
          files: [{ status: fileStatus, path: historicalPath }],
        };
      }

      const [rawDiff, nameStatusRaw] = await Promise.all([
        git.text(
          [
            'show',
            '--format=',
            '--diff-merges=first-parent',
            ...gitDiffDisplayOptions,
            '-M',
            resolvedOid,
            '--',
          ],
          { allowExit: [1] },
        ),
        git.text(
          [
            'show',
            '--format=',
            '--name-status',
            '-z',
            '--diff-merges=first-parent',
            '-M',
            resolvedOid,
            '--',
          ],
          { allowExit: [1] },
        ),
      ]);
      const parsed = readableDiff(rawDiff);
      return {
        oid: resolvedOid,
        diff: parsed.text,
        binary: parsed.binary,
        files: parseNameStatusZ(nameStatusRaw),
      };
    },

    async stage(pluginId: string, projectId: string, paths: readonly string[]) {
      if (paths.length === 0) {
        throw new AppError('INVALID_INPUT', '请至少提供一个要暂存的文件路径。', 400);
      }
      const { project, root } = await resolveProjectRoot(projects, projectId);
      const safeRelPaths: string[] = [];
      for (const path of paths) {
        const target = await resolveProjectPath(root, path, { anyType: true, create: true });
        safeRelPaths.push(assertNonRootPath(root, target));
      }
      await worktrees.writeCheckout(
        project,
        project.id,
        async (git) => {
          await git.run(['add', '--', ...safeRelPaths]);
        },
        pluginId,
      );
    },

    async commit(pluginId: string, projectId: string, message: string) {
      const trimmed = message.trim();
      if (!trimmed) {
        throw new AppError('INVALID_INPUT', '提交说明不能为空。', 400);
      }
      const { project } = await resolveProjectRoot(projects, projectId);
      return worktrees.writeCheckout(
        project,
        project.id,
        async (git) => {
          await git.run(['commit', '-m', trimmed]);
          const oid = (await git.text(['rev-parse', 'HEAD'])).trim();
          return { oid };
        },
        pluginId,
      );
    },

    activeWriteCount(pluginId, scope) {
      return worktrees.activeWriteSummary({
        ...scope,
        ownerPluginId: pluginId,
      }).activeCount;
    },
  };
}
