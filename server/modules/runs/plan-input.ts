/**
 * @file 在运行接收路径应用服务端规划模式。
 * @implementation 只改变这次新接受的桌面输入，不影响原请求回执、旧队列或后台入口。
 * @updated 2026-11-30T03:26:00+08:00
 */
import { AppError, type Session } from '../../../shared/types.js';
import type { Store } from '../../store.js';
import type { SessionMessageInput } from './message-input.js';
import {
  planVersionConflict,
  requireSessionPlan,
  storePlanMode,
  supportsSessionPlan,
} from './session-plan-mode.js';

export function preparePlanInput(
  store: Pick<Store, 'update' | 'event' | 'sideChats'>,
  session: Session,
  input: SessionMessageInput,
  explicit: boolean,
  desktopInput: boolean,
) {
  if (explicit && !desktopInput)
    throw new AppError('SESSION_COMMAND_UNAVAILABLE', '此运行时不能使用桌面规划命令。', 403);
  const checkMode = explicit || (desktopInput && supportsSessionPlan(store, session));
  const version = session.planMode?.version ?? null;
  if (explicit) requireSessionPlan(store, session);
  if (
    checkMode &&
    input.expectedPlanModeVersion !== undefined &&
    input.expectedPlanModeVersion !== version
  )
    throw planVersionConflict();
  const target = session.planMode?.pending ?? session.planMode?.mode ?? 'off';
  const livePlan = explicit || (checkMode && target === 'on');
  if (
    livePlan &&
    (input.attachmentIds.length ||
      input.contextPaths.length ||
      input.extensionSelections.length ||
      input.slashSelectionId ||
      /^\/[a-z][a-z0-9-]*(?:\s|$)/u.test(input.text) ||
      input.approvalMode ||
      input.maxSearchChargeFen !== undefined ||
      input.scheduleMeta)
  )
    throw new AppError(
      'PLAN_TEXT_ONLY',
      '规划仅接受普通文字，不支持附件、上下文、技能、斜杠命令或自动化。',
      400,
    );
  const request: SessionMessageInput = livePlan
    ? { ...input, mode: 'readonly', executionPreference: 'project-v1', purpose: 'plan-proposal' }
    : input;
  return {
    request,
    livePlan,
    validate(latest: Session) {
      if (checkMode && (latest.planMode?.version ?? null) !== version) throw planVersionConflict();
      if (livePlan) requireSessionPlan(store, latest);
    },
    accept(latest: Session) {
      if (livePlan) storePlanMode(store, latest, 'on');
      else if (checkMode && latest.planMode?.pending) storePlanMode(store, latest, target);
    },
  };
}
