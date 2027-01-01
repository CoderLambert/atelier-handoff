/**
 * @file 验证子任务模型目录的真实性和与父运行的兼容性。
 * @implementation 覆盖继承、明确选择、模型目录状态、推理强度和跨网关拒绝。
 * @updated 2027-01-02T14:30:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveTeamExecutionModel,
  type TeamModelCatalog,
} from '#server/modules/runs/team/executor-model.js';
import { AppError, type AppConfig } from '#shared/types.js';

const config: AppConfig = {
  gateway: 'http://127.0.0.1:9991',
  model: 'parent-model',
  effort: 'medium',
  timeoutMs: 10000,
  maxTurns: 4,
};
const catalog: Awaited<ReturnType<TeamModelCatalog>>['catalog'] = {
  defaultModel: config.model,
  routesAvailable: true,
  models: [
    { id: config.model, supportedEfforts: ['medium', 'high'] },
    { id: 'child-model', supportedEfforts: ['high'] },
  ],
  discovery: {
    routes: { status: 'ready', modelCount: 2 },
    codex: { status: 'skipped', modelCount: 0 },
  },
};
const unavailable = (error: unknown) =>
  error instanceof AppError && error.code === 'TEAM_MODEL_UNAVAILABLE';

test('child model inherits without discovery and can select a discovered model or reasoning effort on the same route', async () => {
  const inherited = await resolveTeamExecutionModel(config, {}, 'inherit', async () => {
    throw new Error('unexpected discovery');
  });
  assert.equal(inherited.target.upstreamModelId, config.model);
  assert.equal(inherited.effort, 'medium');
  const discovery = async () => ({ config, catalog });
  const selected = await resolveTeamExecutionModel(
    config,
    { model: 'child-model', effort: 'high' },
    undefined,
    discovery,
  );
  assert.equal(selected.target.upstreamModelId, 'child-model');
  assert.equal(selected.effort, 'high');
  const roleModel = await resolveTeamExecutionModel(config, {}, 'child-model', discovery);
  assert.equal(roleModel.target.upstreamModelId, 'child-model');
  assert.equal(roleModel.effort, undefined);
  const effortOnly = await resolveTeamExecutionModel(
    config,
    { effort: 'high' },
    undefined,
    discovery,
  );
  assert.equal(effortOnly.target.upstreamModelId, config.model);
  assert.equal(effortOnly.effort, 'high');
});

test('child model rejects unverified models, unsupported effort and a different gateway', async () => {
  const discovery = async () => ({ config, catalog });
  const requested = { model: 'child-model' };
  await assert.rejects(
    resolveTeamExecutionModel(config, requested, undefined, undefined),
    unavailable,
  );
  await assert.rejects(
    resolveTeamExecutionModel(config, { model: 'unknown' }, undefined, discovery),
    unavailable,
  );
  await assert.rejects(
    resolveTeamExecutionModel(config, { ...requested, effort: 'medium' }, undefined, discovery),
    unavailable,
  );
  await assert.rejects(
    resolveTeamExecutionModel(config, { ...requested, effort: 'invented' }, undefined, discovery),
    unavailable,
  );
  await assert.rejects(
    resolveTeamExecutionModel(config, requested, undefined, async () => ({
      config: { ...config, gateway: 'http://127.0.0.1:9992' },
      catalog,
    })),
    unavailable,
  );
  await assert.rejects(
    resolveTeamExecutionModel(config, requested, undefined, async () => ({
      config,
      catalog: {
        ...catalog,
        discovery: { ...catalog.discovery, routes: { status: 'stale', modelCount: 2 } },
      },
    })),
    unavailable,
  );
  await assert.rejects(
    resolveTeamExecutionModel(config, requested, undefined, async () => ({
      config,
      catalog: { ...catalog, models: [{ id: 'child-model', discoveredFrom: 'static' }] },
    })),
    unavailable,
  );
});
