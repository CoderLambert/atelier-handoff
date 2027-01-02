/**
 * @file 提供 workbench-infra/app 拆分测试套件的共享夹具、运行数据构造与 HTTP 客户端。
 * @implementation 推导仓库根目录、创建带自动清理的隔离项目临时目录、构造默认 Run 记录并封装带 CSRF 与桌面配对头的本地 HTTP 客户端。
 * @updated 2027-01-01T23:25:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { createApp } from '#server/app.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';

export const source = fileURLToPath(new URL('../../../', import.meta.url));

export async function fixture(work: (base: string, project: string) => Promise<void>) {
  const base = await mkdtemp(join(tmpdir(), 'atelier-app-test-'));
  const project = join(base, 'project');
  await mkdir(project);
  await writeFile(join(project, 'note.txt'), 'ORIGINAL\n');
  try {
    await work(base, project);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

export function runData(sessionId = 'session', projectId = 'project') {
  const timestamp = new Date().toISOString();
  return {
    id: randomUUID(),
    sessionId,
    projectId,
    prompt: 'test',
    mode: 'edit' as const,
    status: 'running' as const,
    createdAt: timestamp,
    startedAt: timestamp,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [] as string[],
    attachmentIds: [] as string[],
    plan: [],
    usage: null,
    config: { gateway: 'http://127.0.0.1:3001', model: 'test-only', maxTurns: 4, timeoutMs: 10000 },
  };
}

export async function appClient(app: Awaited<ReturnType<typeof createApp>>, pairing?: string) {
  await new Promise<void>((resolve) => {
    app.server.listen(0, '127.0.0.1', resolve);
  });
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (pairing) headers[desktopPairingHeader] = pairing;
  const boot = (await fetch(url + '/api/bootstrap', { headers }).then((res) => res.json())) as {
    csrfToken: string;
    capabilities: { nativeExecution: boolean };
  };
  headers['x-atelier-token'] = boot.csrfToken;
  async function request<T>(
    path: string,
    method = 'GET',
    body?: unknown,
    expected = 200,
  ): Promise<T> {
    const res = await fetch(url + path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value: unknown = await res.json();
    assert.equal(res.status, expected, JSON.stringify(value));
    return value as T;
  }
  return { request, boot, url, headers };
}
