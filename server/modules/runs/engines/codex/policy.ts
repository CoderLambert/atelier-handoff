/**
 * @file Codex 访问级别与 app-server 线程策略的映射和回执校验。
 * @implementation 新建和恢复使用同一原生策略。未指定时只读，不接受额外工作区可写根或隐式网络。
 * @updated 2027-01-01T19:35:00+08:00
 */
import type { CodexAccess } from '#shared/sessions/interop/codex.js';

const tiers = {
  'read-only': { approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: 'read-only' },
  auto: {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'auto_review',
    sandbox: 'workspace-write',
  },
  'full-access': {
    approvalPolicy: 'never',
    approvalsReviewer: 'user',
    sandbox: 'danger-full-access',
  },
} as const satisfies Record<CodexAccess, object>;

export function policy(access: CodexAccess = 'read-only') {
  const params = tiers[access];
  return {
    params,
    verify(result: {
      approvalPolicy: unknown;
      approvalsReviewer: string;
      sandbox: { type: string; networkAccess?: boolean; writableRoots?: string[] };
    }) {
      const { sandbox } = result;
      if (
        result.approvalPolicy !== params.approvalPolicy ||
        result.approvalsReviewer !== params.approvalsReviewer
      )
        throw new Error('unsafe_policy');
      if (access === 'full-access') {
        if (sandbox.type !== 'dangerFullAccess') throw new Error('unsafe_policy');
        return;
      }
      if (
        sandbox.type !== (access === 'auto' ? 'workspaceWrite' : 'readOnly') ||
        sandbox.networkAccess !== false ||
        sandbox.writableRoots?.length
      )
        throw new Error('unsafe_policy');
    },
  };
}
