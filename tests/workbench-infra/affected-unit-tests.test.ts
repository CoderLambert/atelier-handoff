/**
 * @file 验证 PR 增量受影响单测筛选器的映射精度与保守全量兜底边界。
 * @implementation 覆盖纯文档跳过、单后端域精准命中、单前端特性目录命中、公共底层/未知路径/超域阈值/diff 降级全量回退以及 forceFull 强制全量模式。
 * @updated 2027-01-02T03:20:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { planAffectedUnitTests } from '../../scripts/affected-unit-tests.mjs';

const sampleBackendTests = [
  'tests/agent/team-tools.test.ts',
  'tests/git-branch/git-workbench.test.ts',
  'tests/plugins/api-studio-p0.test.ts',
  'tests/providers-gateway/codex-model-catalog.test.ts',
  'tests/sessions/message-queue.test.ts',
  'tests/terminal/terminal-manager.test.ts',
  'tests/workbench-infra/schedules.test.ts',
];

const sampleFrontendTests = [
  'frontend/src/features/chat/composer/__tests__/composer.test.ts',
  'frontend/src/features/terminal/__tests__/terminal.test.ts',
  'frontend/src/app/plugins/__tests__/host-sdk-ui.test.ts',
];

test('docs-only PR skips all 4 suites', () => {
  const plan = planAffectedUnitTests({
    changedFiles: ['README.md', 'docs/guide.md'],
    allBackendTests: sampleBackendTests,
    allFrontendTests: sampleFrontendTests,
  });
  assert.equal(plan.mode, 'affected');
  assert.equal(plan.terminalSmoke.run, false);
  assert.equal(plan.plugins.run, false);
  assert.equal(plan.frontend.mode, 'skip');
  assert.equal(plan.backend.mode, 'skip');
});

test('single backend terminal change runs terminal domain and terminal smoke only', () => {
  const plan = planAffectedUnitTests({
    changedFiles: ['server/modules/terminal/manager.ts'],
    allBackendTests: sampleBackendTests,
    allFrontendTests: sampleFrontendTests,
  });
  assert.equal(plan.terminalSmoke.run, true);
  assert.equal(plan.plugins.run, false);
  assert.equal(plan.frontend.mode, 'skip');
  assert.equal(plan.backend.mode, 'subset');
  assert.deepEqual(plan.backend.files, ['tests/terminal/terminal-manager.test.ts']);
});

test('single frontend feature change runs only matching feature unit tests', () => {
  const plan = planAffectedUnitTests({
    changedFiles: ['frontend/src/features/chat/composer/model.ts'],
    allBackendTests: sampleBackendTests,
    allFrontendTests: sampleFrontendTests,
  });
  assert.equal(plan.terminalSmoke.run, false);
  assert.equal(plan.plugins.run, false);
  assert.equal(plan.backend.mode, 'skip');
  assert.equal(plan.frontend.mode, 'subset');
  assert.deepEqual(plan.frontend.files, [
    'frontend/src/features/chat/composer/__tests__/composer.test.ts',
  ]);
});

test('global/shared trigger fails open to full for all 4 suites', () => {
  const plan = planAffectedUnitTests({
    changedFiles: ['server/db/connection.ts'],
    allBackendTests: sampleBackendTests,
    allFrontendTests: sampleFrontendTests,
  });
  assert.equal(plan.mode, 'full');
  assert.equal(plan.terminalSmoke.run, true);
  assert.equal(plan.plugins.run, true);
  assert.equal(plan.frontend.mode, 'full');
  assert.equal(plan.backend.mode, 'full');
});

test('unmapped new server module fails open to full backend suite', () => {
  const plan = planAffectedUnitTests({
    changedFiles: ['server/modules/brand-new-subsystem/index.ts'],
    allBackendTests: sampleBackendTests,
    allFrontendTests: sampleFrontendTests,
  });
  assert.equal(plan.backend.mode, 'full');
  assert.equal(plan.frontend.mode, 'skip');
});

test('degraded git diff or forceFull always runs full suite', () => {
  const degraded = planAffectedUnitTests({
    changedFiles: [],
    allBackendTests: sampleBackendTests,
    allFrontendTests: sampleFrontendTests,
    degradedToAll: true,
    degradedReason: 'merge-base missing',
  });
  assert.equal(degraded.mode, 'full');
  assert.equal(degraded.backend.mode, 'full');

  const forced = planAffectedUnitTests({
    changedFiles: ['README.md'],
    allBackendTests: sampleBackendTests,
    allFrontendTests: sampleFrontendTests,
    forceFull: true,
    forceFullReason: 'push to main',
  });
  assert.equal(forced.mode, 'full');
  assert.equal(forced.terminalSmoke.run, true);
  assert.equal(forced.backend.mode, 'full');
});
