/**
 * @file 检查项目架构规则、共享动作注册完整性与源码边界。
 * @implementation 复用源码快照检查规则、动作和数据库边界，同时核对真实工具目录、示例清单与权限矩阵。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import type { WorkbenchActionDefinition } from '#shared/actions/index.js';
import type { PluginManifest } from '#shared/plugins/index.js';
import { checkImportBoundaries } from './import-boundaries.mjs';
import { checkDatabaseBoundaries } from './database-boundaries.mjs';
import { createSourceSnapshot, type SourceSnapshot } from './shared-snapshot.mjs';

const defaultRoot = fileURLToPath(new URL('../../', import.meta.url));
const PROJECT_WIDE_RULES = new Set(['technical-decisions', 'repo-structure']);
const ruleExamples: Readonly<Record<string, readonly string[]>> = {
  frontend: ['frontend/src/app/workspace/workspace.tsx', 'packages/markdown/src/index.tsx'],
  'component-ui': [
    'frontend/src/components/ui/dialog.tsx',
    'frontend/src/features/chat/composer/composer.tsx',
    'frontend/src/styles.css',
  ],
  genui: [
    'shared/ui-catalog/catalog.ts',
    'frontend/src/features/chat/genui/registry.tsx',
    'server/modules/runs/mcp-tools/ui-tools.ts',
  ],
  desktop: [
    'desktop/main.mts',
    'desktop/preload.cts',
    'scripts/linux/package.mts',
    'scripts/smoke/linux.mts',
  ],
  database: [
    'server/store.ts',
    'server/modules/sessions/get-session-snapshot.ts',
    'server/db/schema/channels.ts',
    'server/db/migrations/0006-session-snapshot-indexes.sql',
  ],
  api: ['server/app.ts', 'shared/types.ts', 'frontend/src/api/client.ts'],
  state: [
    'frontend/src/app/drafts.ts',
    'frontend/src/app/store.ts',
    'frontend/src/use-query/agents/use-agents.ts',
    'server/store.ts',
    'server/modules/runs/run-process-owner.ts',
  ],
  features: [
    'frontend/src/features/extensions/editor.tsx',
    'server/infra/attachments/artifacts.ts',
    'server/modules/git/worktree/lease-manager.ts',
    'packages/markdown/src/index.tsx',
  ],
};

function hasCatalogKey(
  catalogs: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  qualifiedKey: string,
): boolean {
  const separator = qualifiedKey.indexOf(':');
  if (separator <= 0) return false;
  const ns = qualifiedKey.slice(0, separator);
  const key = qualifiedKey.slice(separator + 1);
  const dict = catalogs[ns];
  return Boolean(dict && Object.hasOwn(dict, key));
}

export async function checkWorkbenchActions(
  root: string,
  actions?: readonly WorkbenchActionDefinition[],
  catalogsOverride?: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): Promise<string[]> {
  const errors: string[] = [];
  const actionsDir = resolve(root, 'shared/actions');
  const entries = await readdir(actionsDir, { withFileTypes: true });
  const indexSource = await readFile(resolve(actionsDir, 'index.ts'), 'utf8');
  for (const entry of entries) {
    if (
      !entry.isFile() ||
      !entry.name.endsWith('.ts') ||
      entry.name === 'types.ts' ||
      entry.name === 'index.ts' ||
      /\.(?:test|spec)\.ts$/.test(entry.name)
    ) {
      continue;
    }
    const specifier = `./${entry.name.replace(/\.ts$/, '.js')}`;
    if (!indexSource.includes(`'${specifier}'`) && !indexSource.includes(`"${specifier}"`)) {
      errors.push(
        `shared/actions/${entry.name}: domain action module is not aggregated in shared/actions/index.ts.`,
      );
    }
  }

  const resolvedActions =
    actions ??
    (
      (await import(pathToFileURL(resolve(actionsDir, 'index.ts')).href)) as {
        allWorkbenchActions: readonly WorkbenchActionDefinition[];
      }
    ).allWorkbenchActions;
  const catalogs =
    catalogsOverride ??
    (
      (await import(pathToFileURL(resolve(root, 'shared/i18n/index.ts')).href)) as {
        catalogs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
      }
    ).catalogs;

  const seenIds = new Set<string>();
  const seenToolNames = new Set<string>();
  for (const action of resolvedActions) {
    if (!/^[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)+$/u.test(action.id)) {
      errors.push(
        `shared/actions (${action.id}): action id must be dot-qualified (e.g. git.aiCommit).`,
      );
    }
    if (seenIds.has(action.id)) {
      errors.push(`shared/actions (${action.id}): duplicate workbench action id.`);
    }
    seenIds.add(action.id);

    for (const key of [
      action.titleKey,
      action.descriptionKey,
      action.confirm?.titleKey,
      action.confirm?.descriptionKey,
      action.confirm?.confirmLabelKey,
    ]) {
      if (key && !hasCatalogKey(catalogs, key)) {
        errors.push(`shared/actions (${action.id}): unknown i18n message key "${key}".`);
      }
    }

    if (action.exposure.some((item) => item === 'llm')) {
      const toolName = action.llmToolName ?? '';
      if (!/^[a-z][a-z0-9_]{1,63}$/u.test(toolName)) {
        errors.push(
          `shared/actions (${action.id}): llmToolName "${toolName}" must match /^[a-z][a-z0-9_]{1,63}$/.`,
        );
      } else if (seenToolNames.has(toolName)) {
        errors.push(`shared/actions (${action.id}): duplicate llmToolName "${toolName}".`);
      } else {
        seenToolNames.add(toolName);
      }
      if (!action.llmDescription || action.llmDescription.trim().length < 20) {
        errors.push(
          `shared/actions (${action.id}): LLM-exposed action requires a descriptive llmDescription (>= 20 chars, Chinese or English).`,
        );
      }
      if (action.inputShape && Object.keys(action.inputShape).length > 0) {
        const jsonSchema = z.toJSONSchema(z.strictObject(action.inputShape)) as {
          properties?: Record<string, { description?: unknown }>;
        };
        const properties = jsonSchema.properties ?? {};
        for (const field of Object.keys(action.inputShape)) {
          const desc = properties[field]?.description;
          if (typeof desc !== 'string' || desc.trim().length < 4) {
            errors.push(
              `shared/actions (${action.id}): inputShape field "${field}" must provide a non-empty .describe(...) for LLM tool calling.`,
            );
          }
        }
      }
    }
  }
  return errors;
}

export async function checkWorkbenchPlugins(
  root: string,
  manifestsOverride?: readonly PluginManifest[],
  actionsOverride?: readonly WorkbenchActionDefinition[],
  catalogsOverride?: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): Promise<string[]> {
  const errors: string[] = [];
  const pluginsDir = resolve(root, 'shared/plugins');
  const manifestsDir = resolve(pluginsDir, 'manifests');
  const entries = await readdir(manifestsDir, { withFileTypes: true });
  const indexSource = await readFile(resolve(pluginsDir, 'index.ts'), 'utf8');
  const manifestsIndexPath = resolve(manifestsDir, 'index.ts');
  let manifestsIndexSource: string | null = null;
  try {
    manifestsIndexSource = await readFile(manifestsIndexPath, 'utf8');
  } catch {
    manifestsIndexSource = null;
  }
  if (
    manifestsIndexSource !== null &&
    !indexSource.includes("'./manifests/index.js'") &&
    !indexSource.includes('"./manifests/index.js"')
  ) {
    errors.push(
      'shared/plugins/manifests/index.ts: manifests barrel is not aggregated in shared/plugins/index.ts.',
    );
  }
  for (const entry of entries) {
    if (
      !entry.isFile() ||
      !entry.name.endsWith('.ts') ||
      entry.name === 'index.ts' ||
      /\.(?:test|spec)\.ts$/.test(entry.name)
    ) {
      continue;
    }
    const baseSpec = entry.name.replace(/\.ts$/, '.js');
    if (manifestsIndexSource !== null) {
      const localSpecifier = `./${baseSpec}`;
      if (
        !manifestsIndexSource.includes(`'${localSpecifier}'`) &&
        !manifestsIndexSource.includes(`"${localSpecifier}"`)
      ) {
        errors.push(
          `shared/plugins/manifests/${entry.name}: plugin manifest module is not aggregated in shared/plugins/manifests/index.ts.`,
        );
      }
    } else {
      const specifier = `./manifests/${baseSpec}`;
      if (!indexSource.includes(`'${specifier}'`) && !indexSource.includes(`"${specifier}"`)) {
        errors.push(
          `shared/plugins/manifests/${entry.name}: plugin manifest module is not aggregated in shared/plugins/index.ts.`,
        );
      }
    }
  }

  const manifests =
    manifestsOverride ??
    (
      (await import(pathToFileURL(resolve(pluginsDir, 'index.ts')).href)) as {
        allBuiltinPluginManifests: readonly PluginManifest[];
      }
    ).allBuiltinPluginManifests;
  const actions =
    actionsOverride ??
    (
      (await import(pathToFileURL(resolve(root, 'shared/actions/index.ts')).href)) as {
        allWorkbenchActions: readonly WorkbenchActionDefinition[];
      }
    ).allWorkbenchActions;
  const catalogs =
    catalogsOverride ??
    (
      (await import(pathToFileURL(resolve(root, 'shared/i18n/index.ts')).href)) as {
        catalogs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
      }
    ).catalogs;

  const seenPluginIds = new Set<string>();
  const seenViewPaths = new Set<string>();
  const seenPanelIds = new Set<string>();

  for (const manifest of manifests) {
    if (!/^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+$/u.test(manifest.id)) {
      errors.push(`shared/plugins (${manifest.id}): plugin id must be dot-qualified lowercase.`);
    }
    if (seenPluginIds.has(manifest.id)) {
      errors.push(`shared/plugins (${manifest.id}): duplicate plugin id.`);
    }
    seenPluginIds.add(manifest.id);

    if (manifest.tier === 'core' && manifest.toggleable) {
      errors.push(`shared/plugins (${manifest.id}): core plugins must set toggleable=false.`);
    }

    for (const key of [
      manifest.titleKey,
      manifest.descriptionKey,
      manifest.contributes.rail?.labelKey,
    ]) {
      if (key && !hasCatalogKey(catalogs, key)) {
        errors.push(`shared/plugins (${manifest.id}): unknown i18n message key "${key}".`);
      }
    }

    for (const view of manifest.contributes.views ?? []) {
      if (seenViewPaths.has(view.path)) {
        errors.push(
          `shared/plugins (${manifest.id}): duplicate contributed view path "${view.path}".`,
        );
      }
      seenViewPaths.add(view.path);
    }

    for (const panel of manifest.contributes.panels ?? []) {
      if (seenPanelIds.has(panel.panelId)) {
        errors.push(
          `shared/plugins (${manifest.id}): duplicate contributed panelId "${panel.panelId}".`,
        );
      }
      seenPanelIds.add(panel.panelId);
    }
  }

  for (const action of actions) {
    if (action.pluginId && !seenPluginIds.has(action.pluginId)) {
      errors.push(
        `shared/actions (${action.id}): unknown pluginId "${action.pluginId}" not found in builtin plugin manifests.`,
      );
    }
  }

  return errors;
}

export async function checkRuleFiles(
  root: string,
  examplesByRule: Readonly<Record<string, readonly string[]>> = ruleExamples,
): Promise<{ checkedCount: number; errors: string[] }> {
  const errors: string[] = [];
  const agents = await readFile(resolve(root, 'AGENTS.md'), 'utf8');
  const rulesDir = resolve(root, '.claude/rules');
  const entries = (await readdir(rulesDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .sort((a, b) => a.name.localeCompare(b.name));

  const scope = z.object({ paths: z.array(z.string().min(1)).nonempty() }).strict();
  const seenDomains = new Set<string>();

  for (const entry of entries) {
    const domain = entry.name.slice(0, -'.md'.length);
    seenDomains.add(domain);
    const relPath = `.claude/rules/${entry.name}`;
    if (!agents.includes(relPath)) {
      errors.push(`AGENTS.md must link ${relPath}`);
    }
    const source = await readFile(resolve(rulesDir, entry.name), 'utf8');
    if (PROJECT_WIDE_RULES.has(domain)) {
      if (source.startsWith('---')) {
        errors.push(`${relPath}: project-wide rule must not declare paths frontmatter.`);
      }
      continue;
    }

    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source)?.[1];
    if (!frontmatter) {
      errors.push(`Missing paths frontmatter in ${relPath}`);
      continue;
    }
    const doc = parseDocument(frontmatter);
    if (doc.errors.length > 0) {
      errors.push(`Invalid YAML in ${relPath}: ${doc.errors.map((e) => e.message).join('; ')}`);
      continue;
    }
    const parsed = scope.safeParse(doc.toJS());
    if (!parsed.success) {
      errors.push(`Invalid paths schema in ${relPath}: ${parsed.error.message}`);
      continue;
    }
    const examples = examplesByRule[domain] ?? [];
    for (const example of examples) {
      try {
        await access(resolve(root, example));
      } catch {
        errors.push(`${relPath}: example file ${example} does not exist.`);
        continue;
      }
      if (!parsed.data.paths.some((pattern) => matchesGlob(example, pattern))) {
        errors.push(`${relPath} does not cover ${example}`);
      }
    }
  }

  for (const required of PROJECT_WIDE_RULES) {
    if (!seenDomains.has(required)) {
      errors.push(`Missing project-wide rule .claude/rules/${required}.md`);
    }
  }

  return { checkedCount: entries.length, errors };
}

const FRONTEND_TEST_FILE_RE = /\.(?:test|spec)\.[cm]?tsx?$/;
const FRONTEND_COLOCATED_TEST_DIR_RE = /^frontend\/src\/(?:.+\/)?__tests__\/[^/]+$/;

export function checkFrontendTestPlacement(
  entries: readonly { readonly relPath: string; readonly name: string }[],
): string[] {
  const errors: string[] = [];
  for (const entry of entries) {
    const relPath = entry.relPath.replaceAll('\\', '/');
    if (!relPath.startsWith('frontend/src/') || !FRONTEND_TEST_FILE_RE.test(entry.name)) {
      continue;
    }
    const isNestedTestsDir = relPath.includes('/__tests__/__tests__/');
    if (isNestedTestsDir || !FRONTEND_COLOCATED_TEST_DIR_RE.test(relPath)) {
      const parentDir = dirname(relPath).replaceAll('\\', '/');
      errors.push(
        `${relPath}: frontend test files must live directly inside a colocated __tests__/ directory (e.g. ${parentDir}/__tests__/${entry.name}).`,
      );
    }
  }
  return errors;
}

const ROOT_TEST_FILE_RE = /^tests\/[^/]+\.test\.m?ts$/;

export function checkRootTestPlacement(
  entries: readonly { readonly relPath: string; readonly name: string }[],
): string[] {
  const errors: string[] = [];
  for (const entry of entries) {
    const relPath = entry.relPath.replaceAll('\\', '/');
    if (ROOT_TEST_FILE_RE.test(relPath)) {
      errors.push(
        `${relPath}: test files must not be placed directly under tests/ root; move it into the corresponding domain subdirectory (e.g. tests/<domain>/${entry.name}).`,
      );
    }
  }
  return errors;
}

export async function checkTestsRootDirectory(root: string): Promise<string[]> {
  const entries = (await readdir(resolve(root, 'tests'), { withFileTypes: true }))
    .filter((entry) => !entry.isDirectory())
    .map((entry) => ({ relPath: `tests/${entry.name}`, name: entry.name }))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));
  return checkRootTestPlacement(entries);
}

export async function runArchitectureSelfTest(): Promise<void> {
  const tempRoot = await mkdtemp(join(tmpdir(), 'atelier-arch-selftest-'));
  try {
    const write = async (rel: string, content: string) => {
      const full = join(tempRoot, rel);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content);
    };
    await write(
      'AGENTS.md',
      '# Agents\n- .claude/rules/technical-decisions.md\n- .claude/rules/repo-structure.md\n- .claude/rules/genui.md\n',
    );
    await write('.claude/rules/technical-decisions.md', '# Decisions\n');
    await write('.claude/rules/repo-structure.md', '# Project-wide rule\n');
    await write(
      '.claude/rules/genui.md',
      '---\npaths:\n  - "shared/ui-catalog/**/*"\n---\n# GenUI\n',
    );
    await write('.claude/rules/unlinked.md', '---\npaths:\n  - "server/**/*"\n---\n# Unlinked\n');
    await write('shared/ui-catalog/catalog.ts', 'export {};\n');

    const ruleRes = await checkRuleFiles(tempRoot, {
      genui: ['shared/ui-catalog/catalog.ts'],
    });
    assert.equal(ruleRes.checkedCount, 4);
    assert.ok(
      ruleRes.errors.some((e) => e.includes('.claude/rules/unlinked.md')),
      `expected unlinked rule error, got ${JSON.stringify(ruleRes.errors)}`,
    );

    const placementErrors = checkFrontendTestPlacement([
      {
        relPath: 'frontend/src/features/demo/__tests__/good.test.ts',
        name: 'good.test.ts',
      },
      {
        relPath: 'frontend/src/features/demo/__tests__/good.browser.test.tsx',
        name: 'good.browser.test.tsx',
      },
      {
        relPath: 'frontend/src/__tests__/root.test.ts',
        name: 'root.test.ts',
      },
      {
        relPath: 'frontend/src/features/demo/flat.test.ts',
        name: 'flat.test.ts',
      },
      {
        relPath: 'frontend/src/features/demo/flat.browser.test.ts',
        name: 'flat.browser.test.ts',
      },
      {
        relPath: 'frontend/src/features/demo/__tests__/nested/deep.test.ts',
        name: 'deep.test.ts',
      },
      {
        relPath: 'frontend/src/features/demo/__tests__/__tests__/dup.test.ts',
        name: 'dup.test.ts',
      },
      {
        relPath: 'frontend/src/features/demo/runtime.ts',
        name: 'runtime.ts',
      },
    ]);
    assert.equal(
      placementErrors.length,
      4,
      `expected 4 frontend test placement errors, got ${JSON.stringify(placementErrors)}`,
    );
    assert.ok(placementErrors.some((e) => e.includes('flat.test.ts')));
    assert.ok(placementErrors.some((e) => e.includes('flat.browser.test.ts')));
    assert.ok(placementErrors.some((e) => e.includes('deep.test.ts')));
    assert.ok(placementErrors.some((e) => e.includes('dup.test.ts')));

    await write('tests/agent/good.test.ts', 'export {};\n');
    await write('tests/flat.test.ts', 'export {};\n');
    await write('tests/flat-esm.test.mts', 'export {};\n');
    const rootTestErrors = await checkTestsRootDirectory(tempRoot);
    assert.equal(
      rootTestErrors.length,
      2,
      `expected 2 root test placement errors, got ${JSON.stringify(rootTestErrors)}`,
    );
    assert.ok(rootTestErrors.some((e) => e.includes('tests/flat.test.ts')));
    assert.ok(rootTestErrors.some((e) => e.includes('tests/flat-esm.test.mts')));

    console.log('Architecture self-test passed.');
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

export async function runArchitectureCheck(
  root: string = defaultRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{ errors: string[]; summary: string }> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(root);
  const errors: string[] = [];
  const claude = await snapshot.readText(resolve(root, 'CLAUDE.md'));
  if (!/^@AGENTS\.md$/m.test(claude)) {
    errors.push('CLAUDE.md must load the project-wide instructions');
  }
  const ruleCheck = await checkRuleFiles(root);
  errors.push(...ruleCheck.errors);

  // Workbench code is authored in TypeScript. Platform manifests and built assets have their own formats.
  const sourceDirs = [
    'desktop',
    'server',
    'shared',
    'frontend/src',
    'scripts',
    'packages/markdown/src',
    'packages/markdown/scripts',
  ];
  const dirLists = await Promise.all(sourceDirs.map((dir) => snapshot.walkDir(dir)));
  const frontendEntries = dirLists[sourceDirs.indexOf('frontend/src')] ?? [];
  errors.push(...checkFrontendTestPlacement(frontendEntries));
  for (const entries of dirLists) {
    for (const entry of entries) {
      if (
        entry.relPath.startsWith('server/assets/builtin-skills/') &&
        entry.name.endsWith('.mjs')
      ) {
        // Built-in Agent skill scripts are standalone zero-dependency Node ESM assets executed directly without tsx.
        continue;
      }
      if (/\.[cm]?jsx?$/.test(entry.name)) {
        errors.push(`Use TypeScript source for ${entry.relPath}`);
      }
    }
  }

  const [actionsMod, catalogsMod] = await Promise.all([
    import(pathToFileURL(resolve(root, 'shared/actions/index.ts')).href) as Promise<{
      allWorkbenchActions: readonly WorkbenchActionDefinition[];
    }>,
    import(pathToFileURL(resolve(root, 'shared/i18n/index.ts')).href) as Promise<{
      catalogs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    }>,
  ]);

  const [importErrors, dbErrors, actionErrors, pluginErrors, rootTestErrors] = await Promise.all([
    checkImportBoundaries(root, snapshot),
    checkDatabaseBoundaries(root, snapshot),
    checkWorkbenchActions(root, actionsMod.allWorkbenchActions, catalogsMod.catalogs),
    checkWorkbenchPlugins(root, undefined, actionsMod.allWorkbenchActions, catalogsMod.catalogs),
    checkTestsRootDirectory(root),
  ]);
  errors.push(...importErrors, ...dbErrors, ...actionErrors, ...pluginErrors, ...rootTestErrors);
  const { auditReachability } = await import('./agent-interop/reachability.mjs');
  const inventory = auditReachability(resolve(root, 'examples/plugins'));
  for (const { owner, name, reason } of inventory.failures)
    errors.push('Agent tool ' + owner + '/' + name + ': ' + reason);

  return {
    errors,
    summary: `Checked ${ruleCheck.checkedCount} rule files, agent tool reachability, workbench action & plugin registries, source and import boundaries, and database access sites.`,
  };
}

async function main() {
  if (process.argv.includes('--self-test')) {
    await runArchitectureSelfTest();
    return;
  }
  const { errors, summary } = await runArchitectureCheck(defaultRoot);
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(summary);
}

if (import.meta.main) await main();
