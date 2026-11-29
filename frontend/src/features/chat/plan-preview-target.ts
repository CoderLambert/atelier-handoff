/**
 * @file 声明只读方案预览的固定身份。
 * @implementation 工作区只持有作用域和修订标识，不保留 Markdown 或评审状态。
 * @updated 2026-11-30T03:28:00+08:00
 */
export interface PlanPreviewTarget {
  sessionId: string;
  runId: string;
  revision: string;
}

export type OpenPlanPreview = (target: PlanPreviewTarget, trigger: HTMLButtonElement) => void;

export function planPreviewIdentity(target: PlanPreviewTarget) {
  return JSON.stringify([target.sessionId, target.runId, target.revision]);
}
