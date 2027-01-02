/**
 * @file 受影响 E2E 测试筛选器（planner / 文件级运行时依赖图 / 路径转义）单元测试。
 * @implementation 覆盖纯文档/L1 跳过、后端/桌面端/插件双形态路由、文件级反向 BFS 闭包、ENTRY_CODE 模板解析、import type 编译期隔离防 SCC 坍缩、删除/重命名边界、底座兜底及真实仓库图谱冒烟。
 * @updated 2026-12-31T03:28:00+08:00
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildFrontendDependencyGraph,
  discoverAvailableTests,
  expandReverseClosure,
  extractRuntimeImportSpecifiers,
  isPureTypeImportClause,
  resolveFrontendImportPath,
  type AvailableE2ETests,
  type FrontendDependencyGraph,
} from '../../scripts/e2e/affected-selector/dep-graph.mjs';
import {
  escapePlaywrightPathFilter,
  planAffectedE2E,
} from '../../scripts/e2e/affected-selector/planner.mjs';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');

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
    'frontend/src/features/tickets/tickets-board.browser.test.ts',
  ],
  web: [
    'tests/e2e/specs/host/workspace-theme-persistence.e2e.ts',
    'tests/e2e/specs/plugins/api-studio/outbound-secret-redaction.e2e.ts',
    'tests/e2e/specs/plugins/code-explorer-ide-markdown.e2e.ts',
    'tests/e2e/specs/plugins/project-memory/memory-entry-persistence.e2e.ts',
  ],
  desktop: ['tests/e2e/specs/desktop/native-directory-authorization.e2e.ts'],
};

const KNOWN_FILES = new Set<string>([
  ...AVAILABLE_TESTS.component,
  'frontend/src/app/plugins/index.ts',
  'frontend/src/app/plugins/plugin-slot-host.tsx',
  'frontend/src/app/plugins/external/sandbox-frame.tsx',
  'frontend/src/app/workspace/workspace.tsx',
  'frontend/src/features/chain-a/index.ts',
  'frontend/src/features/chain-b/index.ts',
  'frontend/src/features/git/files/quick-commit-bar.tsx',
  'frontend/src/features/shortcuts/keymap.ts',
  'frontend/src/features/shortcuts/presets.json',
  'frontend/src/features/terminal/terminal-client.tsx',
  'frontend/src/features/tickets/create-ticket-dialog.tsx',
  'frontend/src/use-query/git/branches.ts',
]);

const FILE_REVERSE_DEPS = new Map<string, Set<string>>([
  [
    'frontend/src/features/shortcuts/keymap.ts',
    new Set([
      'frontend/src/app/quick-actions/quick-action-launcher.browser.test.ts',
      'frontend/src/app/plugins/external/sandbox-frame.tsx',
    ]),
  ],
  [
    'frontend/src/use-query/git/branches.ts',
    new Set(['frontend/src/features/git/history/branch-sidebar-merge.browser.test.ts']),
  ],
  ['frontend/src/app/plugins/plugin-slot-host.tsx', new Set(['frontend/src/app/plugins/index.ts'])],
  [
    'frontend/src/app/plugins/index.ts',
    new Set(['frontend/src/features/inspector/settings/plugins/plugin-settings.browser.test.ts']),
  ],
  ['frontend/src/features/chain-a/index.ts', new Set(['frontend/src/features/chain-b/index.ts'])],
  [
    'frontend/src/features/chain-b/index.ts',
    new Set(['frontend/src/features/terminal/terminal-client.tsx']),
  ],
  [
    'frontend/src/features/terminal/terminal-client.tsx',
    new Set(['frontend/src/features/terminal/terminal-client.browser.test.ts']),
  ],
  // workspace.tsx mounts tickets, but workspace.tsx itself does NOT propagate into sibling features
  [
    'frontend/src/features/tickets/create-ticket-dialog.tsx',
    new Set(['frontend/src/app/workspace/workspace.tsx']),
  ],
]);

const DEP_GRAPH: FrontendDependencyGraph = {
  fileReverseDeps: FILE_REVERSE_DEPS,
  knownFiles: KNOWN_FILES,
};

test('1. pure docs, markdown, openspec, and scripts/checks skip L2, L3, and L4', () => {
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
    depGraph: DEP_GRAPH,
  });

  assert.equal(plan.l2.mode, 'none');
  assert.deepEqual(plan.l2.files, []);
  assert.equal(plan.l3.mode, 'none');
  assert.deepEqual(plan.l3.files, []);
  assert.equal(plan.l4.mode, 'none');
});

test('2. pure L1 unit test and Storybook edits skip L2, L3, and L4', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: [
      'frontend/src/features/chat/foo.test.ts',
      'frontend/src/features/git/bar.spec.tsx',
      'frontend/src/components/button.stories.tsx',
      'server/modules/git/service.test.ts',
      'tests/select-affected-tests.test.ts',
    ],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });

  assert.equal(plan.l2.mode, 'none');
  assert.equal(plan.l3.mode, 'none');
  assert.equal(plan.l4.mode, 'none');
});

test('3. pure server runtime changes skip L2 and run full L3 web suite; desktop changes run L4', () => {
  const serverPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['server/modules/git/git-reader.ts'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });

  assert.equal(serverPlan.l2.mode, 'none');
  assert.equal(serverPlan.l3.mode, 'all');
  assert.equal(serverPlan.l3.files.length, AVAILABLE_TESTS.web.length);
  assert.equal(serverPlan.l4.mode, 'none');

  const desktopPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['desktop/host/files/service.mts'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(desktopPlan.l2.mode, 'none');
  assert.equal(desktopPlan.l3.mode, 'none');
  assert.equal(desktopPlan.l4.mode, 'all');
  assert.deepEqual(desktopPlan.l4.files, AVAILABLE_TESTS.desktop);
});

test('4. single feature domain change runs matching feature L2 subset without triggering L3', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/git/files/quick-commit-bar.tsx'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });

  assert.equal(plan.l2.mode, 'subset');
  assert.deepEqual(plan.l2.files, [
    'frontend/src/features/git/files/quick-commit.browser.test.ts',
    'frontend/src/features/git/history/branch-sidebar-merge.browser.test.ts',
    'frontend/src/features/git/multi-commit/model-picker.browser.test.ts',
  ]);
  assert.equal(plan.l3.mode, 'none');
});

test('5. file-level transitive closure, ENTRY_CODE imports, and type-only import filtering work accurately', () => {
  const sample = `
    import type { IgnoredTopType } from '@features/chat';
    import { type IgnoredInlineA, type IgnoredInlineB } from '@/app/workspace/workspace';
    export type { IgnoredReExport } from '@/use-query/git/branches';
    const ENTRY = \`
      import { ShortcutHost, type KeyBinding } from '@features/shortcuts/keymap';
      import { PluginHost } from '@/app/plugins';
      import { useGitBranches } from '@/use-query/git/branches';
    \`;
  `;
  assert.equal(isPureTypeImportClause('type { Foo }'), true);
  assert.equal(isPureTypeImportClause('{ type Foo, type Bar }'), true);
  assert.equal(isPureTypeImportClause('{ type Foo, realValue }'), false);

  const specifiers = extractRuntimeImportSpecifiers(sample);
  assert.deepEqual(specifiers.sort(), [
    '@/app/plugins',
    '@/use-query/git/branches',
    '@features/shortcuts/keymap',
  ]);

  assert.equal(
    resolveFrontendImportPath(
      'frontend/src/features/inspector/settings/plugins/plugin-settings.browser.test.ts',
      '@/app/plugins',
      KNOWN_FILES,
    ),
    'frontend/src/app/plugins/index.ts',
  );
  assert.equal(
    resolveFrontendImportPath(
      'frontend/src/app/quick-actions/quick-action-launcher.browser.test.ts',
      '@features/shortcuts/keymap?raw',
      KNOWN_FILES,
    ),
    'frontend/src/features/shortcuts/keymap.ts',
  );
  assert.equal(
    resolveFrontendImportPath(
      'frontend/src/features/shortcuts/keymap.ts',
      './presets.json?inline',
      KNOWN_FILES,
    ),
    'frontend/src/features/shortcuts/presets.json',
  );

  // use-query/git/branches.ts -> file-level dependent branch-sidebar-merge.browser.test.ts
  const queryPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/use-query/git/branches.ts'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(queryPlan.l2.mode, 'subset');
  assert.deepEqual(queryPlan.l2.files, [
    'frontend/src/features/git/history/branch-sidebar-merge.browser.test.ts',
  ]);
  assert.equal(queryPlan.l3.mode, 'none');

  // Multi-hop file-level BFS: chain-a/index.ts -> chain-b/index.ts -> terminal-client.tsx -> terminal-client.browser.test.ts
  const closure = expandReverseClosure(
    ['frontend/src/features/chain-a/index.ts'],
    FILE_REVERSE_DEPS,
  );
  assert.ok(closure.has('frontend/src/features/terminal/terminal-client.browser.test.ts'));
  const multiHopPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/chain-a/index.ts'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(multiHopPlan.l2.mode, 'subset');
  assert.deepEqual(multiHopPlan.l2.files, [
    'frontend/src/features/terminal/terminal-client.browser.test.ts',
  ]);
  assert.equal(multiHopPlan.l3.mode, 'none');
});

test('6. sibling feature mounted by workspace.tsx does not leak into other features or L3 plugin specs', () => {
  const ticketsPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/tickets/create-ticket-dialog.tsx'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });

  assert.equal(ticketsPlan.l2.mode, 'subset');
  assert.deepEqual(ticketsPlan.l2.files, [
    'frontend/src/features/tickets/tickets-board.browser.test.ts',
  ]);
  assert.equal(ticketsPlan.l3.mode, 'none');
});

test('7. app/plugins and modules imported by app/plugins trigger inspector L2 and host + plugin L3 specs', () => {
  const pluginHostPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/app/plugins/plugin-slot-host.tsx'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });

  assert.equal(pluginHostPlan.l2.mode, 'subset');
  assert.deepEqual(pluginHostPlan.l2.files, [
    'frontend/src/features/inspector/settings/plugins/plugin-settings.browser.test.ts',
  ]);
  assert.equal(pluginHostPlan.l3.mode, 'subset');
  assert.deepEqual(pluginHostPlan.l3.files, AVAILABLE_TESTS.web);

  // shortcuts/keymap.ts is imported by app/plugins/external/sandbox-frame.tsx -> triggers L2 quick-actions + L3 plugin specs
  const shortcutsPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/shortcuts/keymap.ts'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(shortcutsPlan.l2.mode, 'subset');
  assert.deepEqual(shortcutsPlan.l2.files, [
    'frontend/src/app/quick-actions/quick-action-launcher.browser.test.ts',
  ]);
  assert.equal(shortcutsPlan.l3.mode, 'subset');
  assert.deepEqual(shortcutsPlan.l3.files, AVAILABLE_TESTS.web);
});

test('8. dual-shape plugin spec matching handles nested dir, flat prefix, and fallback to all', () => {
  const apiStudioPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['examples/plugins/api-studio/src/client/index.tsx'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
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
    depGraph: DEP_GRAPH,
  });
  assert.equal(codeExplorerPlan.l3.mode, 'subset');
  assert.deepEqual(codeExplorerPlan.l3.files, [
    'tests/e2e/specs/plugins/code-explorer-ide-markdown.e2e.ts',
  ]);

  const todoKanbanPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['examples/plugins/todo-kanban/src/index.tsx'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(todoKanbanPlan.l3.mode, 'all');
  assert.equal(todoKanbanPlan.l3.files.length, AVAILABLE_TESTS.web.length);
});

test('9. deleted source files (D status) still trigger affected suites via foundation or scope floor', () => {
  const deletedComponentPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/components/deprecated-modal.tsx'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(deletedComponentPlan.l2.mode, 'all');
  assert.equal(deletedComponentPlan.l3.mode, 'all');

  const deletedFeatureFilePlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/chat/legacy-helper.ts'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(deletedFeatureFilePlan.l2.mode, 'subset');
  assert.deepEqual(deletedFeatureFilePlan.l2.files, [
    'frontend/src/features/chat/editor/editor.browser.test.ts',
    'frontend/src/features/chat/messages/markdown-copy.browser.test.ts',
  ]);

  const deletedQueryFilePlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/use-query/git/removed-query.ts'],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });
  assert.equal(deletedQueryFilePlan.l2.mode, 'subset');
  assert.equal(deletedQueryFilePlan.l2.files.length, 3);
});

test('10. deleted or renamed test files are filtered out against disk availableTests', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: [
      'frontend/src/features/chat/removed.browser.test.ts',
      'tests/e2e/specs/plugins/removed-plugin.e2e.ts',
    ],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
  });

  assert.equal(plan.l2.mode, 'none');
  assert.deepEqual(plan.l2.files, []);
  assert.equal(plan.l3.mode, 'none');
  assert.deepEqual(plan.l3.files, []);
});

test('11. global foundations, E2E control plane, and unclassified paths conservatively upgrade to all', () => {
  for (const file of [
    'shared/types.ts',
    'frontend/src/components/ui/button.tsx',
    'frontend/src/styles.css',
    'tests/e2e/fixtures.ts',
    'unknown-root-script.mjs',
  ]) {
    const plan = planAffectedE2E({
      base: 'origin/main',
      changedFiles: [file],
      availableTests: AVAILABLE_TESTS,
      depGraph: DEP_GRAPH,
    });
    assert.equal(plan.l2.mode, 'all', `expected L2 all for ${file}`);
    assert.equal(plan.l3.mode, 'all', `expected L3 all for ${file}`);
  }
});

test('12. unreachable git base degrades safely to full L2 and L3 with anchored Playwright path filter', () => {
  const plan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: [],
    availableTests: AVAILABLE_TESTS,
    depGraph: DEP_GRAPH,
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

test('13. real repository dependency graph keeps leaf feature subsets tight without SCC collapse', async () => {
  const [availableTests, depGraph] = await Promise.all([
    discoverAvailableTests(REPO_ROOT),
    buildFrontendDependencyGraph(REPO_ROOT),
  ]);

  assert.ok(availableTests.component.length >= 20);

  const leafPlan = planAffectedE2E({
    base: 'origin/main',
    changedFiles: ['frontend/src/features/branch-orchestration/branch-wave-dialog.tsx'],
    availableTests,
    depGraph,
  });
  assert.equal(leafPlan.l2.mode, 'subset');
  assert.ok(
    leafPlan.l2.files.length > 0 && leafPlan.l2.files.length < availableTests.component.length / 2,
    `expected tight L2 subset, got ${String(leafPlan.l2.files.length)}/${String(availableTests.component.length)}`,
  );
  assert.equal(leafPlan.l3.mode, 'none');
});
