/**
 * @file 验证普通项目智能体版本的自动委派授权。
 * @implementation 使用临时 Store 验证旧配置、只读能力边界和新版本、复制的授权隔离。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ZodError } from 'zod';
import { AgentProfiles } from '../../server/infra/agent/profiles.js';
import { ProjectExtensions } from '../../server/infra/skills/extensions.js';
import { Store } from '../../server/store.js';
import { agentConfigSchema, type AgentConfig } from '../../shared/agents.js';

const legacy: AgentConfig = {
  name: 'Audit',
  description: 'Check compatibility',
  instructions: 'Report findings.',
  mode: 'readonly',
  capabilities: ['read', 'search'],
  starters: [],
  skills: [],
  mcp: [],
};
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-delegation-'));
  const store = new Store(join(dir, 'data'));
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const { id } = store.put('projects', {
    id: randomUUID(),
    name: 'Example',
    path: dir,
    available: true,
    branch: 'main',
    createdAt: new Date().toISOString(),
  });
  return { id, profiles: new AgentProfiles(store, new ProjectExtensions(store)) };
}

test('old profiles default off; consent is pinned to the published revision, not its copy or successor', (t) => {
  const { id, profiles } = fixture(t);
  assert.equal(agentConfigSchema.parse(legacy).allowAutoDelegate, false);
  const original = profiles.create(id, legacy);
  assert.equal(original.config.allowAutoDelegate, false);
  const opted = profiles.update(id, original.id, {
    baseRevisionId: original.revisionId,
    config: { ...legacy, allowAutoDelegate: true },
  });
  assert.equal(agentConfigSchema.parse(opted.config).allowAutoDelegate, true);
  assert.equal(profiles.duplicate(id, opted.id, opted.revisionId).config.allowAutoDelegate, false);
  const next = profiles.update(id, opted.id, {
    baseRevisionId: opted.revisionId,
    config: { ...legacy, instructions: 'Changed.' },
  });
  assert.equal(next.config.allowAutoDelegate, false);
  assert.equal(profiles.revision(id, opted.revisionId).config.allowAutoDelegate, true);
  assert.equal(profiles.revision(id, original.revisionId).config.allowAutoDelegate, false);
});

test('explicit delegation accepts read or search only and rejects additional grants and dependencies', (t) => {
  const { id, profiles } = fixture(t);
  const config = { ...legacy, allowAutoDelegate: true };
  const first = profiles.create(id, { ...config, capabilities: ['read'] });
  assert.equal(first.config.allowAutoDelegate, true);
  const baseRevisionId = first.revisionId;
  for (const override of [
    { mode: 'edit' },
    { description: ' \n ' },
    { capabilities: [] },
    { allowAutoDelegate: 'true' },
    ...['write', 'command', 'browser', 'context', 'attachments', 'plan', 'artifact'].map(
      (extra) => ({ capabilities: ['read', extra] }),
    ),
    { skills: [{ id: randomUUID(), version: 1, activation: 'manual' }] },
    { mcp: [{ id: randomUUID(), version: 1, tools: ['lookup'] }] },
  ]) {
    const invalid = { ...config, ...override };
    assert.throws(() => profiles.create(id, invalid), ZodError);
    assert.throws(
      () => profiles.update(id, first.id, { baseRevisionId, config: invalid }),
      ZodError,
    );
  }
  const next = profiles.update(id, first.id, {
    baseRevisionId,
    config: { ...config, capabilities: ['search'] },
  });
  assert.equal(next.version, 2);
  assert.equal(next.config.allowAutoDelegate, true);
});
