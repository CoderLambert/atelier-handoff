/**
 * @file 受影响 E2E 测试筛选器（planner / dep-graph / 路径转义）单元测试。
 * @implementation 覆盖纯文档/L1 跳过、后端/插件双形态路由、三域桶 + ENTRY_CODE 全文正则 + 多跳 BFS 反向闭包、删除/重命名边界、公共底座与未知路径兜底及浅克隆降级全量。
 * @updated 2026-12-30T23:59:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  expandReverseClosure,
  extractImportSpecifiers,
  resolveSpecifierToScopeUnit,
  type AvailableE2ETests,
  type ScopeUnit,
} from '../scripts/e2e/affected-selector/dep-graph.mjs';
import {
  escapePlaywrightPathFilter,
  planAffectedE2E,
} from '../scripts/e2e/affected-selector/planner.mjs';

const AVAILABLE_TESTS: AvailableE2ETests = {
  component: [
    'frontend/src/app/quick-actions/quick-action-launcher.browser.test.ts',
    'frontend/src/features/chat/editor/editor.browser.test.ts',
    'frontend/src/features/chat/messages/markdown-copy.browser.test.ts',
    'frontend/src/features/git/files/quick-commit.browser.test.ts',
    'frontend/src/features/git/history/branch-sidebar-merge.browser.test.ts',
    'frontend/src/features/git/multi-commit/model-picker.browser.test.ts',
    'frontend/src/features/inspector/settings/plugins/plugin-settings.browser.test.ts',
    'frontend/src/features/terminal/terminal-client.browser.test.ts',
  ],
  web: [
    'tests/e2e/specs/host/workspace-theme-persistence.e2e.ts',
    'tests/e2e/specs/plugins/api-studio/outbound-secret-redaction.e2e.ts',
    'tests/e2e/specs/plugins/code-explorer-ide-markdown.e2e.ts',
    'tests/e2e/specs/plugins/project-memory/memory-entry-persistence.e2e.ts',
  ],
  desktop: ['tests/e2e/specs/desktop/native-directory-authorization.e2e.ts'],
};

const REVERSE_DEPS = new Map<ScopeUnit, Set<ScopeUnit>>([
  ['feature:shortcuts', new Set<ScopeUnit>(['app:quick-actions'])],
  ['query:git', new Set<ScopeUnit>(['feature:git'])],
  ['app:plugins', new Set<ScopeUnit>(['feature:inspector'])],
  ['feature:chain-a', new Set<ScopeUnit>(['feature:chain-b'])],
  ['feature:chain-b', new Set<ScopeUnit>(['feature:terminal'])],
]);

test('1. pure docs, markdown, openspec, and scripts/checks skip both L2 and L3', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: [
      'README.md',
      'docs/guides/local-e2e-runner.md',
      'openspec/changes/foo/proposal.md',
      'scripts/checks/architecture.mts',
      '.github/workflows/dependency-checks.yml',
    ],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });

  assert.equal(plan.l2.mode, 'none');
  assert.deepEqual(plan.l2.files, []);
  assert.equal(plan.l3.mode, 'none');
  assert.deepEqual(plan.l3.files, []);
  assert.equal(plan.l4.mode, 'none');
});

test('2. pure L1 unit test edits skip L2 and L3', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: [
      'frontend/src/features/chat/foo.test.ts',
      'frontend/src/features/git/bar.spec.tsx',
      'server/modules/git/service.test.ts',
      'tests/select-affected-tests.test.ts',
    ],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });

  assert.equal(plan.l2.mode, 'none');
  assert.equal(plan.l3.mode, 'none');
  assert.equal(plan.l4.mode, 'none');
});

test('3. pure server runtime changes skip L2 and run full L3 web suite', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['server/modules/git/git-reader.ts'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });

  assert.equal(plan.l2.mode, 'none');
  assert.equal(plan.l3.mode, 'all');
  assert.equal(plan.l3.files.length, AVAILABLE_TESTS.web.length);
  assert.equal(plan.l4.mode, 'none');
});

test('4. single feature domain change runs only matching feature L2 subset', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/git/files/quick-commit-bar.tsx'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });

  assert.equal(plan.l2.mode, 'subset');
  assert.deepEqual(plan.l2.files, [
    'frontend/src/features/git/files/quick-commit.browser.test.ts',
    'frontend/src/features/git/history/branch-sidebar-merge.browser.test.ts',
    'frontend/src/features/git/multi-commit/model-picker.browser.test.ts',
  ]);
  assert.equal(plan.l3.mode, 'none');
});

test('5. cross-bucket transitive closure and ENTRY_CODE template imports resolve accurately', () => {
  const entryCodeSample = `
    const ENTRY = \`
      import { ShortcutHost } from '@features/shortcuts/host';
      import { PluginHost } from '@/app/plugins';
      import { useGitStatus } from '@/use-query/git/status';
    \`;
  `;
  const specifiers = extractImportSpecifiers(entryCodeSample);
  assert.ok(specifiers.includes('@features/shortcuts/host'));
  assert.ok(specifiers.includes('@/app/plugins'));
  assert.ok(specifiers.includes('@/use-query/git/status'));

  const knownAppAreas = new Set(['plugins', 'quick-actions', 'workspace']);
  assert.equal(
    resolveSpecifierToScopeUnit(
      'frontend/src/features/inspector/settings/plugins/plugin-settings.browser.test.ts',
      '@/app/plugins',
      knownAppAreas,
    ),
    'app:plugins',
  );
  assert.equal(
    resolveSpecifierToScopeUnit(
      'frontend/src/app/quick-actions/quick-action-launcher.browser.test.ts',
      '@features/shortcuts/host',
      knownAppAreas,
    ),
    'feature:shortcuts',
  );

  // shortcuts -> app:quick-actions
  const shortcutsPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/shortcuts/keymap.ts'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(shortcutsPlan.l2.mode, 'subset');
  assert.deepEqual(shortcutsPlan.l2.files, [
    'frontend/src/app/quick-actions/quick-action-launcher.browser.test.ts',
  ]);

  // use-query/git -> feature:git
  const queryPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/use-query/git/branches.ts'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(queryPlan.l2.mode, 'subset');
  assert.equal(queryPlan.l2.files.length, 3);

  // Multi-hop BFS: chain-a -> chain-b -> terminal
  const closure = expandReverseClosure(['feature:chain-a'], REVERSE_DEPS);
  assert.ok(closure.has('feature:chain-b'));
  assert.ok(closure.has('feature:terminal'));
  const multiHopPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/chain-a/index.ts'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(multiHopPlan.l2.mode, 'subset');
  assert.deepEqual(multiHopPlan.l2.files, [
    'frontend/src/features/terminal/terminal-client.browser.test.ts',
  ]);
});

test('6. app/plugins changes trigger reverse-dependent inspector L2 and host + plugin L3 specs', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/app/plugins/plugin-slot-host.tsx'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });

  assert.equal(plan.l2.mode, 'subset');
  assert.deepEqual(plan.l2.files, [
    'frontend/src/features/inspector/settings/plugins/plugin-settings.browser.test.ts',
  ]);
  assert.equal(plan.l3.mode, 'subset');
  assert.deepEqual(plan.l3.files, AVAILABLE_TESTS.web);
});

test('7. dual-shape plugin spec matching handles nested dir, flat prefix, and fallback to all', () => {
  const apiStudioPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['examples/plugins/api-studio/src/client/index.tsx'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(apiStudioPlan.l2.mode, 'none');
  assert.equal(apiStudioPlan.l3.mode, 'subset');
  assert.deepEqual(apiStudioPlan.l3.files, [
    'tests/e2e/specs/plugins/api-studio/outbound-secret-redaction.e2e.ts',
  ]);

  const codeExplorerPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['examples/plugins/code-explorer-ide/src/client/markdown.tsx'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(codeExplorerPlan.l3.mode, 'subset');
  assert.deepEqual(codeExplorerPlan.l3.files, [
    'tests/e2e/specs/plugins/code-explorer-ide-markdown.e2e.ts',
  ]);

  const todoKanbanPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['examples/plugins/todo-kanban/src/index.tsx'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(todoKanbanPlan.l3.mode, 'all');
  assert.equal(todoKanbanPlan.l3.files.length, AVAILABLE_TESTS.web.length);
});

test('8. deleted source files (D status) still trigger affected suites', () => {
  const deletedComponentPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/components/deprecated-modal.tsx'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(deletedComponentPlan.l2.mode, 'all');
  assert.equal(deletedComponentPlan.l3.mode, 'all');

  const deletedFeatureFilePlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/chat/legacy-helper.ts'],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });
  assert.equal(deletedFeatureFilePlan.l2.mode, 'subset');
  assert.deepEqual(deletedFeatureFilePlan.l2.files, [
    'frontend/src/features/chat/editor/editor.browser.test.ts',
    'frontend/src/features/chat/messages/markdown-copy.browser.test.ts',
  ]);
});

test('9. deleted or renamed test files are filtered out against disk availableTests', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: [
      'frontend/src/features/chat/removed.browser.test.ts',
      'tests/e2e/specs/plugins/removed-plugin.e2e.ts',
    ],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
  });

  assert.equal(plan.l2.mode, 'none');
  assert.deepEqual(plan.l2.files, []);
  assert.equal(plan.l3.mode, 'none');
  assert.deepEqual(plan.l3.files, []);
});

test('10. global foundations, E2E control plane, and unclassified paths conservatively upgrade to all', () => {
  for (const file of [
    'shared/types.ts',
    'frontend/src/components/ui/button.tsx',
    'tests/e2e/fixtures.ts',
    'unknown-root-script.mjs',
  ]) {
    const plan = planAffectedE2E({
      base: 'origin/main',
      changedFiles: [file],
      availableTests: AVAILABLE_TESTS,
      reverseDeps: REVERSE_DEPS,
    });
    assert.equal(plan.l2.mode, 'all', `expected L2 all for ${file}`);
    assert.equal(plan.l3.mode, 'all', `expected L3 all for ${file}`);
  }
});

test('11. unreachable git base degrades safely to full L2 and L3 with explicit reason', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: [],
    availableTests: AVAILABLE_TESTS,
    reverseDeps: REVERSE_DEPS,
    degradedToAll: true,
    degradeReason: 'Base ref "origin/main" unreachable in shallow clone.',
  });

  assert.equal(plan.degradedToAll, true);
  assert.equal(plan.l2.mode, 'all');
  assert.equal(plan.l3.mode, 'all');
  assert.match(plan.l2.reasons[0] ?? '', /unreachable/i);

  const filter = escapePlaywrightPathFilter(
    'frontend/src/features/git/files/quick-commit.browser.test.ts',
  );
  const regex = new RegExp(filter);
  assert.equal(
    regex.test('/home/user/repo/frontend/src/features/git/files/quick-commit.browser.test.ts'),
    true,
  );
  assert.equal(
    regex.test('/home/user/repo/frontend/src/features/other/quick-commit.browser.test.ts'),
    false,
  );
});
