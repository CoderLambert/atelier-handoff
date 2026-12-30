/**
 * @file 提供 Git 标签管理（tags、tag-create、tag-delete）与扩展提交图历史（graph-history）的薄 HTTP 路由处理函数。
 * @implementation 沿用 server/http/git/compare.ts 的参数校验与 json 响应约定，统一经由 #server/modules/git/index.js 调用领域函数。
 * @updated 2026-12-29T21:40:00-06:00
 */
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { gitPath, gitSafeRef } from '#shared/git/git-workbench.js';
import {
  createGitTag,
  deleteGitTag,
  gitError,
  listGitTags,
  readGitGraphHistory,
  type LocalGit,
} from '#server/modules/git/index.js';
import { json } from '../response.js';

const limitParam = z.coerce.number().int().min(1).max(200).optional();
const offsetParam = z.coerce.number().int().min(0).max(100_000).optional();
const pickaxeParam = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => !value.includes('\0'), 'Pickaxe search must not contain NUL bytes');

const tagCreateBodySchema = z.strictObject({
  name: z.string().min(1).max(240),
  target: gitSafeRef.optional(),
  message: z.string().max(4000).optional(),
});

const tagDeleteBodySchema = z.strictObject({
  name: z.string().min(1).max(240),
});

export async function readGitTagsRoute(
  git: LocalGit,
  action: string,
  url: URL,
  response: ServerResponse,
  signal?: AbortSignal,
): Promise<true> {
  if (action === 'tags') {
    return json(response, await listGitTags(git, signal));
  }
  if (action === 'graph-history') {
    const oid = gitSafeRef.parse(url.searchParams.get('oid'));
    const offset = offsetParam.parse(url.searchParams.get('offset') ?? undefined);
    const limit = limitParam.parse(url.searchParams.get('limit') ?? undefined);
    const firstParent = url.searchParams.get('firstParent') === 'true';
    const rawPickaxe = url.searchParams.get('pickaxe');
    const pickaxe =
      rawPickaxe && rawPickaxe.length > 0 ? pickaxeParam.parse(rawPickaxe) : undefined;
    const rawPath = url.searchParams.get('path');
    const path = rawPath ? gitPath.parse(rawPath) : undefined;
    const query = url.searchParams.get('query')?.trim() || undefined;
    const author = url.searchParams.get('author')?.trim() || undefined;
    const since = url.searchParams.get('since')?.trim() || undefined;
    return json(
      response,
      await readGitGraphHistory(
        git,
        {
          oid,
          ...(offset !== undefined ? { offset } : {}),
          ...(limit !== undefined ? { limit } : {}),
          ...(firstParent ? { firstParent: true } : {}),
          ...(pickaxe ? { pickaxe } : {}),
          ...(path ? { path } : {}),
          ...(query ? { query } : {}),
          ...(author ? { author } : {}),
          ...(since ? { since } : {}),
        },
        signal,
      ),
    );
  }
  throw gitError('UNKNOWN_ACTION', `不支持的标签或提交图操作：${action}`, 404);
}

export async function writeGitTagRoute(
  git: LocalGit,
  action: string,
  body: unknown,
  response: ServerResponse,
): Promise<true> {
  if (action === 'tag-create') {
    const input = tagCreateBodySchema.parse(body);
    return json(response, await createGitTag(git, input), 201);
  }
  if (action === 'tag-delete') {
    const input = tagDeleteBodySchema.parse(body);
    return json(response, await deleteGitTag(git, input.name));
  }
  throw gitError('UNKNOWN_ACTION', `不支持的标签写操作：${action}`, 404);
}
