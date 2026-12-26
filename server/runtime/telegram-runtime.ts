/**
 * @file 装配桌面 Telegram HTTP 接口与持久文本派发器。
 * @implementation 保证入站、路由和移动审批共享运行时服务，并提供关停入口。
 * @updated 2026-12-26T01:26:00-06:00
 */
import { createMobileApprovals } from '#server/modules/channels/index.js';
import { createChannelSessionRouting } from '#server/modules/channels/index.js';
import { createTelegramInbox } from '#server/modules/channels/index.js';
import type { ScheduleTelegramAlertQueue } from '#server/modules/schedules/index.js';
import type { PermissionService } from '../infra/agent/permissions.js';

export function createTelegramRuntime(
  store: Parameters<typeof createChannelSessionRouting>[0],
  lifecycle: Parameters<typeof createChannelSessionRouting>[1],
  createRun: Parameters<typeof createChannelSessionRouting>[2],
  nativeExecution: boolean,
  agents: Parameters<typeof createChannelSessionRouting>[3]['agents'],
  {
    desktopPaired,
    runControls,
    permissions,
    scheduleAlerts,
  }: {
    desktopPaired: boolean;
    runControls: { stop: Parameters<typeof createChannelSessionRouting>[3]['stopRun'] };
    permissions: PermissionService;
    scheduleAlerts?: ScheduleTelegramAlertQueue;
  },
) {
  if (!desktopPaired) return undefined;
  const routing = createChannelSessionRouting(store, lifecycle, createRun, {
    nativeExecution,
    agents,
    stopRun: runControls.stop,
  });
  const inbox = createTelegramInbox(store, routing);
  const approvals = createMobileApprovals(store, permissions);
  return {
    store,
    routing,
    approvals,
    inbox,
    scheduleAlerts,
    close: inbox.close,
  };
}
