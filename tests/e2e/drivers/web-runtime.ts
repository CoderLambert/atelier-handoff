/**
 * @file 实现方式 A（Web 模式）的真实服务端启动与生命周期回收驱动。
 * @implementation 在独立临时目录中拉起本地 mock 网关与 server/main.ts（ATELIER_PORT=0、windowsHide: true），解析就绪环回地址并在销毁时优雅关闭进程树与清理临时目录。
 * @updated 2026-12-30T14:40:00+08:00
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RuntimeHandle } from '#e2e/contracts/runtime.js';
import { createIsolatedRuntimeEnv, REPO_ROOT, terminateChildProcess } from '#e2e/drivers/env.js';
import { startMockGateway } from '#e2e/drivers/mock-gateway.js';

const READY_ORIGIN_RE = /atelier ready:\s*(http:\/\/127\.0\.0\.1:\d+)/;
const STARTUP_TIMEOUT_MS = 20_000;

export async function startWebRuntime(): Promise<RuntimeHandle> {
  const tmpRoot = await mkdtemp(join(tmpdir(), 'atelier-e2e-web-'));
  const mockGateway = await startMockGateway();

  try {
    const { dataDir, env } = await createIsolatedRuntimeEnv(tmpRoot, mockGateway.origin);
    const child = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
      cwd: REPO_ROOT,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    const origin = await new Promise<string>((resolveReady, rejectReady) => {
      const timer = setTimeout(() => {
        rejectReady(
          new Error(
            `Timed out waiting for server/main.ts ready. stdout=${stdout.slice(-600)} stderr=${stderr.slice(-600)}`,
          ),
        );
      }, STARTUP_TIMEOUT_MS);

      const inspectStdout = () => {
        const match = READY_ORIGIN_RE.exec(stdout);
        if (match?.[1]) {
          clearTimeout(timer);
          child.stdout.removeListener('data', inspectStdout);
          resolveReady(match[1]);
        }
      };

      child.stdout.on('data', inspectStdout);
      child.once('exit', (code, signal) => {
        clearTimeout(timer);
        rejectReady(
          new Error(
            `server/main.ts exited before ready (code=${String(code)}, signal=${String(signal)}): ${stderr || stdout}`,
          ),
        );
      });
    }).catch(async (error: unknown) => {
      await terminateChildProcess(child);
      throw error;
    });

    let closed = false;
    return {
      mode: 'web',
      origin,
      dataDir,
      tmpRoot,
      mockGateway,
      async close() {
        if (closed) return;
        closed = true;
        try {
          await terminateChildProcess(child);
        } finally {
          await mockGateway.close();
          await rm(tmpRoot, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    await mockGateway.close();
    await rm(tmpRoot, { recursive: true, force: true });
    throw error;
  }
}
