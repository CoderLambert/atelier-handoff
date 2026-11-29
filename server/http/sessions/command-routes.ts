/**
 * @file 暴露桌面会话命令及方案评审动作。
 * @implementation 提供版本化模式切换、修订读取及评审决定，同轮评审与旧版提案使用各自的事务。
 * @updated 2026-11-30T04:01:45+08:00
 */
import { z } from 'zod';
import { planDecisionSchema, planModeInputSchema } from '../../../shared/session-commands.js';
import { AppError, type Session } from '../../../shared/types.js';
import type { StartRun } from '../../modules/runs/create-run.js';
import {
  decideLivePlan,
  livePlanRevision,
  livePlanTitle,
  stalePlan,
} from '../../modules/runs/live-plan-review.js';
import { sessionMessageInput } from '../../modules/runs/message-input.js';
import { changeSessionPlanMode, requireSessionPlan } from '../../modules/runs/session-plan-mode.js';
import type { Store } from '../../store.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteRequest } from '../types.js';

const planStart = sessionMessageInput
  .pick({
    text: true,
    model: true,
    effort: true,
    idempotencyKey: true,
    expectedPlanModeVersion: true,
  })
  .strict();

export function createSessionCommandRoutes({
  store,
  createRun,
}: {
  store: Store;
  createRun: StartRun;
}) {
  return async ({ req, res, parts, method }: RouteRequest, session: Session): Promise<boolean> => {
    if (parts[4] !== 'plan') return false;
    res.setHeader('Cache-Control', 'no-store');
    if (method === 'GET' && parts.length === 8 && parts[6] === 'revisions') {
      requireSessionPlan(store, session, false);
      const run = store.get('runs', z.uuid().parse(parts[5]));
      const revision = z.uuid().parse(parts[7]);
      if (run.sessionId !== session.id) throw new AppError('NOT_FOUND', '方案不存在。', 404);
      if (run.livePlan) return json(res, livePlanRevision(store, session.id, run, revision));
      const { proposal } = run;
      if (run.purpose !== 'plan-proposal' || !proposal || proposal.revision !== revision)
        throw new AppError('NOT_FOUND', '方案不存在。', 404);
      return json(res, {
        revision,
        title: livePlanTitle(proposal.text) ?? proposal.text.split(/\r?\n/u, 1)[0],
        state: proposal.state === 'cancelled' ? 'dismissed' : proposal.state,
        createdAt: run.createdAt,
        text: proposal.text,
      });
    }
    if (method !== 'POST') return false;
    requireSessionPlan(store, session);
    if (parts.length === 6 && parts[5] === 'mode') {
      const input = planModeInputSchema.parse(await body(req));
      return json(res, { planMode: changeSessionPlanMode(store, session.id, input) ?? null });
    }
    if (parts.length === 5) {
      const input = planStart.parse(await body(req));
      return json(
        res,
        await createRun(
          session.id,
          { ...input, purpose: 'plan-proposal', mode: 'readonly' },
          null,
          undefined,
          { command: { kind: 'plan' }, desktopPlan: true },
        ),
        202,
      );
    }
    if (parts.length !== 6) return false;
    const id = z.uuid().parse(parts[5]);
    const decision = planDecisionSchema.parse(await body(req));
    const current = store.get('runs', id);
    if (current.sessionId !== session.id || current.purpose !== 'plan-proposal')
      throw new AppError('NOT_FOUND', '方案不存在。', 404);
    if (current.livePlan) {
      if (decision.action === 'cancel') throw stalePlan();
      decideLivePlan(store, session.id, id, decision);
      return json(res, { ok: true });
    }
    if (decision.action === 'revise') throw stalePlan();
    function readProposal() {
      requireSessionPlan(store, store.get('sessions', session.id));
      const run = store.get('runs', id);
      if (run.sessionId !== session.id || run.purpose !== 'plan-proposal')
        throw new AppError('NOT_FOUND', '方案不存在。', 404);
      const { proposal } = run;
      if (!proposal || proposal.revision !== decision.revision || run.status !== 'completed')
        throw stalePlan();
      return { run, proposal };
    }
    const { run, proposal } = readProposal();
    if (decision.action === 'cancel' || decision.action === 'dismiss') {
      store.transaction(() => {
        const { proposal: latest } = readProposal();
        if (latest.state === 'cancelled') return;
        if (latest.state !== 'review') throw stalePlan();
        store.update('runs', id, { proposal: { ...latest, state: 'cancelled' } });
        store.event(id, session.id, 'plan.proposal_changed', {
          revision: latest.revision,
          state: 'cancelled',
        });
      });
      return json(res, { ok: true });
    }
    if (proposal.state === 'cancelled') throw stalePlan();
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
              throw stalePlan();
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
