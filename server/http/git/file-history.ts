/**
 * @file 提供整文件 Blame（file-blame）与单文件历史（file-history）的薄 HTTP 路由处理函数。
 * @implementation 沿用 server/http/git/compare.ts 的参数校验与 json 响应约定；暂直接引用模块文件，待 Orchestrator 汇总至 #server/modules/git/index.js。
 * @updated 2026-12-29T21:15:00-06:00
 */
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { gitPath, gitSafeRef } from '#shared/git/git-workbench.js';
import {
  gitError,
  readGitFileBlame,
  readGitFileHistory,
  type LocalGit,
} from '#server/modules/git/index.js';
import { json } from '../response.js';

const limitParam = z.coerce.number().int().min(1).max(100).optional();
const offsetParam = z.coerce.number().int().min(0).max(100_000).optional();

export async function readGitFileHistoryRoute(
  git: LocalGit,
  action: string,
  url: URL,
  response: ServerResponse,
  signal?: AbortSignal,
): Promise<true> {
  if (action === 'file-blame') {
    const path = gitPath.parse(url.searchParams.get('path'));
    const rawRef = url.searchParams.get('ref');
    const ref = rawRef ? gitSafeRef.parse(rawRef) : undefined;
    return json(response, await readGitFileBlame(git, { path, ...(ref ? { ref } : {}) }, signal));
  }
  if (action === 'file-history') {
    const path = gitPath.parse(url.searchParams.get('path'));
    const limit = limitParam.parse(url.searchParams.get('limit') ?? undefined);
    const offset = offsetParam.parse(url.searchParams.get('offset') ?? undefined);
    return json(
      response,
      await readGitFileHistory(
        git,
        {
          path,
          ...(limit !== undefined ? { limit } : {}),
          ...(offset !== undefined ? { offset } : {}),
        },
        signal,
      ),
    );
  }
  throw gitError('UNKNOWN_ACTION', `不支持的文件历史操作：${action}`, 404);
}
