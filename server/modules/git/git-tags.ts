/**
 * @file 提供 Git 标签增删查与扩展提交图历史（--first-parent、-S pickaxe、%P parents、%D refs）读取。
 * @implementation 复用 LocalGit 受限执行环境与共享 Zod 契约；附注标签消息经 stdin (-F -) 并启用 userCommitConfig 传入以规避前导 `-` 参数歧义与身份缺失。
 * @updated 2026-12-29T21:40:00-06:00
 */
import { z } from 'zod';
import {
  gitHistorySchema,
  gitOid,
  gitPath,
  gitSafeRef,
  gitTagSchema,
  type GitCommit,
  type GitCommitRef,
  type GitHistory,
  type GitTag,
} from '#shared/git/git-workbench.js';
import { gitError, type LocalGit } from './git-cli.js';
import { resolveSinceArgument } from './git-reader.js';

const GRAPH_HISTORY_FORMAT = '--format=%H%x1f%an%x1f%aI%x1f%s%x1f%P%x1f%D';

const gitPickaxeQuery = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => !value.includes('\0'), 'Pickaxe search must not contain NUL bytes');

function assertSafeTagName(name: string): string {
  const parsed = gitSafeRef.safeParse(name);
  if (
    !parsed.success ||
    gitOid.safeParse(name).success ||
    name.startsWith('refs/') ||
    /\s/u.test(name)
  ) {
    throw gitError('INVALID_TAG', '请输入有效的 Git 标签名。', 400);
  }
  return parsed.data;
}

export function parseCommitDecorations(raw: string): GitCommitRef[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const refs: GitCommitRef[] = [];
  for (const part of trimmed.split(',')) {
    const entry = part.trim();
    if (!entry) continue;
    if (entry === 'HEAD') {
      refs.push({ kind: 'head', name: 'HEAD' });
    } else if (entry.startsWith('HEAD -> refs/heads/')) {
      refs.push({ kind: 'head', name: entry.slice('HEAD -> refs/heads/'.length) });
    } else if (entry.startsWith('HEAD -> ')) {
      refs.push({ kind: 'head', name: entry.slice('HEAD -> '.length) });
    } else if (entry.startsWith('tag: refs/tags/')) {
      refs.push({ kind: 'tag', name: entry.slice('tag: refs/tags/'.length) });
    } else if (entry.startsWith('tag: ')) {
      refs.push({ kind: 'tag', name: entry.slice('tag: '.length) });
    } else if (entry.startsWith('refs/remotes/')) {
      refs.push({ kind: 'remote', name: entry.slice('refs/remotes/'.length) });
    } else if (entry.startsWith('refs/heads/')) {
      refs.push({ kind: 'local', name: entry.slice('refs/heads/'.length) });
    } else if (entry.startsWith('refs/tags/')) {
      refs.push({ kind: 'tag', name: entry.slice('refs/tags/'.length) });
    }
  }
  return refs;
}

export async function listGitTags(git: LocalGit, signal?: AbortSignal): Promise<GitTag[]> {
  const raw = await git.text(
    [
      'for-each-ref',
      '--sort=-creatordate',
      '--format=%(refname:short)%00%(objectname)%00%(*objectname)%00%(objecttype)%00%(subject)%00%(creatordate:iso-strict)%00',
      'refs/tags',
    ],
    { signal },
  );
  const tags: GitTag[] = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    const [name, oid, targetOid, objectType, subject, createdAt] = line.split('\0');
    if (!name || !oid) continue;
    tags.push(
      gitTagSchema.parse({
        name,
        oid,
        ...(targetOid ? { targetOid } : {}),
        annotated: objectType === 'tag',
        ...(subject ? { message: subject } : {}),
        ...(createdAt ? { createdAt } : {}),
      }),
    );
  }
  return tags;
}

export async function createGitTag(
  git: LocalGit,
  params: { name: string; target?: string; message?: string },
): Promise<{ created: true; name: string }> {
  const name = assertSafeTagName(params.name);
  const target = params.target ? gitSafeRef.parse(params.target) : undefined;
  const message = params.message ?? '';

  if (message.trim().length > 0) {
    await git.run(['tag', '-a', '-F', '-', name, ...(target ? [target] : [])], {
      input: Buffer.from(message, 'utf8'),
      userCommitConfig: true,
    });
  } else {
    await git.run(['tag', name, ...(target ? [target] : [])]);
  }
  return { created: true, name };
}

export async function deleteGitTag(
  git: LocalGit,
  name: string,
): Promise<{ deleted: true; name: string }> {
  const safeName = assertSafeTagName(name);
  await git.run(['tag', '-d', safeName]);
  return { deleted: true, name: safeName };
}

export async function readGitGraphHistory(
  git: LocalGit,
  params: {
    oid: string;
    offset?: number;
    limit?: number;
    firstParent?: boolean;
    pickaxe?: string;
    path?: string;
    query?: string;
    author?: string;
    since?: string;
  },
  signal?: AbortSignal,
): Promise<GitHistory> {
  const ref = gitSafeRef.parse(params.oid);
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));
  const limit = Math.min(200, Math.max(1, Math.trunc(params.limit ?? 50)));
  const path = params.path ? gitPath.parse(params.path) : undefined;
  const pickaxe =
    params.pickaxe !== undefined && params.pickaxe.length > 0
      ? gitPickaxeQuery.parse(params.pickaxe)
      : undefined;
  const query = params.query?.trim() || undefined;
  const author = params.author?.trim() || undefined;
  const since = params.since?.trim() ? resolveSinceArgument(params.since.trim()) : undefined;

  const args = [
    'log',
    '--decorate=full',
    GRAPH_HISTORY_FORMAT,
    '-z',
    `--skip=${offset}`,
    '-n',
    String(limit + 1),
    ...(params.firstParent ? ['--first-parent'] : []),
    ...(pickaxe ? [`-S${pickaxe}`] : []),
    ...(query ? ['--regexp-ignore-case', `--grep=${query}`] : []),
    ...(author ? [`--author=${author}`] : []),
    ...(since ? [`--since=${since}`] : []),
    ref,
    ...(path ? ['--', path] : []),
  ];

  const raw = await git.text(args, { signal });
  const records = raw.split('\0').filter((record) => record.length > 0);
  const slice = records.slice(0, limit);
  const items: GitCommit[] = slice.map((record) => {
    const [oid, author, date, subject, parentsRaw, decorationsRaw] = record.split('\x1f');
    if (!oid || author === undefined || date === undefined || subject === undefined) {
      throw gitError('OUTPUT_INVALID', '无法解析 Git 提交图历史记录。');
    }
    const parents = parentsRaw?.trim() ? parentsRaw.trim().split(/\s+/u) : [];
    const refs = parseCommitDecorations(decorationsRaw ?? '');
    return { oid, author, date, subject, parents, refs };
  });

  return gitHistorySchema.parse({
    items,
    nextOffset: records.length > limit ? offset + limit : null,
  });
}
