/**
 * @file 封装本机 gh CLI 查询当前分支 PR/CI 状态与创建 PR 的领域服务。
 * @implementation 仅通过 node:child_process execFile 参数数组调用本机 gh（零 Shell 拼接、零 PAT 存储、零 REST API），按可预期 CLI 状态码优雅降级并使用共享契约校验结果。
 * @updated 2026-12-29T21:15:00-06:00
 */
import { execFile } from 'node:child_process';
import {
  gitPrCreateRequest,
  gitPrCreateResponse,
  gitPrCurrentResponse,
  gitSafeRef,
  type GitPrCheckItem,
  type GitPrCreateRequest,
  type GitPrCreateResponse,
  type GitPrCurrentResponse,
} from '#shared/git/git-workbench.js';
import { gitError } from './git-cli.js';

export interface GhCliResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  enoent?: boolean;
}

export type GhCliRunner = (
  args: readonly string[],
  options: { cwd: string; signal?: AbortSignal },
) => Promise<GhCliResult>;

const GH_MAX_BUFFER = 4 * 1024 * 1024;
const GH_TIMEOUT_MS = 30_000;
const PR_VIEW_FIELDS =
  'number,title,url,state,isDraft,baseRefName,headRefName,reviewDecision,statusCheckRollup';

const PASS_CONCLUSIONS = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const FAIL_CONCLUSIONS = new Set([
  'FAILURE',
  'TIMED_OUT',
  'CANCELLED',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
  'STALE',
]);
const PASS_STATES = new Set(['SUCCESS']);
const FAIL_STATES = new Set(['FAILURE', 'ERROR']);

export const defaultGhCliRunner: GhCliRunner = (args, options) =>
  new Promise<GhCliResult>((resolve) => {
    execFile(
      'gh',
      [...args],
      {
        cwd: options.cwd,
        signal: options.signal,
        maxBuffer: GH_MAX_BUFFER,
        timeout: GH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ stdout: stdout ?? '', stderr: stderr ?? '', exitCode: 0 });
          return;
        }
        const err = error as NodeJS.ErrnoException & { code?: string | number };
        if (err.code === 'ENOENT') {
          resolve({ stdout: stdout ?? '', stderr: stderr ?? '', exitCode: 127, enoent: true });
          return;
        }
        const exitCode = typeof err.code === 'number' ? err.code : 1;
        resolve({
          stdout: stdout ?? '',
          stderr: stderr ?? err.message ?? '',
          exitCode,
        });
      },
    );
  });

function classifyGhUnavailableReason(stderr: string): string | null {
  const lower = stderr.toLowerCase();
  if (
    lower.includes('gh auth login') ||
    lower.includes('not logged') ||
    lower.includes('authentication')
  ) {
    return 'unauthenticated';
  }
  if (
    lower.includes('not a git repository') ||
    lower.includes('none of the git remotes') ||
    lower.includes('could not determine base repository')
  ) {
    return 'not_github';
  }
  return null;
}

function normalizeState(raw: unknown): 'OPEN' | 'CLOSED' | 'MERGED' {
  const value = typeof raw === 'string' ? raw.toUpperCase() : '';
  if (value === 'CLOSED') return 'CLOSED';
  if (value === 'MERGED') return 'MERGED';
  return 'OPEN';
}

function normalizeChecks(rollup: unknown): GitPrCheckItem[] {
  if (!Array.isArray(rollup)) return [];
  const items: GitPrCheckItem[] = [];
  for (const entry of rollup) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const name =
      typeof record.name === 'string' && record.name.length > 0
        ? record.name
        : typeof record.context === 'string' && record.context.length > 0
          ? record.context
          : 'check';
    const rawStatus =
      typeof record.status === 'string'
        ? record.status
        : typeof record.state === 'string'
          ? record.state
          : 'UNKNOWN';
    const rawConclusion =
      typeof record.conclusion === 'string' && record.conclusion.length > 0
        ? record.conclusion
        : typeof record.state === 'string' && record.state.length > 0
          ? record.state
          : null;
    const url =
      typeof record.detailsUrl === 'string' && record.detailsUrl.length > 0
        ? record.detailsUrl
        : typeof record.targetUrl === 'string' && record.targetUrl.length > 0
          ? record.targetUrl
          : undefined;
    items.push({
      name,
      status: rawStatus.toUpperCase(),
      conclusion: rawConclusion ? rawConclusion.toUpperCase() : null,
      ...(url ? { url } : {}),
    });
  }
  return items;
}

export function summarizePrChecks(checks: readonly GitPrCheckItem[]): {
  passed: number;
  failed: number;
  pending: number;
} {
  let passed = 0;
  let failed = 0;
  let pending = 0;
  for (const check of checks) {
    const conclusion = check.conclusion?.toUpperCase() ?? null;
    const status = check.status.toUpperCase();
    if (conclusion) {
      if (PASS_CONCLUSIONS.has(conclusion) || PASS_STATES.has(conclusion)) {
        passed += 1;
        continue;
      }
      if (FAIL_CONCLUSIONS.has(conclusion) || FAIL_STATES.has(conclusion)) {
        failed += 1;
        continue;
      }
      pending += 1;
      continue;
    }
    if (PASS_STATES.has(status)) passed += 1;
    else if (FAIL_STATES.has(status)) failed += 1;
    else pending += 1;
  }
  return { passed, failed, pending };
}

export async function readGitPrStatus(
  cwd: string,
  params?: { branch?: string; signal?: AbortSignal; runner?: GhCliRunner },
): Promise<GitPrCurrentResponse> {
  const branch = params?.branch ? gitSafeRef.parse(params.branch) : undefined;
  const runner = params?.runner ?? defaultGhCliRunner;
  const args = ['pr', 'view', ...(branch ? [branch] : []), '--json', PR_VIEW_FIELDS];

  const result = await runner(args, { cwd, signal: params?.signal });
  if (result.enoent) {
    return gitPrCurrentResponse.parse({ available: false, reason: 'gh_missing', pr: null });
  }
  if (result.exitCode !== 0) {
    const lowerStderr = result.stderr.toLowerCase();
    if (lowerStderr.includes('no pull requests found')) {
      return gitPrCurrentResponse.parse({ available: true, pr: null });
    }
    const unavailableReason = classifyGhUnavailableReason(result.stderr);
    if (unavailableReason) {
      return gitPrCurrentResponse.parse({ available: false, reason: unavailableReason, pr: null });
    }
    return gitPrCurrentResponse.parse({ available: false, reason: 'gh_error', pr: null });
  }

  let parsedJson: Record<string, unknown>;
  try {
    parsedJson = JSON.parse(result.stdout) as Record<string, unknown>;
  } catch {
    return gitPrCurrentResponse.parse({ available: false, reason: 'invalid_output', pr: null });
  }

  const number = typeof parsedJson.number === 'number' ? parsedJson.number : 0;
  const url = typeof parsedJson.url === 'string' ? parsedJson.url : '';
  if (number <= 0 || !url) {
    return gitPrCurrentResponse.parse({ available: true, pr: null });
  }

  const checks = normalizeChecks(parsedJson.statusCheckRollup);
  return gitPrCurrentResponse.parse({
    available: true,
    pr: {
      number,
      title: typeof parsedJson.title === 'string' ? parsedJson.title : '',
      state: normalizeState(parsedJson.state),
      url,
      isDraft: Boolean(parsedJson.isDraft),
      headRefName: typeof parsedJson.headRefName === 'string' ? parsedJson.headRefName : '',
      baseRefName: typeof parsedJson.baseRefName === 'string' ? parsedJson.baseRefName : '',
      reviewDecision:
        typeof parsedJson.reviewDecision === 'string'
          ? parsedJson.reviewDecision
          : parsedJson.reviewDecision === null
            ? null
            : undefined,
      checks,
    },
  });
}

function parsePrUrlAndNumber(stdout: string): { url: string; number: number } | null {
  const urlMatch = stdout.match(/https?:\/\/[^\s]+\/pull\/(\d+)/u);
  if (!urlMatch) return null;
  const number = Number.parseInt(urlMatch[1] ?? '', 10);
  if (!Number.isInteger(number) || number <= 0) return null;
  return { url: urlMatch[0], number };
}

export async function createGitPr(
  cwd: string,
  req: GitPrCreateRequest,
  options?: { signal?: AbortSignal; runner?: GhCliRunner },
): Promise<GitPrCreateResponse> {
  const parsed = gitPrCreateRequest.parse(req);
  const runner = options?.runner ?? defaultGhCliRunner;
  const args = [
    'pr',
    'create',
    `--title=${parsed.title}`,
    `--body=${parsed.body}`,
    ...(parsed.baseRef ? ['--base', parsed.baseRef] : []),
    ...(parsed.headRef ? ['--head', parsed.headRef] : []),
    ...(parsed.draft ? ['--draft'] : []),
  ];

  const result = await runner(args, { cwd, signal: options?.signal });
  if (result.enoent) {
    throw gitError('GH_MISSING', '未找到本机 gh CLI，请先安装并登录 GitHub CLI。', 502);
  }
  if (result.exitCode !== 0) {
    const reason = classifyGhUnavailableReason(result.stderr);
    if (reason === 'unauthenticated') {
      throw gitError('GH_UNAUTHENTICATED', '本机 gh CLI 尚未登录，请先运行 gh auth login。', 400);
    }
    const detail = result.stderr.trim().slice(0, 240);
    throw gitError(
      'PR_CREATE_FAILED',
      detail ? `创建 PR 失败：${detail}` : '创建 PR 失败，请检查远程分支状态。',
      502,
    );
  }

  const parsedOutput = parsePrUrlAndNumber(result.stdout);
  if (!parsedOutput) {
    throw gitError('PR_CREATE_INVALID_OUTPUT', 'gh CLI 未返回有效的 PR 链接。', 502);
  }
  return gitPrCreateResponse.parse(parsedOutput);
}
