/**
 * @file 基于 Git 变更与业务域映射计算 PR 增量受影响测试计划（保守全量兜底）。
 * @implementation 复用 scripts/e2e/affected-selector/git-diff.mts 采集变更文件；命中公共底层、构建脚本、未知服务端目录、跨 4 个以上后端域或基线不可达时一律保守回退全量；普通单域 PR 精准缩减到对应 tests/<domain>/ 与 frontend/src/<area>/，大幅压缩 PR 验证耗时。
 * @updated 2027-01-02T03:20:00-08:00
 */
import { glob } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { collectChangedFiles } from './e2e/affected-selector/git-diff.mjs';

export type SuiteMode = 'full' | 'subset' | 'skip';

export interface UnitSuitePlan {
  readonly mode: SuiteMode;
  readonly files: readonly string[];
  readonly reason: string;
}

export interface AffectedUnitTestPlan {
  readonly mode: 'full' | 'affected';
  readonly changedFiles: readonly string[];
  readonly terminalSmoke: { readonly run: boolean; readonly reason: string };
  readonly plugins: { readonly run: boolean; readonly reason: string };
  readonly frontend: UnitSuitePlan;
  readonly backend: UnitSuitePlan;
}

const FRONTEND_ALIAS_TEST_FILES = new Set(['tests/e2e/session-performance/consistency.test.ts']);
const BROWSER_ONLY_TEST_RE = /\.browser\.test\.(?:ts|mts|tsx)$/;

const GLOBAL_FULL_PREFIXES: readonly string[] = [
  'shared/',
  'server/db/',
  'server/infra/store/',
  'server/infra/lifecycle/',
  'server/infra/platform/',
  'tests/fixtures/',
];

const GLOBAL_FULL_EXACT = new Set([
  'package.json',
  'package-lock.json',
  '.node-version',
  '.github/workflows/dependency-checks.yml',
  'server/app.ts',
  'server/store.ts',
  'server/main.ts',
  'scripts/run-backend-tests.mts',
  'scripts/run-frontend-tests.mts',
  'scripts/run-ci-parallel-suites.mts',
  'scripts/affected-unit-tests.mts',
]);

const TERMINAL_SMOKE_PREFIXES: readonly string[] = [
  'desktop/',
  'server/modules/terminal/',
  'frontend/src/features/terminal/',
  'frontend/src/styles/',
  'frontend/src/theme/',
  'scripts/smoke/',
  'scripts/p1-smoke/',
];

const TERMINAL_SMOKE_EXACT = new Set(['frontend/src/styles.css']);

const PLUGINS_PREFIXES: readonly string[] = [
  'examples/plugins/',
  'server/modules/plugins/',
  'server/infra/plugins/',
  'frontend/src/app/plugins/',
  'frontend/src/panel-sdk/',
];

const PLUGINS_EXACT = new Set(['frontend/src/panel-sdk.ts', 'scripts/build-plugins.mts']);

const BACKEND_DOMAIN_RULES: readonly {
  readonly prefix: string;
  readonly domains: readonly string[];
}[] = [
  { prefix: 'server/modules/runs/', domains: ['agent', 'sessions'] },
  { prefix: 'server/modules/subagents/', domains: ['agent'] },
  { prefix: 'server/modules/skills/', domains: ['agent'] },
  { prefix: 'server/modules/advisors/', domains: ['agent'] },
  { prefix: 'server/infra/agent/', domains: ['agent', 'sessions'] },
  { prefix: 'server/infra/skills/', domains: ['agent'] },
  { prefix: 'server/infra/tools/', domains: ['agent', 'workbench-infra'] },
  { prefix: 'server/modules/git/', domains: ['git-branch'] },
  { prefix: 'server/modules/branch-orchestration/', domains: ['git-branch'] },
  { prefix: 'server/modules/cloud-sessions/', domains: ['git-branch'] },
  { prefix: 'server/modules/tickets/', domains: ['git-branch', 'workbench-infra'] },
  { prefix: 'server/modules/lsp/', domains: ['editor-lsp'] },
  { prefix: 'server/modules/editor-extensions/', domains: ['editor-lsp'] },
  { prefix: 'server/modules/code-actions/', domains: ['editor-lsp'] },
  { prefix: 'server/modules/ast-rules/', domains: ['editor-lsp'] },
  { prefix: 'server/modules/plugins/', domains: ['plugins'] },
  { prefix: 'server/modules/extensions/', domains: ['plugins'] },
  { prefix: 'server/infra/plugins/', domains: ['plugins'] },
  { prefix: 'examples/plugins/', domains: ['plugins'] },
  { prefix: 'server/modules/providers/', domains: ['providers-gateway'] },
  { prefix: 'server/modules/gateway/', domains: ['providers-gateway'] },
  { prefix: 'server/modules/search/', domains: ['providers-gateway'] },
  { prefix: 'server/infra/search/', domains: ['providers-gateway'] },
  { prefix: 'server/modules/sessions/', domains: ['sessions'] },
  { prefix: 'server/modules/message-queue/', domains: ['sessions'] },
  { prefix: 'server/modules/memory/', domains: ['sessions', 'agent'] },
  { prefix: 'server/modules/projects/', domains: ['sessions', 'workbench-infra'] },
  { prefix: 'server/modules/text-enhancement/', domains: ['sessions'] },
  { prefix: 'server/modules/voice/', domains: ['sessions'] },
  { prefix: 'server/infra/attachments/', domains: ['sessions'] },
  { prefix: 'server/modules/terminal/', domains: ['terminal'] },
  { prefix: 'server/modules/channels/', domains: ['desktop-channels'] },
  { prefix: 'server/infra/desktop/', domains: ['desktop-channels'] },
  { prefix: 'desktop/', domains: ['desktop-channels'] },
  { prefix: 'server/runtime/', domains: ['interop'] },
  { prefix: 'server/modules/schedules/', domains: ['workbench-infra'] },
  { prefix: 'server/modules/log-streams/', domains: ['workbench-infra'] },
  { prefix: 'server/infra/archives/', domains: ['workbench-infra'] },
  { prefix: 'server/infra/net/', domains: ['workbench-infra'] },
  { prefix: 'server/http/', domains: ['workbench-infra'] },
  { prefix: 'server/diagnostics.ts', domains: ['workbench-infra'] },
  { prefix: 'server/client-assets.ts', domains: ['workbench-infra'] },
  { prefix: 'server/data-migration.ts', domains: ['workbench-infra'] },
  { prefix: 'server/data-owner.ts', domains: ['workbench-infra'] },
  { prefix: 'server/migrate-data.ts', domains: ['workbench-infra'] },
  { prefix: 'scripts/checks/', domains: ['workbench-infra'] },
];

const FRONTEND_FULL_PREFIXES: readonly string[] = [
  'frontend/src/api/',
  'frontend/src/components/',
  'frontend/src/desktop-rpc/',
  'frontend/src/i18n/',
  'frontend/src/notifications/',
  'frontend/src/panel-sdk/',
  'frontend/src/styles/',
  'frontend/src/test-helpers/',
  'frontend/src/test-utils/',
  'frontend/src/theme/',
  'frontend/src/types/',
  'frontend/src/use-query/',
  'frontend/src/utils/',
  'packages/markdown/',
];

const FRONTEND_FULL_EXACT = new Set([
  'frontend/src/main.tsx',
  'frontend/src/panel-sdk.ts',
  'frontend/src/styles.css',
  'frontend/vite.config.ts',
  'frontend/tsconfig.json',
]);

const MAX_AFFECTED_BACKEND_DOMAINS = 4;

function isGlobalFullTrigger(file: string): boolean {
  if (GLOBAL_FULL_EXACT.has(file)) return true;
  if (file.startsWith('tsconfig') && file.endsWith('.json')) return true;
  return GLOBAL_FULL_PREFIXES.some((prefix) => file.startsWith(prefix));
}

function isBackendTestFile(file: string): boolean {
  if (FRONTEND_ALIAS_TEST_FILES.has(file)) return false;
  return (
    (file.startsWith('tests/') ||
      file.startsWith('server/') ||
      file.startsWith('shared/') ||
      file.startsWith('desktop/')) &&
    /\.test\.(?:ts|mts)$/.test(file)
  );
}

function isFrontendUnitTestFile(file: string): boolean {
  if (FRONTEND_ALIAS_TEST_FILES.has(file)) return true;
  return (
    file.startsWith('frontend/src/') &&
    /\.test\.(?:ts|mts|tsx)$/.test(file) &&
    !BROWSER_ONLY_TEST_RE.test(file)
  );
}

export interface PlanAffectedUnitTestsInput {
  readonly changedFiles: readonly string[];
  readonly allBackendTests: readonly string[];
  readonly allFrontendTests: readonly string[];
  readonly degradedToAll?: boolean;
  readonly degradedReason?: string;
  readonly forceFull?: boolean;
  readonly forceFullReason?: string;
}

export function planAffectedUnitTests(input: PlanAffectedUnitTestsInput): AffectedUnitTestPlan {
  const {
    changedFiles,
    allBackendTests,
    allFrontendTests,
    degradedToAll = false,
    degradedReason,
    forceFull = false,
    forceFullReason,
  } = input;

  if (forceFull) {
    const reason = forceFullReason ?? 'Forced full suite execution.';
    return {
      mode: 'full',
      changedFiles,
      terminalSmoke: { run: true, reason },
      plugins: { run: true, reason },
      frontend: { mode: 'full', files: [], reason },
      backend: { mode: 'full', files: [], reason },
    };
  }

  if (degradedToAll) {
    const reason = degradedReason ?? 'Git diff degraded; falling back to full suite.';
    return {
      mode: 'full',
      changedFiles,
      terminalSmoke: { run: true, reason },
      plugins: { run: true, reason },
      frontend: { mode: 'full', files: [], reason },
      backend: { mode: 'full', files: [], reason },
    };
  }

  const globalTriggers = changedFiles.filter(isGlobalFullTrigger);
  if (globalTriggers.length > 0) {
    const reason = `Global/shared change (${globalTriggers.slice(0, 3).join(', ')}); running full suite.`;
    return {
      mode: 'full',
      changedFiles,
      terminalSmoke: { run: true, reason },
      plugins: { run: true, reason },
      frontend: { mode: 'full', files: [], reason },
      backend: { mode: 'full', files: [], reason },
    };
  }

  // 1. Terminal smoke
  const smokeTrigger = changedFiles.find(
    (file) =>
      TERMINAL_SMOKE_EXACT.has(file) ||
      TERMINAL_SMOKE_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
  const terminalSmoke = smokeTrigger
    ? { run: true, reason: `Matched terminal/desktop path (${smokeTrigger}).` }
    : { run: false, reason: 'No terminal, desktop, or theme files changed.' };

  // 2. Plugins suite
  const pluginsTrigger = changedFiles.find(
    (file) => PLUGINS_EXACT.has(file) || PLUGINS_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
  const plugins = pluginsTrigger
    ? { run: true, reason: `Matched plugin path (${pluginsTrigger}).` }
    : { run: false, reason: 'No plugin files changed.' };

  // 3. Backend unit tests
  const allBackendSet = new Set(allBackendTests);
  const selectedBackendFiles = new Set<string>();
  const affectedDomains = new Set<string>();
  let backendFullReason: string | undefined;

  for (const file of changedFiles) {
    if (isBackendTestFile(file)) {
      if (allBackendSet.has(file)) {
        selectedBackendFiles.add(file);
      }
      continue;
    }

    // Helper files inside tests/<domain>/ trigger that domain's tests
    const testDomainMatch = /^tests\/([^/]+)\//.exec(file);
    if (testDomainMatch?.[1] && testDomainMatch[1] !== 'e2e') {
      affectedDomains.add(testDomainMatch[1]);
      continue;
    }

    const matchedRules = BACKEND_DOMAIN_RULES.filter((rule) => file.startsWith(rule.prefix));
    if (matchedRules.length > 0) {
      for (const rule of matchedRules) {
        for (const domain of rule.domains) {
          affectedDomains.add(domain);
        }
      }
      continue;
    }

    if (file.startsWith('server/') || file.startsWith('desktop/')) {
      backendFullReason = `Unmapped server/desktop path (${file}); failing open to full backend suite.`;
      break;
    }
  }

  let backend: UnitSuitePlan;
  if (backendFullReason) {
    backend = { mode: 'full', files: [], reason: backendFullReason };
  } else if (affectedDomains.size > MAX_AFFECTED_BACKEND_DOMAINS) {
    backend = {
      mode: 'full',
      files: [],
      reason: `Changed ${affectedDomains.size} backend domains (> ${MAX_AFFECTED_BACKEND_DOMAINS}); failing open to full backend suite.`,
    };
  } else {
    for (const domain of affectedDomains) {
      const domainPrefix = `tests/${domain}/`;
      for (const testFile of allBackendTests) {
        if (testFile.startsWith(domainPrefix)) {
          selectedBackendFiles.add(testFile);
        }
      }
    }
    const sortedBackend = [...selectedBackendFiles].sort();
    if (sortedBackend.length === 0) {
      backend = {
        mode: 'skip',
        files: [],
        reason: 'No backend, desktop, or shared files changed.',
      };
    } else {
      const domainSummary =
        affectedDomains.size > 0
          ? `domains=[${[...affectedDomains].sort().join(', ')}]`
          : 'direct test files only';
      backend = {
        mode: 'subset',
        files: sortedBackend,
        reason: `Selected ${sortedBackend.length}/${allBackendTests.length} backend test files (${domainSummary}).`,
      };
    }
  }

  // 4. Frontend unit tests
  const allFrontendSet = new Set(allFrontendTests);
  const selectedFrontendFiles = new Set<string>();
  const affectedFrontendPrefixes = new Set<string>();
  let frontendFullReason: string | undefined;

  for (const file of changedFiles) {
    if (isFrontendUnitTestFile(file)) {
      if (allFrontendSet.has(file)) {
        selectedFrontendFiles.add(file);
      }
      continue;
    }

    if (
      FRONTEND_FULL_EXACT.has(file) ||
      FRONTEND_FULL_PREFIXES.some((prefix) => file.startsWith(prefix))
    ) {
      frontendFullReason = `Shared frontend/UI core path (${file}); running full frontend unit suite.`;
      break;
    }

    const featureMatch = /^(frontend\/src\/(?:features|app)\/[^/]+\/)/.exec(file);
    if (featureMatch?.[1]) {
      affectedFrontendPrefixes.add(featureMatch[1]);
      continue;
    }

    if (file.startsWith('frontend/')) {
      frontendFullReason = `Unmapped frontend path (${file}); failing open to full frontend unit suite.`;
      break;
    }
  }

  let frontend: UnitSuitePlan;
  if (frontendFullReason) {
    frontend = { mode: 'full', files: [], reason: frontendFullReason };
  } else {
    for (const prefix of affectedFrontendPrefixes) {
      for (const testFile of allFrontendTests) {
        if (testFile.startsWith(prefix)) {
          selectedFrontendFiles.add(testFile);
        }
      }
    }
    const sortedFrontend = [...selectedFrontendFiles].sort();
    if (sortedFrontend.length === 0) {
      frontend = {
        mode: 'skip',
        files: [],
        reason: 'No frontend or shared files changed.',
      };
    } else {
      frontend = {
        mode: 'subset',
        files: sortedFrontend,
        reason: `Selected ${sortedFrontend.length}/${allFrontendTests.length} frontend unit test files.`,
      };
    }
  }

  return {
    mode: 'affected',
    changedFiles,
    terminalSmoke,
    plugins,
    frontend,
    backend,
  };
}

export async function discoverAllUnitTests(repoRoot: string): Promise<{
  readonly allBackendTests: readonly string[];
  readonly allFrontendTests: readonly string[];
}> {
  const backendPatterns = [
    'tests/**/*.test.{ts,mts}',
    'server/**/*.test.{ts,mts}',
    'shared/**/*.test.{ts,mts}',
    'desktop/**/*.test.{ts,mts}',
  ];
  const frontendPatterns = [
    'frontend/src/**/*.test.{ts,mts,tsx}',
    'tests/e2e/session-performance/consistency.test.ts',
  ];

  const [backendLists, frontendLists] = await Promise.all([
    Promise.all(
      backendPatterns.map(async (pattern) => {
        const items: string[] = [];
        for await (const entry of glob(pattern, { cwd: repoRoot })) {
          const normalized = entry.replaceAll('\\', '/');
          if (!FRONTEND_ALIAS_TEST_FILES.has(normalized)) {
            items.push(normalized);
          }
        }
        return items;
      }),
    ),
    Promise.all(
      frontendPatterns.map(async (pattern) => {
        const items: string[] = [];
        for await (const entry of glob(pattern, { cwd: repoRoot })) {
          const normalized = entry.replaceAll('\\', '/');
          if (!BROWSER_ONLY_TEST_RE.test(normalized)) {
            items.push(normalized);
          }
        }
        return items;
      }),
    ),
  ]);

  return {
    allBackendTests: [...new Set(backendLists.flat())].sort(),
    allFrontendTests: [...new Set(frontendLists.flat())].sort(),
  };
}

export async function resolveAffectedUnitTestPlan(options: {
  readonly repoRoot: string;
  readonly baseRef: string;
  readonly ci: boolean;
  readonly forceFull?: boolean;
  readonly forceFullReason?: string;
}): Promise<AffectedUnitTestPlan> {
  if (options.forceFull) {
    return planAffectedUnitTests({
      changedFiles: [],
      allBackendTests: [],
      allFrontendTests: [],
      forceFull: true,
      forceFullReason: options.forceFullReason,
    });
  }

  const [diff, discovered] = await Promise.all([
    collectChangedFiles({
      repoRoot: options.repoRoot,
      baseRef: options.baseRef,
      ci: options.ci,
    }),
    discoverAllUnitTests(options.repoRoot),
  ]);

  return planAffectedUnitTests({
    changedFiles: diff.changedFiles,
    allBackendTests: discovered.allBackendTests,
    allFrontendTests: discovered.allFrontendTests,
    degradedToAll: diff.degradedToAll,
    degradedReason: diff.reason,
  });
}

const isCliEntry = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCliEntry) {
  const args = process.argv.slice(2);
  let baseRef = 'origin/main';
  let ci = false;
  let forceFull = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--ci') ci = true;
    else if (arg === '--full') forceFull = true;
    else if (arg === '--base' && args[i + 1]) {
      baseRef = args[i + 1] ?? baseRef;
      i += 1;
    }
  }
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));
  const plan = await resolveAffectedUnitTestPlan({ repoRoot, baseRef, ci, forceFull });
  console.log(JSON.stringify(plan, null, 2));
}
