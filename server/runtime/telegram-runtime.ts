/**
 * @file 装配桌面 Telegram HTTP 接口与持久文本派发器。
 * @implementation 保证入站、路由和移动审批共享运行时服务，并提供关停入口。
 * @updated 2026-12-02T08:15:00-06:00
 */
import { createChannelRoutes } from '../http/channels/routes.js';
import { createMobileApprovals } from '../modules/channels/mobile-approvals.js';
import { createChannelSessionRouting } from '../modules/channels/session-routing.js';
import { createTelegramInbox } from '../modules/channels/telegram/inbox.js';
import type { ScheduleTelegramAlertQueue } from '../modules/schedules/telegram-alerts.js';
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
  return {
    route: createChannelRoutes(
      store,
      routing,
      createMobileApprovals(store, permissions),
      inbox,
      scheduleAlerts,
    ),
    close: inbox.close,
  };
}
