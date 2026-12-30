/**
 * @file 基于 11 级优先级矩阵与文件级运行时反向闭包的纯函数受影响 E2E 测试规划器。
 * @implementation 零 IO 纯函数实现，按 fail-safe 原则将变更文件映射为 L2（component）、L3（web）与 L4（desktop）执行计划；前端局部三域采用「文件级反向 BFS 闭包 + 同桶保底」，插件宿主采用正向依赖判定消除兄弟业务域误触发。
 * @updated 2026-12-31T03:15:00+08:00
 */
import {
  expandReverseClosure,
  scopeUnitForPath,
  type AvailableE2ETests,
  type FrontendDependencyGraph,
  type ScopeUnit,
} from './dep-graph.mjs';

export type SuitePlanMode = 'none' | 'subset' | 'all';

export interface SuitePlan {
  readonly mode: SuitePlanMode;
  readonly files: readonly string[];
  readonly reasons: readonly string[];
}

export interface AffectedPlan {
  readonly base: string;
  readonly changedFilesCount: number;
  readonly degradedToAll: boolean;
  readonly l2: SuitePlan;
  readonly l3: SuitePlan;
  readonly l4: SuitePlan;
}

export interface AffectedPlanInput {
  readonly base: string;
  readonly changedFiles: readonly string[];
  readonly availableTests: AvailableE2ETests;
  readonly depGraph: FrontendDependencyGraph;
  readonly degradedToAll?: boolean;
  readonly degradeReason?: string;
}

interface MutableSuiteAccumulator {
  mode: SuitePlanMode;
  files: Set<string>;
  reasons: Set<string>;
}

const E2E_CONTROL_PLANE_EXACT = new Set([
  '.github/workflows/local-e2e.yml',
  'package.json',
  'package-lock.json',
  'tests/e2e/playwright.config.ts',
  'tests/e2e/global-setup.ts',
  'tests/e2e/fixtures.ts',
  'tests/e2e/drivers/env.ts',
  'tests/e2e/drivers/mock-gateway.ts',
]);

const E2E_CONTROL_PLANE_PREFIXES = [
  'scripts/e2e/',
  'tests/e2e/contracts/',
  'tests/e2e/guards/',
  'tests/e2e/evidence/',
  'tests/e2e/seeding/',
  'tests/e2e/reporters/',
] as const;

const NON_RUNTIME_PREFIXES = [
  'docs/',
  'openwiki/',
  'openspec/',
  'prototype/',
  'experiments/',
  'atelier-ide-verify-pack/',
  '.claude/',
  '.agents/',
  '.githooks/',
  'scripts/checks/',
  'scripts/check-runner/',
  'scripts/smoke/',
  'scripts/p1-smoke/',
  'scripts/evals/',
  'scripts/linux/',
  'scripts/windows/',
] as const;

const L2_HARNESS_EXACT = new Set([
  'tests/e2e/component-fixtures.ts',
  'tests/e2e/drivers/component-bundle.ts',
]);

const L2_HARNESS_PREFIXES = [
  'tests/e2e/component/',
  'frontend/src/test-helpers/',
  'frontend/src/test-utils/',
] as const;

const FRONTEND_GLOBAL_EXACT = new Set([
  'frontend/tsconfig.json',
  'frontend/vite.config.ts',
  'frontend/index.html',
  'frontend/src/main.tsx',
  'frontend/src/styles.css',
]);

const FRONTEND_GLOBAL_PREFIXES = [
  'shared/',
  'packages/markdown/',
  'frontend/src/api/',
  'frontend/src/components/',
  'frontend/src/desktop-rpc/',
  'frontend/src/i18n/',
  'frontend/src/notifications/',
  'frontend/src/panel-sdk/',
  'frontend/src/styles/',
  'frontend/src/theme/',
  'frontend/src/types/',
  'frontend/src/utils/',
] as const;

const DIRECT_L3_HOST_SCOPES = new Set<ScopeUnit>([
  'app:workspace',
  'app:panels',
  'app:plugins',
  'app:sidebar',
  'query:settings',
]);

function createAccumulator(): MutableSuiteAccumulator {
  return {
    mode: 'none',
    files: new Set<string>(),
    reasons: new Set<string>(),
  };
}

function markAll(acc: MutableSuiteAccumulator, reason: string): void {
  acc.mode = 'all';
  acc.reasons.add(reason);
}

function addFiles(
  acc: MutableSuiteAccumulator,
  candidates: Iterable<string>,
  availableSet: ReadonlySet<string>,
  reason: string,
): void {
  let added = false;
  for (const file of candidates) {
    if (availableSet.has(file)) {
      acc.files.add(file);
      added = true;
    }
  }
  if (added) {
    if (acc.mode === 'none') {
      acc.mode = 'subset';
    }
    acc.reasons.add(reason);
  }
}

function finalizeSuite(
  acc: MutableSuiteAccumulator,
  availableList: readonly string[],
  defaultNoneReason: string,
): SuitePlan {
  if (acc.mode === 'all') {
    if (availableList.length === 0) {
      return {
        mode: 'none',
        files: [],
        reasons: [...acc.reasons, 'no tests registered for this suite'],
      };
    }
    return {
      mode: 'all',
      files: [...availableList],
      reasons: [...acc.reasons],
    };
  }
  if (acc.files.size > 0) {
    return {
      mode: 'subset',
      files: [...acc.files].sort(),
      reasons: [...acc.reasons],
    };
  }
  return {
    mode: 'none',
    files: [],
    reasons: acc.reasons.size > 0 ? [...acc.reasons] : [defaultNoneReason],
  };
}

function startsWithAny(value: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => value.startsWith(prefix));
}

function isPureNonRuntimeTestFile(file: string): boolean {
  if (/\.browser\.test\.tsx?$/.test(file) || /\.e2e\.ts$/.test(file)) {
    return false;
  }
  return /\.(?:test|spec|stories)\.[cm]?tsx?$/.test(file);
}

function matchPluginWebSpecs(pluginName: string, webSpecs: readonly string[]): string[] {
  const dirPrefix = `tests/e2e/specs/plugins/${pluginName}/`;
  const flatPrefix = `tests/e2e/specs/plugins/${pluginName}-`;
  const exactFile = `tests/e2e/specs/plugins/${pluginName}.e2e.ts`;
  return webSpecs.filter(
    (spec) => spec.startsWith(dirPrefix) || spec.startsWith(flatPrefix) || spec === exactFile,
  );
}

function isExternalPluginHostFile(file: string): boolean {
  return (
    file.startsWith('frontend/src/app/plugins/') &&
    file !== 'frontend/src/app/plugins/builtin-terminal-adapter.tsx'
  );
}

function directlyTriggersHostL3(file: string, scope: ScopeUnit): boolean {
  return (
    DIRECT_L3_HOST_SCOPES.has(scope) || file.startsWith('frontend/src/features/inspector/settings/')
  );
}

interface LocalFrontendChange {
  readonly file: string;
  readonly scope: ScopeUnit;
}

interface ClassificationBuckets {
  readonly l2: MutableSuiteAccumulator;
  readonly l3: MutableSuiteAccumulator;
  readonly l4: MutableSuiteAccumulator;
  readonly availableTests: AvailableE2ETests;
  readonly availableL2: ReadonlySet<string>;
  readonly availableL3: ReadonlySet<string>;
  readonly availableL4: ReadonlySet<string>;
  readonly localFrontendFiles: LocalFrontendChange[];
}

function classifySingleChangedFile(file: string, ctx: ClassificationBuckets): void {
  const { l2, l3, l4, availableTests, availableL2, availableL3, availableL4, localFrontendFiles } =
    ctx;

  // Priority 1: E2E control plane & selector itself
  if (E2E_CONTROL_PLANE_EXACT.has(file) || startsWithAny(file, E2E_CONTROL_PLANE_PREFIXES)) {
    markAll(l2, `E2E control plane changed: ${file}`);
    markAll(l3, `E2E control plane changed: ${file}`);
    markAll(l4, `E2E control plane changed: ${file}`);
    return;
  }

  // Priority 2: Pure non-runtime, docs, CI (other than local-e2e.yml), and L1 unit tests
  if (
    file.endsWith('.md') ||
    startsWithAny(file, NON_RUNTIME_PREFIXES) ||
    (file.startsWith('.github/') && file !== '.github/workflows/local-e2e.yml') ||
    isPureNonRuntimeTestFile(file)
  ) {
    return;
  }

  // Priority 3: Directly modified E2E / component browser test files
  if (/\.browser\.test\.tsx?$/.test(file)) {
    addFiles(l2, [file], availableL2, `modified component browser test: ${file}`);
    return;
  }
  if (file.startsWith('tests/e2e/specs/') && file.endsWith('.e2e.ts')) {
    if (file.startsWith('tests/e2e/specs/desktop/')) {
      addFiles(l4, [file], availableL4, `modified desktop spec: ${file}`);
    } else {
      addFiles(l3, [file], availableL3, `modified web spec: ${file}`);
    }
    return;
  }

  // Priority 4: L2-only test harness
  if (L2_HARNESS_EXACT.has(file) || startsWithAny(file, L2_HARNESS_PREFIXES)) {
    markAll(l2, `L2 test harness changed: ${file}`);
    return;
  }

  // Priority 5: L3/L4-only drivers & surfaces
  if (
    file === 'tests/e2e/drivers/web-runtime.ts' ||
    file === 'tests/e2e/drivers/bridge-stub.ts' ||
    file === 'tests/e2e/surfaces/host-shell.ts'
  ) {
    markAll(l3, `L3 host runtime/surface changed: ${file}`);
    return;
  }
  const pluginSurfaceMatch = /^tests\/e2e\/surfaces\/plugins\/([^/]+)\.ts$/.exec(file);
  if (pluginSurfaceMatch?.[1]) {
    const pluginName = pluginSurfaceMatch[1];
    const matchedSpecs = matchPluginWebSpecs(pluginName, availableTests.web);
    if (matchedSpecs.length > 0) {
      addFiles(l3, matchedSpecs, availableL3, `plugin surface changed: ${pluginName}`);
    } else {
      markAll(l3, `plugin surface changed without dedicated spec: ${pluginName}`);
    }
    return;
  }
  if (file === 'tests/e2e/drivers/electron-runtime.ts') {
    markAll(l4, `L4 desktop runtime driver changed: ${file}`);
    return;
  }

  // Priority 6: Cross-platform & frontend global foundation
  const isAppRootFile = /^frontend\/src\/app\/[^/]+\.[cm]?tsx?$/.test(file);
  if (
    FRONTEND_GLOBAL_EXACT.has(file) ||
    startsWithAny(file, FRONTEND_GLOBAL_PREFIXES) ||
    isAppRootFile
  ) {
    markAll(l2, `global frontend/shared foundation changed: ${file}`);
    markAll(l3, `global frontend/shared foundation changed: ${file}`);
    if (file.startsWith('shared/desktop') || file.startsWith('frontend/src/desktop-rpc/')) {
      markAll(l4, `desktop bridge contract changed: ${file}`);
    }
    return;
  }

  // Priority 7: Localizable frontend 3-domain files (feature / app / query)
  const scope = scopeUnitForPath(file);
  if (scope) {
    localFrontendFiles.push({ file, scope });
    return;
  }

  // Priority 8: Example plugins & plugin builder
  const pluginMatch = /^examples\/plugins\/([^/]+)\//.exec(file);
  if (pluginMatch?.[1]) {
    const pluginName = pluginMatch[1];
    const matchedSpecs = matchPluginWebSpecs(pluginName, availableTests.web);
    if (matchedSpecs.length > 0) {
      addFiles(l3, matchedSpecs, availableL3, `example plugin changed: ${pluginName}`);
    } else {
      markAll(l3, `example plugin changed without dedicated spec: ${pluginName}`);
    }
    return;
  }
  if (/^scripts\/build-plugins.*\.mts$/.test(file)) {
    markAll(l3, `plugin builder changed: ${file}`);
    return;
  }

  // Priority 9: Backend runtime
  if (file.startsWith('server/')) {
    markAll(l3, `backend runtime changed: ${file}`);
    return;
  }

  // Priority 10: Electron desktop host
  if (
    file.startsWith('desktop/') ||
    file === 'scripts/build-desktop.mts' ||
    file === 'tsconfig.desktop.json'
  ) {
    markAll(l4, `desktop host changed: ${file}`);
    return;
  }

  // Priority 11: Fail-Safe fallback for any unmatched file
  markAll(l2, `unclassified path fallback: ${file}`);
  markAll(l3, `unclassified path fallback: ${file}`);
}

function applyLocalFrontendGraph(
  depGraph: FrontendDependencyGraph,
  ctx: ClassificationBuckets,
): void {
  const { l2, l3, availableTests, availableL2, availableL3, localFrontendFiles } = ctx;
  if (localFrontendFiles.length === 0) {
    return;
  }

  const directScopes = new Set<ScopeUnit>();
  const floorScopes = new Set<ScopeUnit>();
  for (const item of localFrontendFiles) {
    directScopes.add(item.scope);
    floorScopes.add(item.scope);
    if (!depGraph.knownFiles.has(item.file) && item.scope.startsWith('query:')) {
      floorScopes.add(`feature:${item.scope.slice('query:'.length)}`);
    }
  }

  const affectedFiles = expandReverseClosure(
    localFrontendFiles.map((item) => item.file),
    depGraph.fileReverseDeps,
  );

  const matchedL2Tests = availableTests.component.filter((testFile) => {
    if (affectedFiles.has(testFile)) {
      return true;
    }
    const testScope = scopeUnitForPath(testFile);
    return testScope !== null && floorScopes.has(testScope);
  });

  const directScopeLabel = [...directScopes].sort().join(', ');
  addFiles(l2, matchedL2Tests, availableL2, `affected frontend graph (${directScopeLabel})`);

  const hitsHostShell = localFrontendFiles.some((item) =>
    directlyTriggersHostL3(item.file, item.scope),
  );
  const reachesPluginHost = [...affectedFiles].some((reached) => isExternalPluginHostFile(reached));

  if (hitsHostShell || reachesPluginHost) {
    const hostSpecs = availableTests.web.filter((spec) => spec.startsWith('tests/e2e/specs/host/'));
    addFiles(l3, hostSpecs, availableL3, `affected host-shell scope (${directScopeLabel})`);
  }
  if (reachesPluginHost) {
    const pluginSpecs = availableTests.web.filter((spec) =>
      spec.startsWith('tests/e2e/specs/plugins/'),
    );
    addFiles(l3, pluginSpecs, availableL3, 'change imported by external plugin host');
  }
}

export function escapePlaywrightPathFilter(posixPath: string): string {
  const escaped = posixPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return `(?:^|/)${escaped}$`;
}

export function planAffectedE2E(input: AffectedPlanInput): AffectedPlan {
  const { base, changedFiles, availableTests, depGraph, degradedToAll, degradeReason } = input;

  if (degradedToAll) {
    const reason = degradeReason ?? 'Git baseline unreachable; degrading to full suite.';
    return {
      base,
      changedFilesCount: changedFiles.length,
      degradedToAll: true,
      l2: { mode: 'all', files: [...availableTests.component], reasons: [reason] },
      l3: { mode: 'all', files: [...availableTests.web], reasons: [reason] },
      l4: { mode: 'none', files: [], reasons: ['desktop suite only runs on desktop changes'] },
    };
  }

  const ctx: ClassificationBuckets = {
    l2: createAccumulator(),
    l3: createAccumulator(),
    l4: createAccumulator(),
    availableTests,
    availableL2: new Set(availableTests.component),
    availableL3: new Set(availableTests.web),
    availableL4: new Set(availableTests.desktop),
    localFrontendFiles: [],
  };

  for (const rawFile of changedFiles) {
    const file = rawFile.replace(/\\/g, '/').replace(/^\.\//, '');
    if (file) {
      classifySingleChangedFile(file, ctx);
    }
  }

  applyLocalFrontendGraph(depGraph, ctx);

  return {
    base,
    changedFilesCount: changedFiles.length,
    degradedToAll: false,
    l2: finalizeSuite(ctx.l2, availableTests.component, 'no frontend or L2 harness changes'),
    l3: finalizeSuite(ctx.l3, availableTests.web, 'no backend, plugin, or host-shell changes'),
    l4: finalizeSuite(ctx.l4, availableTests.desktop, 'no desktop host changes'),
  };
}
