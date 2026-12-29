/**
 * @file 冻结 AI 多提交规划的 HEAD、索引、工作区及完整候选单元。
 * @implementation 只读 Git 和受保护的本机文件，内存计算索引树；双次采集拒绝竞态，并复用 schema 与单元构建子模块导出可校验契约。
 * @updated 2026-12-27T04:16:00-06:00
 */
import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';
import { z } from 'zod';
import { gitOid, gitPath } from '#shared/git/git-workbench.js';
import { AppError } from '#shared/errors.js';
import { fingerprint, MAX_TEXT, resolveProjectPath } from '#server/infra/attachments/files.js';
import { fileIdentity, gitError, gitText, type LocalGit } from '../git-cli.js';
import { readGitStatus } from '../git-reader.js';
import { OPEN_REGULAR_READ_FLAGS, readHeadTarget, readRegularFileSafely } from '../git-safe-io.js';
import {
  fileModeSchema,
  gitCommitPlanIndexEntrySchema,
  gitCommitPlanSnapshotSchema,
  gitCommitPlanStatusSchema,
  INDEX_INTENT_TO_ADD,
  INDEX_RELEVANT_FLAGS,
  MAX_SNAPSHOT_CANDIDATES,
  MAX_SNAPSHOT_CONTENT,
  MAX_SNAPSHOT_METADATA,
  type GitCommitPlanFile,
  type GitCommitPlanFileState,
  type GitCommitPlanIndexEntry,
  type GitCommitPlanReason,
  type GitCommitPlanSnapshot,
} from './snapshot-schema.js';
import {
  readBatchedBlobBytes,
  readBatchedBlobMetadata,
  readBatchedGitAttributes,
} from './snapshot-batch.js';
import { attachUnitDependencies, buildUnitsForFile } from './snapshot-units.js';

export {
  gitCommitPlanFileSchema,
  gitCommitPlanFileStateSchema,
  gitCommitPlanHunkSchema,
  gitCommitPlanIndexEntrySchema,
  gitCommitPlanReasonSchema,
  gitCommitPlanSnapshotSchema,
  gitCommitPlanUnitSchema,
  type GitCommitPlanFile,
  type GitCommitPlanFileState,
  type GitCommitPlanHunk,
  type GitCommitPlanIndexEntry,
  type GitCommitPlanReason,
  type GitCommitPlanSnapshot,
  type GitCommitPlanUnit,
} from './snapshot-schema.js';

const compare = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));
const changed = () => gitError('PLAN_STALE', '工作树在规划快照期间发生变化，请重新读取。');
const isMissing = (error: unknown) =>
  error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code));

function objectId(format: 'sha1' | 'sha256', type: 'tree' | 'blob', bytes: Buffer) {
  return createHash(format)
    .update(type + ' ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex');
}

// Hash the exact Git tree serialization; never write-tree, even against a copied index.
function indexTree(entries: GitCommitPlanIndexEntry[], format: 'sha1' | 'sha256') {
  if (entries.some((entry) => entry.stage !== 0))
    return { tree: null, treeUnavailableReason: 'conflict' as const };
  if (entries.some((entry) => !['100644', '100755', '120000', '160000'].includes(entry.mode)))
    return { tree: null, treeUnavailableReason: 'specialMode' as const };
  interface Tree {
    files: Map<string, GitCommitPlanIndexEntry>;
    directories: Map<string, Tree>;
  }
  const root: Tree = { files: new Map(), directories: new Map() };
  for (const entry of entries) {
    if (entry.flags & INDEX_INTENT_TO_ADD) continue; // Git excludes CE_INTENT_TO_ADD from write-tree.
    const parts = entry.path.split('/');
    const name = parts.pop();
    if (!name) throw gitError('OUTPUT_INVALID', '无法识别 Git 索引路径。');
    let node = root;
    for (const part of parts) {
      let next = node.directories.get(part);
      if (!next) {
        next = { files: new Map(), directories: new Map() };
        node.directories.set(part, next);
      }
      node = next;
    }
    node.files.set(name, entry);
  }
  const hash = (node: Tree): string => {
    const items = [
      ...[...node.files].map(([name, entry]) => ({
        name,
        mode: entry.mode.replace(/^0/u, ''),
        oid: entry.oid,
        sort: name,
      })),
      ...[...node.directories].map(([name, tree]) => ({
        name,
        mode: '40000',
        oid: hash(tree),
        sort: name + '/',
      })),
    ].sort((a, b) => compare(a.sort, b.sort));
    return objectId(
      format,
      'tree',
      Buffer.concat(
        items.map((item) =>
          Buffer.concat([
            Buffer.from(item.mode + ' ' + item.name + '\0'),
            Buffer.from(item.oid, 'hex'),
          ]),
        ),
      ),
    );
  };
  return { tree: hash(root), treeUnavailableReason: null };
}

function parseIndex(text: string): GitCommitPlanIndexEntry[] {
  const entries: GitCommitPlanIndexEntry[] = [];
  let offset = 0;
  while (offset < text.length) {
    const end = text.indexOf('\0', offset);
    const header = /^(\d{6}) ([a-f0-9]+) ([0-3])\t(.*)$/su.exec(text.slice(offset, end));
    const debug =
      /^  ctime: [^\n]*\n  mtime: [^\n]*\n  dev: [^\n]*\n  uid: [^\n]*\n  size: [^\n]*\tflags: ([a-f0-9]+)\n/u.exec(
        text.slice(end + 1),
      );
    if (end < 0 || !header || !debug)
      throw gitError('OUTPUT_INVALID', '无法完整识别 Git 索引及扩展标志。');
    entries.push(
      gitCommitPlanIndexEntrySchema.parse({
        mode: header[1],
        oid: header[2],
        stage: Number(header[3]),
        path: header[4],
        flags: parseInt(debug[1] ?? '', 16),
      }),
    );
    offset = end + 1 + debug[0].length;
  }
  return entries.sort((a, b) => compare(a.path, b.path) || a.stage - b.stage);
}

async function target(git: LocalGit, signal?: AbortSignal) {
  const { ref, head } = await readHeadTarget(git, signal);
  if ((!ref.startsWith('refs/heads/') && ref !== 'HEAD') || (ref === 'HEAD' && !head))
    throw gitError('WORKTREE_CHANGED', '无法确认当前 Git 提交目标。');
  const tree = head
    ? gitOid.parse((await git.text(['rev-parse', head + '^{tree}'], { signal })).trim())
    : null;
  return { ref, head, tree };
}

async function indexFingerprint(git: LocalGit) {
  const result = await readRegularFileSafely(join(git.admin, 'index'), {
    maxBytes: MAX_SNAPSHOT_METADATA,
    verifyPathInode: false,
  });
  if (result.status === 'missing') return null;
  if (result.status === 'unsafe') {
    if (result.reason === 'open' && !isMissing(result.cause)) throw result.cause;
    throw gitError('PLAN_INDEX_UNSUPPORTED', '当前 Git 索引无法安全读取。');
  }
  if (result.status === 'changed') throw changed();
  return fingerprint(result.bytes);
}

function unavailable(
  reason: GitCommitPlanReason,
  observed: unknown,
  fileMode: string | null = null,
  oid: string | null = null,
): GitCommitPlanFileState {
  return {
    kind: 'unavailable',
    reason,
    mode: fileMode,
    oid,
    fingerprint: fingerprint(JSON.stringify(observed)),
  };
}

function content(
  bytes: Buffer,
  fileMode: string,
  format: 'sha1' | 'sha256',
): GitCommitPlanFileState {
  let text: string | undefined;
  if (!bytes.includes(0)) {
    try {
      text = gitText(bytes);
    } catch {
      /* Exact bytes remain available as an atomic binary. */
    }
  }
  return {
    kind: 'file',
    mode: fileMode,
    oid: objectId(format, 'blob', bytes),
    digest: fingerprint(bytes),
    size: bytes.length,
    encoding: text === undefined ? 'base64' : 'utf8',
    content: text ?? bytes.toString('base64'),
  };
}

async function capture(git: LocalGit, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const beforeIndex = await indexFingerprint(git);
  const initialTarget = await target(git, signal);
  const [objectFormat, status, listing, treeListing, configuration, rootIdentity, adminIdentity] =
    await Promise.all([
      git
        .text(['rev-parse', '--show-object-format'], { signal })
        .then((value) => z.enum(['sha1', 'sha256']).parse(value.trim())),
      readGitStatus(git, signal),
      git.text(['ls-files', '--stage', '--debug', '-z'], {
        signal,
        maxBuffer: MAX_SNAPSHOT_METADATA,
      }),
      initialTarget.head
        ? git.text(['ls-tree', '-r', '-z', '--full-tree', initialTarget.head], {
            signal,
            maxBuffer: MAX_SNAPSHOT_METADATA,
          })
        : '',
      git.text(
        [
          'config',
          '--null',
          '--get-regexp',
          '^(core\.(autocrlf|eol|filemode|symlinks|ignorecase|precomposeunicode)|filter\.|extensions\.)',
        ],
        { signal, allowExit: [1], maxBuffer: MAX_SNAPSHOT_METADATA },
      ),
      fileIdentity(git.root),
      fileIdentity(git.admin),
    ]);
  const entries = parseIndex(listing);
  const conflicts = new Map<string, GitCommitPlanIndexEntry[]>();
  for (const entry of entries) {
    if (!entry.stage) continue;
    const stages = conflicts.get(entry.path) ?? [];
    stages.push(entry);
    conflicts.set(entry.path, stages);
  }
  const indexed = new Map(
    entries.filter((entry) => entry.stage === 0).map((entry) => [entry.path, entry]),
  );
  const heads = new Map<string, { mode: string; oid: string }>();
  for (const row of treeListing.split('\0').filter(Boolean)) {
    const match = /^(\d{6}) (?:blob|commit) ([a-f0-9]+)\t(.*)$/su.exec(row);
    if (!match) throw gitError('OUTPUT_INVALID', '无法识别 HEAD 文件树。');
    heads.set(gitPath.parse(match[3]), {
      mode: fileModeSchema.parse(match[1]),
      oid: gitOid.parse(match[2]),
    });
  }
  const candidates = new Map<string, z.infer<typeof gitCommitPlanStatusSchema>[]>();
  for (const record of status.files) {
    const path = gitPath.parse(record.path.replace(/\/$/u, ''));
    const rows = candidates.get(path) ?? [];
    rows.push(gitCommitPlanStatusSchema.parse(record));
    candidates.set(path, rows);
  }
  // These flags can conceal actual modifications from status. Keep them explicit and non-executable.
  for (const entry of entries) {
    if (entry.flags & INDEX_RELEVANT_FLAGS && !candidates.has(entry.path))
      candidates.set(entry.path, []);
  }
  if (candidates.size > MAX_SNAPSHOT_CANDIDATES)
    throw gitError('PLAN_LIMIT', '候选文件超过完整快照读取上限。', 413);
  const sortedCandidates = [...candidates].sort(([a], [b]) => compare(a, b));
  const preparedCandidates: {
    path: string;
    statuses: z.infer<typeof gitCommitPlanStatusSchema>[];
    previousPath: string | undefined;
    restricted: boolean;
    headEntry: { mode: string; oid: string } | undefined;
    indexEntry: GitCommitPlanIndexEntry | undefined;
  }[] = [];
  const unrestrictedPaths: string[] = [];
  const candidateBlobOids: string[] = [];

  for (const [path, statuses] of sortedCandidates) {
    signal?.throwIfAborted();
    const previousPath = statuses.find((row) => row.previousPath)?.previousPath;
    let restricted = false;
    for (const name of [path, ...(previousPath ? [previousPath] : [])]) {
      if (isAbsolute(name) || (sep === '\\' && name.includes('\\'))) {
        restricted = true;
        continue;
      }
      try {
        await resolveProjectPath(git.root, name, { create: true });
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        restricted = true;
      }
    }
    const headEntry = heads.get(previousPath ?? path);
    const rawIndexEntry = indexed.get(path);
    const indexEntry =
      rawIndexEntry?.flags && rawIndexEntry.flags & INDEX_INTENT_TO_ADD ? undefined : rawIndexEntry;
    if (!restricted) {
      unrestrictedPaths.push(path);
      if (headEntry && ['100644', '100755'].includes(headEntry.mode))
        candidateBlobOids.push(headEntry.oid);
      if (indexEntry && ['100644', '100755'].includes(indexEntry.mode))
        candidateBlobOids.push(indexEntry.oid);
    }
    preparedCandidates.push({
      path,
      statuses,
      previousPath,
      restricted,
      headEntry,
      indexEntry,
    });
  }

  const [batchedAttributes, blobMetadata] = await Promise.all([
    readBatchedGitAttributes(git, unrestrictedPaths, signal),
    readBatchedBlobMetadata(git, candidateBlobOids, signal),
  ]);

  // Bound cat-file --batch stdout by MAX_SNAPSHOT_CONTENT using the same traversal upper bound.
  let possibleBudget = MAX_SNAPSHOT_CONTENT;
  let totalFetchBytes = 0;
  const oidsToFetch: string[] = [];
  const expectedSizes = new Map<string, number>();
  for (const item of preparedCandidates) {
    if (item.restricted) continue;
    for (const entry of [item.headEntry, item.indexEntry]) {
      if (!entry || !['100644', '100755'].includes(entry.mode)) continue;
      const meta = blobMetadata.get(entry.oid);
      if (!meta || meta === 'missing' || meta.type !== 'blob') continue;
      if (meta.size <= MAX_TEXT && meta.size <= possibleBudget) {
        possibleBudget -= meta.size;
        if (!expectedSizes.has(entry.oid)) {
          expectedSizes.set(entry.oid, meta.size);
          totalFetchBytes += meta.size;
          oidsToFetch.push(entry.oid);
        }
      }
    }
  }
  const batchedBlobBytes = await readBatchedBlobBytes(
    git,
    oidsToFetch,
    expectedSizes,
    totalFetchBytes,
    signal,
  );

  let remaining = MAX_SNAPSHOT_CONTENT;
  const files: GitCommitPlanFile[] = [];
  const blobs = new Map<string, GitCommitPlanFileState>();
  const blob = (
    entry: { mode: string; oid: string } | undefined,
    restricted: boolean,
  ): GitCommitPlanFileState => {
    if (!entry) return { kind: 'missing' };
    if (restricted) return unavailable('restrictedPath', entry, entry.mode, entry.oid);
    if (!['100644', '100755'].includes(entry.mode))
      return unavailable('specialMode', entry, entry.mode, entry.oid);
    const key = entry.mode + ':' + entry.oid;
    const cached = blobs.get(key);
    if (cached) {
      if (cached.kind === 'file') {
        if (cached.size > remaining) return unavailable('budget', entry, entry.mode, entry.oid);
        remaining -= cached.size; // Count every serialized occurrence, including shared blobs.
      }
      return cached;
    }
    const meta = blobMetadata.get(entry.oid);
    if (!meta || meta === 'missing' || meta.type !== 'blob')
      throw gitError('OUTPUT_INVALID', '无法识别 Git 对象大小。');
    const { size } = meta;
    let result: GitCommitPlanFileState;
    if (size > MAX_TEXT || size > remaining)
      result = unavailable(size > MAX_TEXT ? 'tooLarge' : 'budget', entry, entry.mode, entry.oid);
    else {
      const bytes = batchedBlobBytes.get(entry.oid);
      if (!bytes || bytes.length !== size || objectId(objectFormat, 'blob', bytes) !== entry.oid)
        throw changed();
      remaining -= size;
      result = content(bytes, entry.mode, objectFormat);
    }
    blobs.set(key, result);
    return result;
  };
  for (const {
    path,
    statuses,
    previousPath,
    restricted,
    headEntry,
    indexEntry,
  } of preparedCandidates) {
    signal?.throwIfAborted();
    const head = blob(headEntry, restricted);
    const index = blob(indexEntry, restricted);
    let worktree: GitCommitPlanFileState;
    // Metadata alone invalidates restricted/unsupported candidates without disclosing their bytes.
    let observation: unknown = 'missing';
    try {
      const info = await lstat(join(git.root, path), { bigint: true });
      observation = [
        String(info.dev),
        String(info.ino),
        String(info.mode),
        String(info.size),
        String(info.ctimeNs),
        String(info.mtimeNs),
      ];
      if (restricted) worktree = unavailable('restrictedPath', observation);
      else if (!info.isFile() || info.nlink !== 1n)
        worktree = unavailable('specialFile', observation);
      else if (info.size > BigInt(MAX_TEXT) || info.size > BigInt(remaining))
        worktree = unavailable(info.size > BigInt(MAX_TEXT) ? 'tooLarge' : 'budget', observation);
      else {
        const safePath = await resolveProjectPath(git.root, path);
        const handle = await open(safePath, OPEN_REGULAR_READ_FLAGS);
        try {
          const opened = await handle.stat({ bigint: true });
          if (
            !opened.isFile() ||
            opened.nlink !== 1n ||
            opened.ino !== info.ino ||
            opened.dev !== info.dev
          )
            throw changed();
          await resolveProjectPath(git.root, path);
          const bytes = Buffer.alloc(Number(info.size));
          let offset = 0;
          while (offset < bytes.length) {
            signal?.throwIfAborted();
            const read = await handle.read(bytes, offset, bytes.length - offset, offset);
            if (!read.bytesRead) throw changed();
            offset += read.bytesRead;
          }
          const after = await handle.stat({ bigint: true });
          if (
            after.ctimeNs !== info.ctimeNs ||
            after.mtimeNs !== info.mtimeNs ||
            after.size !== info.size
          )
            throw changed();
          await resolveProjectPath(git.root, path);
          remaining -= bytes.length;
          worktree = content(bytes, info.mode & 0o100n ? '100755' : '100644', objectFormat);
        } finally {
          await handle.close();
        }
      }
    } catch (error) {
      if (error instanceof AppError && error.code === 'GIT_PLAN_STALE') throw error;
      if (isMissing(error))
        worktree = restricted ? unavailable('restrictedPath', observation) : { kind: 'missing' };
      else worktree = unavailable(restricted ? 'restrictedPath' : 'unreadable', observation);
    }
    const attributes: GitCommitPlanFile['attributes'] = restricted
      ? []
      : (batchedAttributes.get(path) ?? []);
    files.push({
      id: fingerprint(JSON.stringify([git.repositoryId, path, previousPath ?? null])),
      path,
      ...(previousPath ? { previousPath } : {}),
      statuses,
      head,
      index,
      worktree,
      attributes,
      conflictStages: conflicts.get(path) ?? [],
    });
  }
  if (
    beforeIndex !== (await indexFingerprint(git)) ||
    JSON.stringify(initialTarget) !== JSON.stringify(await target(git, signal))
  )
    throw changed();
  return {
    formatVersion: 1 as const,
    repositoryId: git.repositoryId,
    rootIdentity,
    adminIdentity,
    objectFormat,
    target: initialTarget,
    index: { fingerprint: beforeIndex, ...indexTree(entries, objectFormat), entries },
    configuration,
    ignored: status.ignored.sort(compare),
    files,
  };
}

/**
 * Read only; no index, worktree, object, or reference writes. Callers must hold their worktree
 * lease and revalidate `version` immediately before execution. Two matching observations detect
 * ordinary concurrent edits, not adversarial ABA changes. Unsupported units must stay visible.
 * Ignored paths are explicitly listed, never read. Nothing here authorizes a commit or model call.
 */
export async function readCommitPlanSnapshot(
  git: LocalGit,
  signal?: AbortSignal,
): Promise<GitCommitPlanSnapshot> {
  const first = await capture(git, signal);
  const second = await capture(git, signal);
  const version = fingerprint(JSON.stringify(first));
  if (version !== fingerprint(JSON.stringify(second))) throw changed();
  const indexed = new Map(
    first.index.entries.filter((entry) => entry.stage === 0).map((entry) => [entry.path, entry]),
  );
  const units = first.files.flatMap((file) =>
    buildUnitsForFile(file, indexed.get(file.path), first.configuration),
  );
  attachUnitDependencies(units);
  return gitCommitPlanSnapshotSchema.parse({ ...first, version, units });
}
