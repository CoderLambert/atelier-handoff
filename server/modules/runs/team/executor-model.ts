/**
 * @file 解析子任务指定模型并校验它能沿父运行的已授权路由调用。
 * @implementation 继承时复用父模型；其他型号与强度须由真实目录确认，并与父路由的协议、端点和授权一致。
 * @updated 2027-01-02T00:00:00+08:00
 */
import { z } from 'zod';
import {
  AppError,
  reasoningEfforts,
  type AppConfig,
  type GatewayModelCatalog,
} from '#shared/types.js';
import { resolveEffectiveModelRoute, resolveModelTarget } from '#server/modules/providers/index.js';
import type { TeamTask } from './scheduler-types.js';

export type TeamModelCatalog = () => Promise<{
  catalog: GatewayModelCatalog;
  config: AppConfig;
  magpieOrigin?: string;
}>;

const effortSchema = z.enum(reasoningEfforts);
const unavailable = () =>
  new AppError(
    'TEAM_MODEL_UNAVAILABLE',
    '指定模型或推理强度未在父运行的兼容路由上通过可用性校验。',
    409,
  );

export async function resolveTeamExecutionModel(
  parentConfig: AppConfig,
  task: Pick<TeamTask, 'model' | 'effort'>,
  declaredModel: string | undefined,
  modelCatalog: TeamModelCatalog | undefined,
) {
  const parent = resolveModelTarget(parentConfig);
  const requested = task.model ?? declaredModel;
  const requestedEffort =
    task.effort === undefined ? undefined : effortSchema.safeParse(task.effort);
  if (requestedEffort?.success === false) throw unavailable();
  const explicitEffort = requestedEffort?.data;
  const inherited =
    !requested ||
    requested === 'inherit' ||
    requested === parentConfig.model ||
    requested === parent.upstreamModelId;
  if (inherited && (explicitEffort === undefined || explicitEffort === parentConfig.effort))
    return { target: parent, effort: parentConfig.effort };
  if (!modelCatalog) throw unavailable();

  const { catalog, config, magpieOrigin } = await modelCatalog();
  const selected = inherited ? parentConfig.model : requested;
  const route = resolveEffectiveModelRoute(config, { model: selected, magpieOrigin });
  if (!route.ok) throw unavailable();
  const { target } = route;
  if (
    target.providerKind !== parent.providerKind ||
    target.providerId !== parent.providerId ||
    target.baseUrl !== parent.baseUrl ||
    target.protocol !== parent.protocol ||
    target.authScheme !== parent.authScheme ||
    target.token !== parent.token ||
    (!inherited && target.protocol !== 'anthropic-messages')
  )
    throw unavailable();

  const discovery = target.providerId
    ? catalog.discovery.providers?.[target.providerId]
    : target.providerKind === 'magpie'
      ? catalog.discovery.magpie
      : catalog.discovery.routes;
  const entry = catalog.models.find(({ id }) => id === selected);
  if (
    !entry ||
    discovery?.status !== 'ready' ||
    entry.discoveredFrom === 'static' ||
    entry.discoveredFrom === 'models-dev' ||
    (explicitEffort !== undefined && !entry.supportedEfforts?.includes(explicitEffort))
  ) {
    throw unavailable();
  }
  return { target, effort: explicitEffort };
}
