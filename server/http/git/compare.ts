/**
 * @file 提供分支聚合对比（summary / file-pair / commits）的薄 HTTP 路由处理函数。
 * @implementation 沿用 server/http/git/read.ts 的参数校验与 json 响应约定，通过 #server/modules/git/index.js 委托给分支对比领域服务。
 * @updated 2026-12-29T20:50:00-06:00
 */
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { gitPath, gitSafeRef } from '#shared/git/git-workbench.js';
import {
  gitError,
  readGitCompareCommits,
  readGitCompareFilePair,
  readGitCompareSummary,
  type LocalGit,
} from '#server/modules/git/index.js';
import { json } from '../response.js';

const ignoreWhitespaceParam = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => value === 'true' || value === '1');

const limitParam = z.coerce.number().int().min(1).max(100).optional();
const offsetParam = z.coerce.number().int().min(0).max(100_000).optional();

export async function readGitCompareRoute(
  git: LocalGit,
  action: string,
  url: URL,
  response: ServerResponse,
  signal?: AbortSignal,
): Promise<true> {
  if (action === 'compare-summary') {
    const baseRef = gitSafeRef.parse(url.searchParams.get('baseRef'));
    const headRef = gitSafeRef.parse(url.searchParams.get('headRef'));
    const ignoreWhitespace = ignoreWhitespaceParam.parse(
      url.searchParams.get('ignoreWhitespace') ?? undefined,
    );
    return json(
      response,
      await readGitCompareSummary(
        git,
        {
          baseRef,
          headRef,
          ...(ignoreWhitespace ? { ignoreWhitespace: true } : {}),
        },
        signal,
      ),
    );
  }
  if (action === 'compare-file-pair') {
    const baseRef = gitSafeRef.parse(url.searchParams.get('baseRef'));
    const headRef = gitSafeRef.parse(url.searchParams.get('headRef'));
    const path = gitPath.parse(url.searchParams.get('path'));
    const rawPrev = url.searchParams.get('previousPath');
    const previousPath = rawPrev ? gitPath.parse(rawPrev) : undefined;
    return json(
      response,
      await readGitCompareFilePair(
        git,
        { baseRef, headRef, path, ...(previousPath ? { previousPath } : {}) },
        signal,
      ),
    );
  }
  if (action === 'compare-commits') {
    const baseRef = gitSafeRef.parse(url.searchParams.get('baseRef'));
    const headRef = gitSafeRef.parse(url.searchParams.get('headRef'));
    const limit = limitParam.parse(url.searchParams.get('limit') ?? undefined);
    const offset = offsetParam.parse(url.searchParams.get('offset') ?? undefined);
    return json(
      response,
      await readGitCompareCommits(
        git,
        {
          baseRef,
          headRef,
          ...(limit !== undefined ? { limit } : {}),
          ...(offset !== undefined ? { offset } : {}),
        },
        signal,
      ),
    );
  }
  throw gitError('UNKNOWN_ACTION', `不支持的分支对比操作：${action}`, 404);
}
