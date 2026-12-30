/**
 * @file 为 E2E 用例创建隔离项目目录并通过同源 API 完成项目绑定与可选初始会话创建。
 * @implementation 在独立临时根目录下创建项目工作目录（写入 README.md），经 POST /api/projects 绑定并按需调用 POST /api/sessions，返回可清理的工作区种子句柄。
 * @updated 2026-12-30T14:45:00+08:00
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { SeedProjectOptions, WorkspaceSeed } from '#e2e/contracts/runtime.js';
import { pageApiRequest, readBootstrapCsrfToken } from '#e2e/seeding/page-api.js';

interface BindProjectResponse {
  readonly project?: {
    readonly id?: string;
    readonly name?: string;
    readonly path?: string;
  };
}

interface CreateSessionResponse {
  readonly session?: {
    readonly id?: string;
    readonly projectId?: string;
  };
}

export interface SeededProjectHandle extends WorkspaceSeed {
  cleanup(): Promise<void>;
}

export async function seedIsolatedProject(
  page: Page,
  options: SeedProjectOptions = {},
): Promise<SeededProjectHandle> {
  const safeName = (options.name ?? 'e2e-project').replace(/[^a-zA-Z0-9_-]/g, '-');
  const tempParent = await mkdtemp(join(tmpdir(), `atelier-e2e-proj-`));
  const projectDir = join(tempParent, safeName);
  await mkdir(projectDir, { recursive: true });
  await writeFile(join(projectDir, 'README.md'), `# ${safeName}\n`, 'utf8');

  const csrfToken = await readBootstrapCsrfToken(page);
  const bindRes = await pageApiRequest<BindProjectResponse>(page, '/api/projects', {
    method: 'POST',
    csrfToken,
    body: { path: projectDir, requireGit: false },
  });

  if (!bindRes.ok || !bindRes.json?.project?.id || !bindRes.json.project.path) {
    await rm(tempParent, { recursive: true, force: true });
    throw new Error(
      `Failed to bind E2E project (status=${String(bindRes.status)}): ${bindRes.text}`,
    );
  }

  let sessionId: string | undefined;
  if (options.createSession !== false) {
    const sessionRes = await pageApiRequest<CreateSessionResponse>(page, '/api/sessions', {
      method: 'POST',
      csrfToken,
      body: { projectId: bindRes.json.project.id },
    });
    if (!sessionRes.ok || !sessionRes.json?.session?.id) {
      await rm(tempParent, { recursive: true, force: true });
      throw new Error(
        `Failed to create E2E session (status=${String(sessionRes.status)}): ${sessionRes.text}`,
      );
    }
    sessionId = sessionRes.json.session.id;
  }

  return {
    id: bindRes.json.project.id,
    name: bindRes.json.project.name ?? safeName,
    path: bindRes.json.project.path,
    ...(sessionId ? { sessionId } : {}),
    async cleanup() {
      await rm(tempParent, { recursive: true, force: true });
    },
  };
}
