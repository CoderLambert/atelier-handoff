/**
 * @file 支持从 Telegram 私聊远程拉取代码、编译并重启桌面应用。
 * @implementation 串行防重入执行 git pull 与构建命令，开发模式直接重启 Electron，打包模式委托 desktop:update-local。
 * @updated 2026-12-28T04:50:00-06:00
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { catchMissingFile } from '#shared/utils/async.js';

export interface CommandRunResult {
  code: number;
  output: string;
}

export type CommandRunner = (
  command: string,
  args: string[],
  options: { cwd: string; timeoutMs: number },
) => Promise<CommandRunResult>;

export interface RemoteRebuildOptions {
  packaged: boolean;
  resolveSourceDir(): Promise<string | undefined>;
  send(chatId: string, text: string): Promise<void>;
  restart(): Promise<void>;
  runCommand?: CommandRunner;
  flushDelayMs?: number;
  receiptDir?: string;
}

const MAX_CAPTURED_CHARS = 32_000;
const GIT_TIMEOUT_MS = 60_000;
const DEV_BUILD_TIMEOUT_MS = 5 * 60_000;
const PACKAGED_UPDATE_TIMEOUT_MS = 8 * 60_000;

function tailLines(output: string, maxLines = 15, maxChars = 1200): string {
  const lines = output
    .replace(/\r\n?/g, '\n')
    .trim()
    .split('\n')
    .filter((line) => line.trim().length > 0);
  const sliced = lines.slice(-maxLines).join('\n');
  if (!sliced) return '(无输出)';
  return sliced.length > maxChars ? `…\n${sliced.slice(-(maxChars - 2))}` : sliced;
}

export async function isAtelierSourceDir(dir: string): Promise<boolean> {
  try {
    const raw = await readFile(join(dir, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { name?: string; scripts?: Record<string, string> };
    return pkg.name === 'atelier-workbench' && typeof pkg.scripts?.['desktop:build'] === 'string';
  } catch {
    return false;
  }
}

export const defaultCommandRunner: CommandRunner = (command, args, { cwd, timeoutMs }) =>
  new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    const append = (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.length > MAX_CAPTURED_CHARS) {
        output = output.slice(-MAX_CAPTURED_CHARS);
      }
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, timeoutMs);
    timer.unref();
    child.once('error', (error) => {
      clearTimeout(timer);
      resolve({ code: 1, output: `${output}\n${error.message}`.trim() });
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve({
          code: 124,
          output: `${output}\nCommand timed out after ${Math.round(timeoutMs / 1000)}s`.trim(),
        });
        return;
      }
      resolve({ code: code ?? 1, output });
    });
  });

export function resolveNpmBuildInvocation(
  buildScript: 'desktop:update-local' | 'desktop:build',
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  if (platform === 'win32') {
    return { command: 'cmd.exe', args: ['/d', '/s', '/c', 'npm', 'run', buildScript] };
  }
  return { command: 'npm', args: ['run', buildScript] };
}

export function createRemoteRebuildController(options: RemoteRebuildOptions) {
  const runCommand = options.runCommand ?? defaultCommandRunner;
  const flushDelayMs = options.flushDelayMs ?? 600;
  let inProgress = false;
  const receiptFile = options.receiptDir
    ? join(options.receiptDir, 'telegram-rebuild-receipt.json')
    : undefined;

  async function savePendingReceipt(chatId: string, refLabel: string): Promise<void> {
    if (!receiptFile || !options.receiptDir) return;
    try {
      await mkdir(options.receiptDir, { recursive: true });
      await writeFile(
        receiptFile,
        JSON.stringify({ chatId, refLabel, createdAt: Date.now() }),
        'utf8',
      );
    } catch {
      // Non-fatal: restart still proceeds without an online receipt.
    }
  }

  async function notifyOnlineIfPending(): Promise<void> {
    if (!receiptFile) return;
    try {
      const raw = await readFile(receiptFile, 'utf8');
      await unlink(receiptFile).catch(catchMissingFile(undefined));
      const parsed = JSON.parse(raw) as { chatId?: string; refLabel?: string; createdAt?: number };
      if (
        typeof parsed.chatId === 'string' &&
        typeof parsed.createdAt === 'number' &&
        Date.now() - parsed.createdAt < 15 * 60_000
      ) {
        const ref =
          typeof parsed.refLabel === 'string' && parsed.refLabel ? `（${parsed.refLabel}）` : '';
        await options.send(parsed.chatId, `✅ 桌面应用已重启上线${ref}，可以继续远程调试。`);
      }
    } catch {
      // No pending receipt or already consumed.
    }
  }

  async function runPipeline(chatId: string, sourceDir: string): Promise<void> {
    const startedAt = Date.now();
    const notify = async (text: string) => {
      try {
        await options.send(chatId, text);
      } catch (error) {
        console.warn('[channels] Failed to send remote rebuild update:', error);
      }
    };

    try {
      let dirtyNote = '';
      const status = await runCommand('git', ['status', '--porcelain'], {
        cwd: sourceDir,
        timeoutMs: GIT_TIMEOUT_MS,
      });
      if (status.code === 0) {
        if (status.output.trim().length === 0) {
          const pull = await runCommand('git', ['pull', '--ff-only'], {
            cwd: sourceDir,
            timeoutMs: GIT_TIMEOUT_MS,
          });
          if (pull.code !== 0) {
            await notify(
              `❌ 远程拉取代码失败（git pull 退出码 ${pull.code}）：\n${tailLines(pull.output)}\n当前应用保持运行，未执行重启。`,
            );
            return;
          }
        } else {
          dirtyNote = '（工作区有本地修改，已跳过 git pull）';
        }
      }

      const branch = await runCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: sourceDir,
        timeoutMs: GIT_TIMEOUT_MS,
      });
      const sha = await runCommand('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: sourceDir,
        timeoutMs: GIT_TIMEOUT_MS,
      });
      const refLabel =
        branch.code === 0 && sha.code === 0
          ? `${branch.output.trim()} @ ${sha.output.trim()}`
          : '当前代码';

      const buildScript = options.packaged ? 'desktop:update-local' : 'desktop:build';
      const buildTimeout = options.packaged ? PACKAGED_UPDATE_TIMEOUT_MS : DEV_BUILD_TIMEOUT_MS;
      const invocation = resolveNpmBuildInvocation(buildScript);

      const build = await runCommand(invocation.command, invocation.args, {
        cwd: sourceDir,
        timeoutMs: buildTimeout,
      });
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

      if (build.code !== 0) {
        await notify(
          `❌ 远程编译失败（npm run ${buildScript} 退出码 ${build.code}，耗时 ${elapsedSec}s）：\n${tailLines(build.output)}\n当前应用保持运行，未执行重启。`,
        );
        return;
      }

      if (options.packaged) {
        await savePendingReceipt(chatId, refLabel);
        await notify(
          `✅ 本地打包更新已提交（${refLabel}，耗时 ${elapsedSec}s）${dirtyNote}，独立更新服务即将自动重启应用。`,
        );
        return;
      }

      await savePendingReceipt(chatId, refLabel);
      await notify(
        `✅ 编译完成（${refLabel}，耗时 ${elapsedSec}s）${dirtyNote}，正在重启桌面应用，预计几秒后恢复在线…`,
      );
      if (flushDelayMs > 0) await delay(flushDelayMs);
      await options.restart();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await notify(`❌ 远程编译重启异常：${detail}\n当前应用保持运行。`);
    }
  }

  return {
    isRunning: () => inProgress,
    notifyOnlineIfPending,
    async trigger(chatId: string): Promise<string> {
      if (inProgress) {
        return '⏳ 远程编译重启正在进行中，请等待当前流程完成后再试。';
      }
      inProgress = true;
      let startedPipeline = false;
      try {
        const sourceDir = await options.resolveSourceDir();
        if (!sourceDir) {
          return '❌ 未找到 Atelier 源码目录。请在 Atelier 中添加源码项目，或设置环境变量 ATELIER_SOURCE_DIR。';
        }
        startedPipeline = true;
        void runPipeline(chatId, sourceDir).finally(() => {
          inProgress = false;
        });
        return options.packaged
          ? '🔄 已启动远程拉取与本地打包更新（desktop:update-local），完成后将自动重启并通知你…'
          : '🔄 已启动远程拉取与编译（desktop:build），编译通过后将自动重启应用并通知你…';
      } finally {
        if (!startedPipeline) {
          inProgress = false;
        }
      }
    },
  };
}
