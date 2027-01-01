/**
 * @file Git Control read-only worker.
 * @implementation Maps status, working tree diff and commit history to the Orca panel contract.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { z } from 'zod';
import { bridge, project, serve } from '../sdk/worker-rpc.js';

const path = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (p) =>
      !p.startsWith('/') &&
      !/[:\\\x00-\x1f]/u.test(p) &&
      !p.split('/').some((part) => ['', '.', '..'].includes(part)),
  );
const scope = z.object({ repo: z.string() });
const commit = z.object({
  oid: z.string(),
  summary: z.string(),
  author: z.string(),
  authoredAt: z.string(),
});
const file = z.object({ path: z.string(), indexStatus: z.string(), workingTreeStatus: z.string() });
const status = z.object({
  isRepository: z.boolean().optional(),
  branch: z.string(),
  files: z.array(file),
});
const diff = z.object({
  oid: z.string(),
  diff: z.string(),
  files: z.array(z.object({ path: z.string(), status: z.string() })),
});
const hash = z.string().regex(/^[a-f0-9]{40}$/u);
const rows = new Map<string, ReturnType<typeof toRow>>();

const readStatus = async (timeoutMs?: number) =>
  status.parse(await bridge.hostCall('git', 'status', {}, timeoutMs));

function toRow(c: z.infer<typeof commit>) {
  return {
    hash: c.oid,
    subject: c.summary,
    author: c.author,
    email: '',
    time: Date.parse(c.authoredAt) / 1000,
    parents: [],
    refs: [],
    remotes: [],
  };
}

serve(
  'git',
  async (method, input) => {
    const ws = await project();
    // Orca uses a path as its UI key. The real repository path stays inside the host.
    const label =
      ws.name
        .normalize()
        .replace(/[^\p{L}\p{N} ._-]/gu, ' ')
        .trim()
        .slice(0, 100) || 'Project';
    const repo = '/projects/' + encodeURIComponent(ws.id) + '/' + label;
    if (method === 'repo.resolve')
      return {
        focused: repo,
        workspaces: [{ ...ws, path: repo, repoName: ws.name, hostId: 'local' }],
        unknown: false,
      };
    if (scope.parse(input).repo !== repo) throw new Error('Project changed / 项目已切换');
    if (method === 'git.status') {
      const [st, recent] = await Promise.all([
        readStatus(),
        bridge.hostCall('git', 'log', { limit: 1 }),
      ]);
      const { isRepository, branch, files } = st;
      if (isRepository === false) throw new Error('No Git repository / 当前项目没有 Git 仓库');
      const entries = files.map((f) => {
        const x = f.indexStatus.trim() || '.',
          y = f.workingTreeStatus.trim() || '.';
        return {
          path: f.path,
          x,
          y,
          untracked: x === '?' || y === '?',
          conflict: x === 'U' || y === 'U' || ['AA', 'DD'].includes(x + y),
        };
      });
      return {
        branch,
        oid: z.array(commit).parse(recent)[0]?.oid ?? null,
        files: entries,
        filesTotal: entries.length,
        toplevel: repo,
        upstream: null,
        ahead: 0,
        behind: 0,
      };
    }
    if (method === 'git.log') {
      const q = z
        .object({
          limit: z.number().int().positive().optional(),
          skip: z.number().int().nonnegative().optional(),
          file: path.optional(),
        })
        .parse(input);
      const result = z
        .array(commit)
        .parse(
          await bridge.hostCall('git', 'log', {
            limit: Math.min(q.limit ?? 50, 100),
            skip: q.skip,
            path: q.file,
          }),
        )
        .map(toRow);
      for (const row of result) rows.set(row.hash, row);
      while (rows.size > 600) {
        const first = rows.keys().next();
        if (!first.done) rows.delete(first.value);
      }
      return result;
    }
    if (method === 'git.diff') {
      const q = z.object({ file: path }).parse(input);
      return z.string().parse(await bridge.hostCall('git', 'diff', { path: q.file }));
    }
    if (method === 'git.commitDiff') {
      const q = z.object({ hash, file: path.optional() }).parse(input);
      const d = diff.parse(
        await bridge.hostCall('git', 'commitDiff', { oid: q.hash, path: q.file }),
      );
      if (q.file) return d.diff;
      const row = rows.get(d.oid);
      if (!row) throw new Error('Refresh history / 请刷新历史');
      return { ...row, message: row.subject, files: d.files };
    }
    throw new Error('Read-only Git operation unavailable / 只读 Git 面板不支持此操作');
  },
  {
    agent: async (method, input, signal) => {
      await project();
      signal.throwIfAborted();
      if (method === 'agent.git.status') {
        z.strictObject({}).parse(input);
        return readStatus();
      }
      if (method === 'agent.git.diff') {
        const data = z.strictObject({ path }).parse(input);
        return bridge.hostCall('git', 'diff', { path: data.path });
      }
      const data = z
        .strictObject({ limit: z.number().int().min(1).max(100).default(30) })
        .parse(input);
      return z.array(commit).parse(await bridge.hostCall('git', 'log', { limit: data.limit }));
    },
    readBranch: async () => {
      // The optional branch must not delay the frame's initial handshake.
      const st = await readStatus(1000);
      return st.isRepository === false ? '' : st.branch;
    },
  },
);
