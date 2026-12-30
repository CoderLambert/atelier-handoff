/**
 * @file 提供分支对比 AI 预审的薄 HTTP 路由处理函数。
 * @implementation 校验请求体并经由 #server/modules/git/index.js 委托 buildComparePreReview 生成检查清单与上下文。
 * @updated 2026-12-29T21:35:00-06:00
 */
import type { ServerResponse } from 'node:http';
import {
  buildComparePreReview,
  compareAiReviewRequest,
  type LocalGit,
} from '#server/modules/git/index.js';
import { json } from '../response.js';

export async function postCompareAiReviewRoute(
  git: LocalGit,
  body: unknown,
  response: ServerResponse,
  signal?: AbortSignal,
): Promise<true> {
  const input = compareAiReviewRequest.parse(body);
  return json(response, await buildComparePreReview(git, input, signal));
}
