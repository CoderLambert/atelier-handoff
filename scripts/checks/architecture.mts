/**
 * @file 检查项目架构规则、共享动作注册完整性与源码边界。
 * @implementation 验证规则引用、路径范围与源码扩展名，校验 shared/actions 领域文件聚合、ID/词条/中英文工具描述及 inputShape 参数描述，并执行导入与数据库边界检查。
 * @updated 2026-12-21T08:35:00-08:00
 */
import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import { matchesGlob, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import type { WorkbenchActionDefinition } from '#shared/actions/types.js';
import type { PluginManifest } from '#shared/plugins/types.js';
import { checkImportBoundaries } from './import-boundaries.mjs';
import { checkDatabaseBoundaries } from './database-boundaries.mjs';

const defaultRoot = fileURLToPath(new URL('../../', import.meta.url));
const rules = {
  frontend: ['frontend/src/app/workspace/workspace.tsx', 'packages/markdown/src/index.tsx'],
  'component-ui': [
    'frontend/src/components/ui/dialog.tsx',
    'frontend/src/features/chat/composer/composer.tsx',
    'frontend/src/styles.css',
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
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.ts') || /\.(?:test|spec)\.ts$/.test(entry.name)) {
      continue;
    }
    const specifier = `./manifests/${entry.name.replace(/\.ts$/, '.js')}`;
    if (!indexSource.includes(`'${specifier}'`) && !indexSource.includes(`"${specifier}"`)) {
      errors.push(
        `shared/plugins/manifests/${entry.name}: plugin manifest module is not aggregated in shared/plugins/index.ts.`,
      );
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


export async function checkMaturePlatformGuardrails(root: string): Promise<string[]> {
  const errors: string[] = [];

  const scanDir = async (
    relDir: string,
    matcher: (fileRel: string, content: string) => void,
  ): Promise<void> => {
    const base = resolve(root, relDir);
    const entries = await readdir(base, { withFileTypes: true, recursive: true });
    for (const entry of entries) {
      if (!entry.isFile() || !/\.(?:ts|tsx|mts)$/.test(entry.name)) continue;
      if (/\.(?:test|spec)\.(?:ts|tsx|mts)$/.test(entry.name)) continue;
      const absPath = resolve(entry.parentPath, entry.name);
      const fileRel = relative(root, absPath).replace(/\\/gu, '/');
      const content = await readFile(absPath, 'utf8');
      matcher(fileRel, content);
    }
  };

  // 1. Forbid deprecated Monaco deltaDecorations in production frontend source.
  await scanDir('frontend/src', (fileRel, content) => {
    if (/\bdeltaDecorations\s*\(/.test(content) || /\.deltaDecorations\b/.test(content)) {
      errors.push(
        `${fileRel}: deprecated Monaco API "deltaDecorations" is forbidden; use editor.createDecorationsCollection().`,
      );
    }
  });

  // 2. Forbid raw node:fs / fs / node:fs/promises watch() in server/runtime (must use chokidar).
  await scanDir('server/runtime', (fileRel, content) => {
    const hasNamedFsWatch =
      /import\s*\{[^}]*\bwatch\b[^}]*\}\s*from\s*['"](?:node:)?fs(?:\/promises)?['"]/.test(
        content,
      );
    const nsMatch =
      /import\s+(?:\*\s+as\s+)?(\w+)\s+from\s*['"](?:node:)?fs(?:\/promises)?['"]/.exec(
        content,
      );
    const hasNamespaceFsWatch = Boolean(
      nsMatch?.[1] && new RegExp(`\\b${nsMatch[1]}\\.watch\\s*\\(`).test(content),
    );
    if (hasNamedFsWatch || hasNamespaceFsWatch) {
      errors.push(
        `${fileRel}: raw node:fs watch() is forbidden in server/runtime; use chokidar for atomic-save safe file watching.`,
      );
    }
  });

  return errors;
}

async function main() {
  const claude = await readFile(resolve(defaultRoot, 'CLAUDE.md'), 'utf8');
  assert.match(claude, /^@AGENTS\.md$/m, 'CLAUDE.md must load the project-wide instructions');
  const agents = await readFile(resolve(defaultRoot, 'AGENTS.md'), 'utf8');
  const decisions = await readFile(
    resolve(defaultRoot, '.claude/rules/technical-decisions.md'),
    'utf8',
  );
  assert.ok(
    !decisions.startsWith('---') && agents.includes('.claude/rules/technical-decisions.md'),
    'Architecture research guidance must apply project-wide',
  );
  const scope = z.object({ paths: z.array(z.string().min(1)).nonempty() }).strict();
  for (const [domain, examples] of Object.entries(rules)) {
    const path = `.claude/rules/${domain}.md`;
    assert.ok(agents.includes(path), `AGENTS.md must link ${path}`);
    const source = await readFile(resolve(defaultRoot, path), 'utf8');
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source)?.[1];
    assert.ok(frontmatter, `Missing paths frontmatter in ${path}`);
    const doc = parseDocument(frontmatter);
    assert.equal(doc.errors.length, 0, `Invalid YAML in ${path}`);
    const { paths } = scope.parse(doc.toJS());
    for (const example of examples) {
      await access(resolve(defaultRoot, example));
      assert.ok(
        paths.some((pattern) => matchesGlob(example, pattern)),
        `${path} does not cover ${example}`,
      );
    }
  }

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
  for (const dir of sourceDirs) {
    const base = resolve(defaultRoot, dir);
    const entries = await readdir(base, { withFileTypes: true, recursive: true });
    for (const entry of entries) {
      if (entry.isFile() && /\.[cm]?jsx?$/.test(entry.name)) {
        throw new Error(
          `Use TypeScript source for ${relative(defaultRoot, resolve(entry.parentPath, entry.name))}`,
        );
      }
    }
  }
  const errors = [
    ...(await checkImportBoundaries(defaultRoot)),
    ...(await checkDatabaseBoundaries(defaultRoot)),
    ...(await checkWorkbenchActions(defaultRoot)),
    ...(await checkWorkbenchPlugins(defaultRoot)),
    ...(await checkMaturePlatformGuardrails(defaultRoot)),
  ];
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    `Checked ${Object.keys(rules).length} rule scopes, workbench action & plugin registries, source and import boundaries, and database access sites.`,
  );
}

if (import.meta.main) await main();
