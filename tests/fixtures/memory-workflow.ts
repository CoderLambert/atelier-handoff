/**
 * @file 隔离 Skill 提炼与维护的真实库和继承目录。
 * @implementation 构造两个临时项目和可控复验来源，真实写入应用全局库与项目账本。
 * @updated 2027-01-01T02:15:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { TestContext } from 'node:test';
import { Store } from '#server/store.js';
import { ProjectExtensions } from '#server/infra/skills/extensions.js';
import { SkillInheritance } from '#server/infra/skills/inheritance.js';
import { createSkillScope } from '#server/modules/skills/index.js';
import { createSkillEvolution } from '#server/modules/memory/evolution/service.js';
import type { ExperienceView } from '#shared/memory/experience.js';

export function skillFixture(t: TestContext, both = false) {
  const base = mkdtempSync(join(tmpdir(), 'atelier-evolve-'));
  const store = new Store(join(base, 'data'));
  t.after(() => {
    store.close();
    rmSync(base, { recursive: true, force: true });
  });
  for (const id of ['p', 'q']) {
    const path = join(base, id);
    mkdirSync(path);
    store.put('projects', {
      id,
      path,
      available: true,
      name: id,
      branch: '',
      createdAt: new Date().toISOString(),
    });
  }
  const extensions = new ProjectExtensions(store);
  const inheritance = new SkillInheritance(
    store.skillInheritance,
    join(base, 'user'),
    join(base, 'builtin'),
  );
  const skills = createSkillScope({
    store,
    extensions,
    inheritance,
    nativeExecution: true,
    agents: {
      requireReady() {
        throw Error('unexpected');
      },
    },
  });
  const example = (i: number): ExperienceView['entries'][number] => ({
    id: 'item' + i,
    sessionId: 'session' + i,
    runId: 'run-' + i,
    confirmed: true,
    status: 'current',
    manager: 'npm',
    repair: 'install',
    cause: 'dependencies',
    check: 'build',
    failureId: 'fail' + i,
    repairId: 'repair' + i,
    verificationId: 'ok' + i,
    verifiedAt: Date.now() - i,
  });
  const experience: ExperienceView = {
    revision: 2,
    enabled: true,
    entries: [example(1), example(2)],
  };
  const deps = {
    store,
    skills,
    extensions,
    inheritance,
    memory: {
      experience: {
        read: async (id: string) =>
          both || id === 'p' ? experience : { ...experience, entries: [] },
      },
    },
  };
  const service = createSkillEvolution(deps);
  const read = () => service.read('p', 'en');
  const approve = async () => {
    const { snapshot, revision, proposals } = await read();
    const item = proposals[0];
    assert.ok(item);
    return {
      snapshot,
      revision,
      key: item.key,
      action: 'approve',
      confirmed: true,
      global: true,
      body: item.draft,
    } as const;
  };
  const apply = (action: Parameters<typeof service.apply>[2]) => service.apply('p', 'en', action);
  return {
    deps,
    read,
    apply,
    approve,
    experience,
    extensions,
    store,
    base,
    service,
    example,
    inheritance,
    skills,
  };
}
