/**
 * @file 运行本仓 CI 专用的 ast-grep 规则单测与全仓静态扫描门禁，并导出 runAstRulesCheck 供并行调度器复用。
 * @implementation 通过 resolveBundledAstGrepBinary 单源调用内置二进制，杜绝命中系统 PATH 或 /usr/bin/sg；支持外部 AbortSignal 取消与 pipe/inherit 输出模式，供 scripts/run-check.mts 并行调用及 npm run check:ast 直接执行。
 * @updated 2026-12-28T03:20:00-06:00
 */
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBundledAstGrepBinary } from '#server/modules/ast-rules/index.js';

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SIGKILL_GRACE_MS = 2_000;

export interface AstRulesCheckResult {
  readonly ok: boolean;
  readonly aborted?: boolean;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunAstRulesCheckOptions {
  readonly repoRoot?: string;
  readonly configPath?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly signal?: AbortSignal;
  readonly stdio?: 'inherit' | 'pipe';
  readonly resolveBinary?: (repoRoot: string) => string;
}

function runAstGrepStep(
  binary: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly signal?: AbortSignal;
    readonly stdio: 'inherit' | 'pipe';
  },
): Promise<AstRulesCheckResult> {
  if (options.signal?.aborted) {
    return Promise.resolve({
      ok: false,
      aborted: true,
      exitCode: 130,
      stdout: '',
      stderr: 'aborted',
    });
  }

  return new Promise<AstRulesCheckResult>((resolveResult) => {
    const child = spawn(binary, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: options.stdio === 'inherit' ? 'inherit' : ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let closed = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    if (options.stdio === 'pipe') {
      child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
      child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
    }

    const clearTimersAndListeners = () => {
      closed = true;
      options.signal?.removeEventListener('abort', onAbort);
      if (killTimer !== undefined) {
        clearTimeout(killTimer);
        killTimer = undefined;
      }
    };

    const onAbort = () => {
      if (!closed) {
        child.kill();
        killTimer = setTimeout(() => {
          if (!closed) {
            child.kill('SIGKILL');
          }
        }, SIGKILL_GRACE_MS);
        killTimer.unref();
      }
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.on('error', (error) => {
      clearTimersAndListeners();
      resolveResult({
        ok: false,
        aborted: Boolean(options.signal?.aborted),
        exitCode: 1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: `${Buffer.concat(stderrChunks).toString('utf8')}\n${error.message}`.trim(),
      });
    });

    child.on('close', (code, termSignal) => {
      clearTimersAndListeners();
      const aborted = Boolean(options.signal?.aborted);
      const exitCode = code ?? (termSignal ? 130 : 1);
      resolveResult({
        ok: exitCode === 0 && !aborted,
        aborted,
        exitCode,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });
  });
}

export async function runAstRulesCheck(
  options: RunAstRulesCheckOptions = {},
): Promise<AstRulesCheckResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const configPath = options.configPath ?? join(repoRoot, 'scripts/checks/ast-rules/sgconfig.yml');
  const env = options.env ?? process.env;
  const stdio = options.stdio ?? 'pipe';
  const resolveBinary =
    options.resolveBinary ?? ((root: string) => resolveBundledAstGrepBinary({ devRepoRoot: root }));

  if (options.signal?.aborted) {
    return {
      ok: false,
      aborted: true,
      exitCode: 130,
      stdout: '',
      stderr: 'aborted',
    };
  }

  let binary: string;
  try {
    binary = resolveBinary(repoRoot);
  } catch (error) {
    return {
      ok: false,
      exitCode: 1,
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
    };
  }

  const stepOptions = {
    cwd: repoRoot,
    env,
    ...(options.signal ? { signal: options.signal } : {}),
    stdio,
  };

  const testRes = await runAstGrepStep(
    binary,
    ['test', '--skip-snapshot-tests', '-c', configPath],
    stepOptions,
  );
  if (!testRes.ok) return testRes;

  const scanRes = await runAstGrepStep(binary, ['scan', '-c', configPath], stepOptions);
  return {
    ok: scanRes.ok,
    aborted: Boolean(testRes.aborted || scanRes.aborted),
    exitCode: scanRes.exitCode,
    stdout: [testRes.stdout, scanRes.stdout].filter(Boolean).join('\n'),
    stderr: [testRes.stderr, scanRes.stderr].filter(Boolean).join('\n'),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runAstRulesCheck({ stdio: 'inherit' });
  if (!result.ok) {
    if (result.stderr) {
      process.stderr.write(`${result.stderr}\n`);
    }
    process.exit(result.exitCode || 1);
  }
}
