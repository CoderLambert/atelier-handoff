/**
 * @file 集中挂载工单、并行分支编排（含实时日志流与协调路由）与桌面通道 HTTP 路由。
 * @implementation 将路由装配从 server/runtime/ 抽离到 server/http/ 边界，保持 server/runtime/ 零 HTTP 依赖并避免撑破 server/app.ts 行数上限。
 * @updated 2026-12-26T01:26:00-06:00
 */
import { createBranchCoordinationRoutes } from '#server/http/branch-orchestration/coordination-routes.js';
import { createBranchOrchestrationRoutes } from '#server/http/branch-orchestration/routes.js';
import { createChannelRoutes } from '#server/http/channels/routes.js';
import { createLogStreamRoutes } from '#server/http/log-streams/routes.js';
import { createTicketRoutes } from '#server/http/tickets/routes.js';
import type { RouteHandler } from './types.js';

export interface FeatureRoutesDeps {
  readonly branchOrchestration: {
    readonly logStreams: Parameters<typeof createLogStreamRoutes>[0];
    readonly service: Parameters<typeof createBranchOrchestrationRoutes>[0] &
      Parameters<typeof createBranchCoordinationRoutes>[0];
    readonly scheduler: NonNullable<
      Parameters<typeof createBranchOrchestrationRoutes>[1]
    >['scheduler'];
  };
  readonly telegram?: {
    readonly store: Parameters<typeof createChannelRoutes>[0];
    readonly routing: Parameters<typeof createChannelRoutes>[1];
    readonly approvals: Parameters<typeof createChannelRoutes>[2];
    readonly inbox: Parameters<typeof createChannelRoutes>[3];
    readonly scheduleAlerts?: Parameters<typeof createChannelRoutes>[4];
  };
  readonly tickets: {
    readonly service: Parameters<typeof createTicketRoutes>[0];
  };
}

export interface FeatureRoutes {
  readonly branchOrchestrationRoute: RouteHandler;
  readonly channelRoute?: RouteHandler;
  readonly ticketRoute: RouteHandler;
}

export function buildFeatureRoutes(
  branchOrchestration: FeatureRoutesDeps['branchOrchestration'],
  telegram: FeatureRoutesDeps['telegram'],
  tickets: FeatureRoutesDeps['tickets'],
): FeatureRoutes {
  const deps: FeatureRoutesDeps = { branchOrchestration, telegram, tickets };
  const logStreamRoute = createLogStreamRoutes(deps.branchOrchestration.logStreams);
  const coordinationRoute = createBranchCoordinationRoutes(deps.branchOrchestration.service);
  const orchestrationRoute = createBranchOrchestrationRoutes(deps.branchOrchestration.service, {
    scheduler: deps.branchOrchestration.scheduler,
  });
  const branchOrchestrationRoute: RouteHandler = (ctx) =>
    logStreamRoute(ctx) || coordinationRoute(ctx) || orchestrationRoute(ctx);

  const channelRoute = deps.telegram
    ? createChannelRoutes(
        deps.telegram.store,
        deps.telegram.routing,
        deps.telegram.approvals,
        deps.telegram.inbox,
        deps.telegram.scheduleAlerts,
      )
    : undefined;

  const ticketRoute = createTicketRoutes(deps.tickets.service);

  return {
    branchOrchestrationRoute,
    channelRoute,
    ticketRoute,
  };
}
