/**
 * @file 暴露桌面会话命令、上下文压缩及方案评审动作。
 * @implementation 提供 `/compact` 原生上下文压缩（直接续接活跃 SDK 或基于已完成锚点原生分支恢复）、版本化规划模式切换、修订读取及评审决定。
 * @updated 2026-12-05T02:12:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  compactSessionInputSchema,
  planDecisionSchema,
  planModeInputSchema,
} from '#shared/sessions/session-commands.js';
import { AppError, type Session } from '#shared/types.js';
import type { StartRun } from '#server/modules/runs/index.js';
import {
  decideLivePlan,
  livePlanRevision,
  livePlanTitle,
  stalePlan,
} from '#server/modules/runs/index.js';
import { sessionMessageInput } from '#server/modules/runs/index.js';
import { changeSessionPlanMode, requireSessionPlan } from '#server/modules/runs/index.js';
import { findLatestCompletedForkAnchor } from '#server/infra/agent/sdk-resume.js';
import type { Store } from '#server/store.js';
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
  desktopPlan = true,
}: {
  store: Store;
  createRun: StartRun;
  desktopPlan?: boolean;
}) {
  return async ({ req, res, parts, method }: RouteRequest, session: Session): Promise<boolean> => {
    if (parts[4] === 'compact' && parts.length === 5 && method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      const input = compactSessionInputSchema.parse(await body(req));
      const snapshot = store.sessionSnapshots.read(session.id);
      const directResumable = Boolean(session.sdkSessionId && session.sdkConfigKey);
      const recoverable = directResumable ? undefined : findLatestCompletedForkAnchor(snapshot);
      if (!directResumable && !recoverable)
        throw new AppError('COMPACT_UNAVAILABLE', '当前会话还没有可压缩的原生上下文。', 409);
      const lastRun =
        recoverable?.run ??
        snapshot.runs.findLast((item) => item.status === 'completed') ??
        snapshot.runs.at(-1);
      const text = input.focus ? `/compact ${input.focus}` : '/compact';
      return json(
        res,
        await createRun(
          session.id,
          {
            text,
            purpose: 'compact',
            mode: lastRun?.mode ?? session.sdkMode ?? 'edit',
            executionPreference:
              lastRun?.executor ?? session.draft.executionPreference ?? 'project-v1',
            model: session.draft.model ?? lastRun?.config.model,
            effort: session.draft.effort ?? lastRun?.config.effort,
            idempotencyKey: input.idempotencyKey ?? randomUUID(),
          },
          null,
          undefined,
          { command: { kind: 'compact' }, desktopPlan },
        ),
        202,
      );
    }
    if (!desktopPlan || parts[4] !== 'plan') return false;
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
        ...(session.draft.executionPreference === 'native-v1' && !session.agentRevisionId
          ? { executionPreference: 'native-v1' as const }
          : {}),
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
