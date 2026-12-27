/**
 * @file 管理会话计划预览面板的身份、自动预览状态与焦点回退。
 * @implementation 隔离 planRequest 生命周期与 autoPreviewPlans 去重逻辑，在打开前通知宿主收起互斥面板，关闭时恢复布局与触发元素焦点。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { activeStatuses } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type { PanelInstance, SessionPanelTarget } from '@/panel-sdk';
import { planPreviewIdentity, type OpenPlanPreview } from '@features/chat';
import { BUILTIN_PANEL_IDS } from './registry';

export interface PlanPanelRequest {
  instance: PanelInstance<typeof BUILTIN_PANEL_IDS.plan, SessionPanelTarget>;
  runId: string;
  revision: string;
  automatic: boolean;
}

export function useWorkspacePlanPanel({
  sessionId,
  snapshot,
  autoPreviewPlans,
  busyRef,
  gitBusy,
  hasOtherPanelOpen,
  pluginEnabled,
  collapsedPanel,
  expandedPanel,
  setCollapsedPanel,
  setExpandedPanel,
  onBeforeShowPlan,
}: {
  sessionId?: string;
  snapshot?: Snapshot;
  autoPreviewPlans: boolean;
  busyRef: RefObject<boolean>;
  gitBusy: boolean;
  hasOtherPanelOpen: boolean;
  pluginEnabled: (pluginId: string, projectId?: string | null) => boolean;
  collapsedPanel?: string;
  expandedPanel?: string;
  setCollapsedPanel: (value: string | undefined) => void;
  setExpandedPanel: (value: string | undefined) => void;
  onBeforeShowPlan: () => void;
}) {
  const [planRequest, setPlanRequest] = useState<PlanPanelRequest>();
  const planTrigger = useRef<HTMLElement | null>(null);
  const autoPreviewedPlan = useRef(new Map<string, string>());
  const planReturnLayout = useRef<{ collapsed?: string; expanded?: string } | null>(null);
  const planPanel = planRequest?.instance.target.sessionId === sessionId ? planRequest : undefined;
  const planProjectId = snapshot?.session.id === sessionId ? snapshot?.project?.id : undefined;

  useEffect(() => {
    if (planRequest && planRequest.instance.target.sessionId !== sessionId) {
      planTrigger.current = null;
      planReturnLayout.current = null;
      setPlanRequest(undefined);
    }
  }, [planRequest, sessionId]);

  const showPlan = useCallback(
    (target: Parameters<OpenPlanPreview>[0], trigger?: HTMLButtonElement) => {
      if (
        !pluginEnabled(BUILTIN_PANEL_IDS.plan) ||
        busyRef.current ||
        target.sessionId !== sessionId ||
        !planProjectId
      )
        return false;
      const instanceId = planPreviewIdentity(target);
      planReturnLayout.current ??= { collapsed: collapsedPanel, expanded: expandedPanel };
      onBeforeShowPlan();
      planTrigger.current =
        trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setCollapsedPanel(undefined);
      setPlanRequest({
        instance: {
          instanceId,
          panelId: BUILTIN_PANEL_IDS.plan,
          target: { scope: 'session', sessionId, projectId: planProjectId },
        },
        runId: target.runId,
        revision: target.revision,
        automatic: !trigger,
      });
      return true;
    },
    [
      busyRef,
      collapsedPanel,
      expandedPanel,
      onBeforeShowPlan,
      planProjectId,
      pluginEnabled,
      sessionId,
      setCollapsedPanel,
    ],
  );

  const reviewingRun =
    autoPreviewPlans && snapshot?.session.status === 'active'
      ? snapshot.runs.findLast(
          (run) => activeStatuses.includes(run.status) && run.livePlan?.phase === 'planning',
        )
      : undefined;
  const latestRevision = reviewingRun?.livePlan?.revisions.at(-1);
  const reviewRunId = reviewingRun?.id;
  const reviewRevision = latestRevision?.state === 'review' ? latestRevision.revision : undefined;
  const openPlanId = planPanel?.instance.instanceId;

  useEffect(() => {
    // Do not dismiss a Git, scheduling, or external companion panel to bring up a background review.
    if (!sessionId || !reviewRunId || !reviewRevision || hasOtherPanelOpen || gitBusy) return;
    const target = { sessionId, runId: reviewRunId, revision: reviewRevision };
    const id = planPreviewIdentity(target);
    if (autoPreviewedPlan.current.get(sessionId) === id) return;
    if (openPlanId === id || showPlan(target)) autoPreviewedPlan.current.set(sessionId, id);
  }, [gitBusy, hasOtherPanelOpen, openPlanId, reviewRevision, reviewRunId, sessionId, showPlan]);

  function restorePlanFocus() {
    const trigger = planTrigger.current;
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  }

  function clearPlan(restoreFocus = false) {
    if (restoreFocus) {
      setCollapsedPanel(planReturnLayout.current?.collapsed);
      setExpandedPanel(planReturnLayout.current?.expanded);
      restorePlanFocus();
    }
    setPlanRequest(undefined);
    planTrigger.current = null;
    planReturnLayout.current = null;
  }

  return {
    planPanel,
    planProjectId,
    showPlan,
    clearPlan,
    restorePlanFocus,
  };
}
