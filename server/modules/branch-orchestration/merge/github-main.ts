/**
 * @file 将整波已验收提交汇总为 GitHub main PR。
 * @implementation 固定 origin 和验收 SHA，核对集成提交父链，按持久化记录重用 PR，仅回读已合入后更新任务。
 * @updated 2027-01-02T03:23:51+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { BranchWaveDetail, MergeWaveResponse } from '#shared/branch-orchestration/index.js';
import { LocalGit, defaultGhCliRunner, type GhCliRunner } from '#server/modules/git/index.js';
import { isValidGitRefName } from '../git/ref.js';
import { recordSimpleWaveEvent } from '../wave/timeline.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';

const oid = z.string().regex(/^[0-9a-f]{40}$/);
const ref = z.object({ object: z.object({ sha: oid }) });
const pin = z.object({
  branch: z.string().regex(/^git\/wave\/feat\/[a-f0-9-]{36}$/),
  head: oid,
  base: oid,
});
const pr = z.object({
  number: z.int().positive(),
  head: z.object({ ref: z.string(), sha: oid, repo: z.object({ full_name: z.string() }) }),
  base: z.object({ ref: z.literal('main') }),
  state: z.enum(['open', 'closed']),
  merged_at: z.string().nullable(),
  merge_commit_sha: oid.nullable(),
});
function fail(message: string): never {
  throw new AppError('BRANCH_MAIN_PR', message, 409);
}
function parse<T>(schema: z.ZodType<T>, raw: string): T {
  try {
    return schema.parse(JSON.parse(raw));
  } catch {
    return fail('GitHub 返回结果异常，请检查集成分支和 PR。');
  }
}

export async function mergeGithubMain(
  deps: {
    repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
    detail: () => BranchWaveDetail;
    now: () => string;
  },
  projectId: string,
  waveId: string,
  cwd: string,
  signal?: AbortSignal,
  runner: GhCliRunner = defaultGhCliRunner,
): Promise<MergeWaveResponse> {
  const { detail } = deps;
  function snapshot() {
    const { wave, tasks, taskVerifications, conflicts } = detail();
    if (
      !tasks.length ||
      conflicts.length ||
      wave.checkpointCommit ||
      ['merged', 'archived', 'verifying'].includes(wave.status)
    )
      fail('当前波次不可整波合入 main，请检查状态、冲突和检查点。');
    return tasks.map((task) => {
      const check = taskVerifications?.[task.id];
      const branch = task.cloudBinding?.remoteBranchName ?? task.branchName;
      if (
        task.status !== 'verified' ||
        check?.status !== 'succeeded' ||
        !check.headCommit ||
        check.headCommit !== task.gitState?.latestCommit ||
        !oid.safeParse(check.headCommit).success ||
        !check.diffBase ||
        !oid.safeParse(check.diffBase).success ||
        !isValidGitRefName(branch) ||
        branch === 'main'
      )
        fail('请先完成整波分支验收，重启后请重新验收。');
      return { id: task.id, branch, sha: check.headCommit, base: check.diffBase };
    });
  }
  const tasks = snapshot();
  const git = await LocalGit.open(cwd);
  const url = (await git.text(['remote', 'get-url', '--all', 'origin'], { signal })).trim();
  const repo =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+\/[\w.-]+?)(?:\.git)?$/.exec(
      url,
    )?.[1];
  if (!repo || /\/\.{1,2}$/.test(repo)) fail('需要指向 github.com 的 origin。');
  const key = JSON.stringify([repo, tasks]);
  function recheck() {
    signal?.throwIfAborted();
    if (key !== JSON.stringify([repo, snapshot()])) fail('波次已变化，请重新验收。');
  }
  async function api(
    path: string,
    method = 'GET',
    fields: Record<string, string> = {},
    allowFailure = false,
  ) {
    signal?.throwIfAborted();
    const result = await runner(
      [
        'api',
        '--hostname',
        'github.com',
        'repos/' + repo + '/' + path,
        '-X',
        method,
        ...Object.entries(fields).flatMap(([k, v]) => ['-f', k + '=' + v]),
      ],
      { cwd, signal },
    );
    signal?.throwIfAborted();
    if (result.exitCode !== 0 && !allowFailure)
      fail(
        result.enoent
          ? '请安装 GitHub CLI 并登录。'
          : path.startsWith('git/ref/heads/')
            ? '无法读取远端分支 ' +
              decodeURIComponent(path.slice('git/ref/heads/'.length)) +
              '，请检查分支及 gh 权限。'
            : path === 'merges'
              ? '集成失败，请检查分支冲突与 GitHub 权限。'
              : 'GitHub 操作失败，请检查 gh 登录、权限和远端分支。',
      );
    return result.stdout.trim();
  }
  async function readHead(branch: string) {
    return parse(
      ref,
      await api('git/ref/heads/' + branch.split('/').map(encodeURIComponent).join('/')),
    ).object.sha;
  }
  async function contains(head: string, ancestor: string) {
    if (head === ancestor) return true;
    const comparison = parse(
      z.object({ merge_base_commit: z.object({ sha: oid }) }),
      await api('compare/' + ancestor + '...' + head),
    );
    return comparison.merge_base_commit.sha === ancestor;
  }
  async function verifyRemote() {
    for (const task of tasks) {
      if ((await readHead(task.branch)) !== task.sha)
        fail('远端提交已变化，请重新验收 ' + task.branch);
    }
    recheck();
  }
  let saved: z.infer<typeof pin> | undefined;
  let beforeId: number | undefined;
  do {
    const page = deps.repo.listEventsByWave(waveId, { category: 'git', beforeId, limit: 200 });
    const event = page.events.find((e) => e.kind === 'main_pr_head' && e.payload?.key === key);
    if (event) {
      saved = pin.parse(event.payload);
      break;
    }
    beforeId = page.nextBeforeId ?? undefined;
  } while (beforeId !== undefined);
  if (!saved) {
    await verifyRemote();
    const base = await readHead('main');
    for (const start of new Set(tasks.map((t) => t.base))) {
      if (!(await contains(base, start))) fail('任务基线尚未进入 main，请先核对父分支。');
    }
    recheck();
    const branch = 'git/wave/feat/' + randomUUID();
    let head = base;
    await api('git/refs', 'POST', { ref: 'refs/heads/' + branch, sha: base });
    for (const task of tasks) {
      const raw = await api('merges', 'POST', { base: branch, head: task.sha });
      if (!raw) {
        if (!(await contains(head, task.sha))) fail('无法确认任务已集成，已停止。');
        continue;
      }
      const result = parse(z.object({ sha: oid, parents: z.array(z.object({ sha: oid })) }), raw);
      if (
        result.sha === task.sha
          ? !(await contains(task.sha, head))
          : result.parents.length !== 2 ||
            result.parents[0]?.sha !== head ||
            result.parents[1]?.sha !== task.sha
      )
        fail('集成分支出现额外提交，已停止。');
      head = result.sha;
    }
    if (head === base) fail('所有提交均已在 main 中，无需创建 PR。');
    saved = { branch, head, base };
    deps.repo.appendEvent({
      waveId,
      category: 'git',
      kind: 'main_pr_head',
      actor: 'user',
      title: branch,
      commitSha: head,
      payload: { key, ...saved },
      createdAt: deps.now(),
    });
  }
  const { branch, head, base } = saved;
  const validate = (item: z.infer<typeof pr>) => {
    if (
      item.head.ref !== branch ||
      item.head.sha !== head ||
      item.head.repo.full_name.toLowerCase() !== repo.toLowerCase()
    )
      fail('PR 来源或提交已变化，已停止。');
    return item;
  };
  const owner = repo.split('/')[0];
  const matches = parse(
    z.array(pr),
    await api('pulls', 'GET', { head: owner + ':' + branch, base: 'main', state: 'all' }),
  );
  let item = matches[0];
  if (!item) {
    recheck();
    if ((await readHead(branch)) !== head) fail('集成分支已变化，已停止。');
    const tags = new Set(detail().tasks.map((t) => t.promptText.match(/\[atelier:[\w-]+\]/)?.[0]));
    const tag = tags.size === 1 ? [...tags][0] : undefined;
    item = parse(
      pr,
      await api('pulls', 'POST', {
        base: 'main',
        head: branch,
        title: 'feat(git/wave): integrate ' + tasks.length + ' verified branches',
        body:
          (tag ? 'Plane: ' + tag + '\n' : '') +
          'Base: main\n\n' +
          tasks.map((t) => t.sha).join('\n'),
      }),
    );
  }
  validate(item);
  const path = 'pulls/' + item.number;
  const prUrl = 'https://github.com/' + repo + '/pull/' + item.number;
  if (item.state === 'open') {
    await verifyRemote();
    item = validate(parse(pr, await api(path)));
    if (item.state === 'open') {
      recheck();
      await api(path + '/merge', 'PUT', { sha: head, merge_method: 'merge' }, true);
      item = validate(parse(pr, await api(path)));
    }
  }
  recheck();
  const merged = item.merged_at && item.merge_commit_sha;
  if (!merged && item.state === 'closed') fail('PR 已关闭，请检查 ' + prUrl);
  const now = deps.now();
  if (merged) {
    if (
      !deps.repo.updateWaveStatus(
        projectId,
        waveId,
        'merged',
        now,
        null,
        tasks.map((t) => t.id),
      )
    )
      fail('PR 已合入，请重试同步波次状态 ' + prUrl);
  }
  recordSimpleWaveEvent(
    deps.repo,
    waveId,
    'git',
    merged ? 'wave_merged' : 'main_pr_pending',
    'user',
    prUrl,
    now,
    { commitSha: merged || head },
  );
  return {
    ok: !!merged,
    prUrl,
    parentBranch: 'main',
    checkpointCommit: base,
    headCommit: merged || head,
    mergedTaskIds: merged ? tasks.map((t) => t.id) : [],
    mergeCommits: [],
    detail: detail(),
  };
}
