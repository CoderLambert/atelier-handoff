/**
 * @file 验证 server/main.ts 显式 ATELIER_PORT=0 随机端口放行与优雅关闭契约。
 * @implementation 在隔离临时数据目录拉起独立服务端进程（无桌面 IPC），断言显式 ATELIER_PORT=0 可绑定空闲环回端口并输出 atelier ready 地址，且进程退出后安全清理临时目录。
 * @updated 2026-12-30T14:35:00+08:00
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

async function terminateProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolveExit) => {
    const killTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      resolveExit();
    }, 2_000);
    child.once('exit', () => {
      clearTimeout(killTimer);
      resolveExit();
    });
  });
}

test('server/main.ts allows explicit ATELIER_PORT=0 without desktop IPC', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-ephemeral-port-'));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
    cwd: repoRoot,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ATELIER_DATA_DIR: dataDir,
      ATELIER_PORT: '0',
      ATELIER_MODELS_DEV_DISABLED: '1',
      ATELIER_GATEWAY: 'http://127.0.0.1:1',
    },
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer) => {
    stdout += chunk.toString('utf8');
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });

  try {
    const readyOrigin = await new Promise<string>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        rejectPromise(
          new Error(`Timed out waiting for atelier ready. stdout=${stdout} stderr=${stderr}`),
        );
      }, 15_000);

      const checkReady = () => {
        const match = /atelier ready:\s*(http:\/\/127\.0\.0\.1:\d+)/.exec(stdout);
        if (match?.[1]) {
          clearTimeout(timer);
          resolvePromise(match[1]);
        }
      };

      child.stdout.on('data', checkReady);
      child.once('exit', (code) => {
        clearTimeout(timer);
        rejectPromise(
          new Error(`server/main.ts exited early (${String(code)}): ${stderr || stdout}`),
        );
      });
    });

    const parsed = new URL(readyOrigin);
    assert.equal(parsed.hostname, '127.0.0.1');
    assert.ok(Number(parsed.port) > 0, `expected non-zero ephemeral port, got ${readyOrigin}`);
  } finally {
    await terminateProcess(child);
    await rm(dataDir, { recursive: true, force: true });
  }
});
