/**
 * @file 提供会话消息和待处理队列的 HTTP 操作。
 * @implementation 校验后交由运行启动和队列用例处理，读取消息列表或返回已有操作回执。
 * @updated 2026-12-15T00:55:00-08:00
 */
import { z } from 'zod';
import { runPermissionModeInputSchema } from '#shared/run/permission-tier.js';
import { AppError, type Session } from '#shared/types.js';
import type { QueueActions } from '#server/modules/message-queue/index.js';
import type { StartRun } from '#server/modules/runs/index.js';
import type { Store } from '#server/store.js';
import { body } from '../body.js';
import { json, page } from '../response.js';
import type { RouteRequest } from '../types.js';

const insertionInput = z.strictObject({
  runId: z.string().uuid(),
  mode: z.enum(['live', 'priority']),
});
const resumeInput = z.strictObject({ reviewItemId: z.string().uuid().optional() });

export function createSessionMessageRoutes({
  store,
  createRun,
  queue,
  desktopPlan,
}: {
  store: Pick<Store, 'list'>;
  createRun: StartRun;
  queue: QueueActions;
  desktopPlan: boolean;
}) {
  return async (
    { req, res, url, parts, method }: RouteRequest,
    session: Session,
  ): Promise<boolean> => {
    const { id } = session;
    if (parts[3] === 'messages' && parts.length === 4) {
      if (method === 'GET')
        return json(
          res,
          page(
            store.list('messages').filter((m) => m.sessionId === id),
            url,
          ),
        );
      if (method === 'POST')
        return json(
          res,
          await createRun(id, await body(req), null, undefined, { desktopPlan }),
          202,
        );
    }
    if (parts[3] !== 'message-queue') return false;
    if (parts.length === 6 && parts[5] === 'insert' && method === 'POST') {
      const itemId = z.string().uuid().parse(parts[4]);
      const { runId, mode } = insertionInput.parse(await body(req));
      await queue.insert(id, itemId, runId, mode);
      return json(res, { ok: true });
    }
    if (parts.length === 5) {
      if (method === 'POST' && parts[4] === 'permission-mode') {
        const input = runPermissionModeInputSchema.parse(await body(req));
        return json(res, queue.syncPermissionMode(session, input));
      }
      if (method === 'DELETE') queue.withdraw(id, z.string().uuid().parse(parts[4]));
      else if (method === 'POST' && parts[4] === 'resume') {
        const { reviewItemId } = resumeInput.parse(await body(req));
        await queue.resume(session, reviewItemId);
      } else throw new AppError('NOT_FOUND', '接口不存在。', 404);
      return json(res, { ok: true });
    }
    return false;
  };
}
