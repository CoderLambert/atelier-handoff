/**
 * @file 提供 PR 状态查询与创建 PR 的薄 HTTP 路由处理函数。
 * @implementation 沿用 server/http/git/compare.ts 的参数校验与 json 响应约定，直接委托给 #server/modules/git/github-pr.js。
 * @updated 2026-12-29T21:15:00-06:00
 */
import type { ServerResponse } from 'node:http';
import { gitPrCreateRequest, gitSafeRef } from '#shared/git/git-workbench.js';
import { createGitPr, readGitPrStatus, type LocalGit } from '#server/modules/git/index.js';
import { json } from '../response.js';

export async function readGitPrRoute(
  git: LocalGit,
  url: URL,
  response: ServerResponse,
  signal?: AbortSignal,
): Promise<true> {
  const rawBranch = url.searchParams.get('branch');
  const branch = rawBranch ? gitSafeRef.parse(rawBranch) : undefined;
  return json(
    response,
    await readGitPrStatus(git.root, {
      ...(branch ? { branch } : {}),
      signal,
    }),
  );
}

export async function createGitPrRoute(
  git: LocalGit,
  body: unknown,
  response: ServerResponse,
  signal?: AbortSignal,
): Promise<true> {
  const input = gitPrCreateRequest.parse(body);
  return json(response, await createGitPr(git.root, input, { signal }), 201);
}
