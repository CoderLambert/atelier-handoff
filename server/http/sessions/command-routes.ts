/**
 * @file 暴露桌面会话命令及方案评审动作。
 * @implementation 复用普通运行的执行槽、幂等回执和事务，旁问不进入消息队列。
 * @updated 2026-11-29T17:18:00+08:00
 */
import { z } from 'zod';
import { channelAssistantProjectId } from '../../../shared/channels.js';
import {
  planDecisionSchema,
  sideQuestionSchema,
  type SideAnswer,
} from '../../../shared/session-commands.js';
import { AppError, type Session } from '../../../shared/types.js';
import type { StartRun } from '../../modules/runs/create-run.js';
import { sessionMessageInput } from '../../modules/runs/message-input.js';
import type { Store } from '../../store.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteRequest } from '../types.js';

const planStart = sessionMessageInput
  .pick({ text: true, model: true, effort: true, idempotencyKey: true })
  .strict();

export function createSessionCommandRoutes({
  store,
  createRun,
  ask,
}: {
  store: Pick<Store, 'get' | 'update' | 'transaction' | 'event' | 'sessionSnapshots'>;
  createRun: StartRun;
  ask(session: Session, question: string, signal: AbortSignal): Promise<SideAnswer>;
}) {
  return async ({ req, res, parts, method }: RouteRequest, session: Session): Promise<boolean> => {
    if (method !== 'POST') return false;
    if (session.projectId === channelAssistantProjectId || session.status !== 'active')
      throw new AppError('SESSION_COMMAND_UNAVAILABLE', '此会话不能使用桌面命令。', 403);
    res.setHeader('Cache-Control', 'no-store');
    if (parts.length === 5 && parts[4] === 'btw') {
      const { question } = sideQuestionSchema.parse(await body(req));
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      if (res.destroyed) cancel();
      try {
        const answer = await ask(session, question, controller.signal);
        return res.destroyed ? true : json(res, answer);
      } catch (error) {
        if (res.destroyed) return true;
        throw error;
      } finally {
        res.off('close', cancel);
      }
    }
    if (parts.length === 5 && parts[4] === 'plan') {
      const input = planStart.parse(await body(req));
      return json(
        res,
        await createRun(
          session.id,
          { ...input, purpose: 'plan-proposal', mode: 'readonly' },
          null,
          undefined,
          { command: { kind: 'plan' } },
        ),
        202,
      );
    }
    if (parts.length !== 6 || parts[4] !== 'plan') return false;
    const id = z.uuid().parse(parts[5]);
    const decision = planDecisionSchema.parse(await body(req));
    function readProposal() {
      const run = store.get('runs', id);
      if (run.sessionId !== session.id || run.purpose !== 'plan-proposal')
        throw new AppError('NOT_FOUND', '方案不存在。', 404);
      const { proposal } = run;
      if (!proposal || proposal.revision !== decision.revision || run.status !== 'completed')
        throw stale();
      return { run, proposal };
    }
    function stale() {
      return new AppError('PLAN_STALE', '方案已变化，请刷新或重新规划。', 409);
    }
    const { run, proposal } = readProposal();
    if (decision.action === 'cancel') {
      store.transaction(() => {
        const { proposal: latest } = readProposal();
        if (latest.state === 'cancelled') return;
        if (latest.state !== 'review') throw stale();
        store.update('runs', id, { proposal: { ...latest, state: 'cancelled' } });
        store.event(id, session.id, 'plan.proposal_changed', {
          revision: latest.revision,
          state: 'cancelled',
        });
      });
      return json(res, { ok: true });
    }
    if (proposal.state === 'cancelled') throw stale();
    const result = await createRun(
      session.id,
      {
        text: `Implement the user-approved plan below. Follow the normal tool permissions and verify the current work before making changes.\n\n${proposal.text}`,
        mode: 'edit',
        model: run.config.model,
        effort: run.config.effort,
        idempotencyKey: proposal.revision,
      },
      null,
      undefined,
      {
        command: {
          kind: 'implement-plan',
          accept(path) {
            const { run: current, proposal: latest } = readProposal();
            const snapshot = store.sessionSnapshots.read(session.id);
            if (
              latest.state !== 'review' ||
              current.workspacePath !== path ||
              snapshot.runs.at(-1)?.id !== id ||
              snapshot.session.agentRevisionId !== current.agent?.revisionId
            )
              throw stale();
            store.update('runs', id, { proposal: { ...latest, state: 'approved' } });
            store.event(id, session.id, 'plan.proposal_changed', {
              revision: latest.revision,
              state: 'approved',
            });
          },
        },
      },
    );
    return json(res, result, 202);
  };
}
