/**
 * @file 声明无工作区运行的工具策略。
 * @implementation 从 schema 推导策略类型并隔离纯文本与跨项目只读能力，为旧记录提供兼容投影。
 * @updated 2026-11-30T18:22:00+08:00
 */
import { z } from 'zod';

export const workspaceFreeToolPolicySchema = z.enum(['text_only', 'cross_project_readonly']);
export type WorkspaceFreeToolPolicy = z.infer<typeof workspaceFreeToolPolicySchema>;

export function workspaceFreeToolPolicy(run: {
  workspaceFreeToolPolicy?: WorkspaceFreeToolPolicy;
  channelRouteRevision?: string;
}): WorkspaceFreeToolPolicy {
  return (
    run.workspaceFreeToolPolicy ??
    (run.channelRouteRevision ? 'text_only' : 'cross_project_readonly')
  );
}
