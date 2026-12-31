/**
 * @file 在宿主中分别处理本地证据预览和单次模型复核。
 * @implementation 拒绝未确认请求、客户端提交的证据与跨域参数，传递请求断开信号。
 * @updated 2027-01-01T01:34:00+08:00
 */
import { ruleReviewDraftSchema, ruleReviewRequestSchema } from '#shared/memory/rule-review.js';
import {
  createRuleReviewer,
  createRuleCatalog,
  reviewModel,
} from '#server/modules/memory/index.js';
import { withClientDisconnect } from '../disconnect.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createReviewRoutes(
  deps: Parameters<typeof createRuleCatalog>[0] & {
    gateway: Parameters<typeof reviewModel>[0];
  },
): RouteHandler {
  const review = createRuleReviewer(createRuleCatalog(deps), () => reviewModel(deps.gateway));
  return ({ req, res, method, parts }) => {
    const projectId = parts[2];
    if (
      method !== 'POST' ||
      parts.length !== 5 ||
      parts[0] !== 'api' ||
      parts[1] !== 'projects' ||
      !projectId ||
      parts[3] !== 'memory-review'
    )
      return false;
    const operation = parts[4];
    if (operation !== 'analyze' && operation !== 'preview') return false;
    return withClientDisconnect(res, async (signal) => {
      const raw = await body(req, 32 * 1024);
      const response =
        operation === 'preview'
          ? await review.preview(projectId, ruleReviewDraftSchema.parse(raw), signal)
          : await review.analyze(projectId, ruleReviewRequestSchema.parse(raw), signal);
      signal.throwIfAborted();
      return json(res, response);
    });
  };
}
