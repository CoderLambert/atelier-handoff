/**
 * @file 检查桌面宿主、运行时及共享契约的静态模块边界。
 * @implementation 解析导入与重导出，报告 shared/actions 纯声明白名单、SRP 复合命名（-and-）、禁止 export * 通配重导出、插件越界导入、同 feature 自穿透、宿主直调 localStorage、shared Schema/interface 重复定义及三级行数治理（循环依赖由 .dependency-cruiser.cjs no-circular 负责）。
 * @updated 2026-12-27T03:25:00-06:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';

const sourceDirs = [
  'desktop',
  'server',
  'shared',
  'frontend/src',
  'scripts',
  'packages/markdown/src',
  'packages/markdown/scripts',
];
const configSchema = z.object({
  compilerOptions: z.object({
    paths: z.record(z.string(), z.array(z.string())).default({}),
  }),
});
const inDirectory = (file: string, directory: string) => file.startsWith(`${directory}/`);
const isFrontend = (file: string) =>
  inDirectory(file, 'frontend/src') || inDirectory(file, 'packages/markdown/src');
const isHost = (file: string) => inDirectory(file, 'desktop/host');
const isTest = (file: string) =>
  /\.(?:test|spec)\.[cm]?tsx?$/.test(file) || file.startsWith('frontend/src/test-utils/');
const runtimeModule = (specifier: string) =>
  specifier.startsWith('node:') ||
  isBuiltin(specifier) ||
  /^(?:electron|@electron\/remote)(?:\/|$)/.test(specifier);

/** Tier 1 (info): soft line-count warning threshold for general source files. */
export const SOFT_LINE_LIMIT = 550;

/** Tier 2 (ratchet): baseline ceiling for general source files; no new >800-line files allowed. */
export const RATCHET_LINE_LIMIT = 800;

/** Tier 3 (hard cap): strict upper bound for unbaselined source files. */
export const HARD_LINE_LIMIT = 1200;

/** Explicit exemptions for pure declarative files (catalogs, migrations, protocol maps). */
export const DECLARATIVE_LINE_LIMIT_EXEMPTIONS: readonly RegExp[] = [
  /^shared\/i18n\/catalogs\//,
  /^server\/db\/migrations\//,
  /^shared\/desktop-rpc\//,
  /^shared\/actions\//,
  /^shared\/plugins\/manifests\//,
  /^shared\/lsp\/language-descriptors\.ts$/,
  /^server\/modules\/editor-extensions\/curated-tools-lock\.ts$/,
  /^shared\/editor-extensions\/catalog-lsp\.ts$/,
];

/**
 * Only-shrink ratchet baseline for legacy files > 800 lines not already governed by FILE_LINE_LIMITS.
 * Existing files cannot grow beyond their recorded line count; new files > 800 lines are rejected.
 */
export const LEGACY_LARGE_FILE_LIMITS: Readonly<Record<string, number>> = {};

/**
 * Only-shrink ratchet baseline for hardcoded `'atelier.*'` literals in
 * `frontend/src/app/workspace/**` and `frontend/src/app/panels/**` (excluding `registry.ts`).
 */
export const HOST_ATELIER_LITERAL_RE = /['"]atelier\.[a-z0-9-]+(?::[^'"]*)?['"]/g;
export const HOST_ATELIER_LITERAL_LIMITS: Readonly<Record<string, number>> = {
  'frontend/src/app/panels/browser-panel.tsx': 2,
  'frontend/src/app/panels/git-board-request.ts': 2,
  'frontend/src/app/panels/git-panel.tsx': 1,
  'frontend/src/app/panels/panel-host.tsx': 1,
  'frontend/src/app/panels/plan-panel.tsx': 1,
  'frontend/src/app/panels/schedule-panel-view.ts': 1,
  'frontend/src/app/panels/schedule-panel.tsx': 1,
  'frontend/src/app/panels/use-workspace-panel-intent.ts': 2,
  'frontend/src/app/panels/use-workspace-panel-triggers.ts': 3,
  'frontend/src/app/panels/use-workspace-panel.ts': 27,
  'frontend/src/app/panels/use-workspace-plan-panel.ts': 3,
  'frontend/src/app/panels/workspace-right-panel.tsx': 1,
  'frontend/src/app/workspace/activity-rail.tsx': 6,
  'frontend/src/app/workspace/use-plugin-fallback-guard.ts': 3,
  'frontend/src/app/workspace/use-shortcuts.ts': 7,
  'frontend/src/app/workspace/use-workbench-plugin-bridge.ts': 15,
  'frontend/src/app/workspace/use-workspace-context.ts': 1,
  'frontend/src/app/workspace/use-workspace-rail-panel-toggle.ts': 6,
  'frontend/src/app/workspace/workspace-panel-slots.tsx': 2,
  'frontend/src/app/workspace/workspace.tsx': 15,
};

export function evaluateHostAtelierLiterals(relFile: string, source: string): string | undefined {
  if (
    relFile === 'frontend/src/app/panels/registry.ts' ||
    isTest(relFile) ||
    (!relFile.startsWith('frontend/src/app/workspace/') &&
      !relFile.startsWith('frontend/src/app/panels/'))
  ) {
    return undefined;
  }
  const matches = source.match(HOST_ATELIER_LITERAL_RE);
  const count = matches ? matches.length : 0;
  if (count === 0) return undefined;
  const baseline = Object.hasOwn(HOST_ATELIER_LITERAL_LIMITS, relFile)
    ? (HOST_ATELIER_LITERAL_LIMITS[relFile] ?? 0)
    : 0;
  if (count > baseline) {
    return `${relFile}: has ${count} hardcoded 'atelier.*' literal(s), exceeding ratchet baseline ${baseline} (use PanelManifest helpers in frontend/src/app/panels/registry.ts instead)`;
  }
  return undefined;
}

const FILE_LINE_LIMITS: Readonly<Record<string, number>> = {
  'server/app.ts': 360,
  'shared/types.ts': 220,
  'server/infra/skills/package-execution.ts': 320,
  'server/modules/terminal/manager.ts': 25,
  'server/modules/gateway/search.ts': 45,
  'server/modules/search/hosted.ts': 25,
  'server/modules/search/router.ts': 500,
  'server/modules/git/development-worktrees.ts': 600,
  'server/modules/git/commit-journal.ts': 560,
  'desktop/browser/controller.mts': 40,
  'frontend/src/app/workspace/workspace.tsx': 550,
  'frontend/src/app/panels/use-workspace-panel.ts': 550,
  'frontend/src/app/browser/desktop-browser.tsx': 430,
  'frontend/src/app/sidebar/sidebar.tsx': 400,
  'frontend/src/app/browser/downloads.tsx': 520,
  'desktop/host/git/merge.mts': 360,
  'desktop/host/git/branch.mts': 220,
  'desktop/channels/telegram/adapter.mts': 580,
  'desktop/channels/telegram/menu-commands.mts': 230,
  'frontend/src/features/chat/composer/composer.tsx': 730,
  'frontend/src/features/chat/conversation.tsx': 315,
  'frontend/src/features/extensions/editor.tsx': 70,
  'frontend/src/features/extensions/picker/picker.tsx': 580,
  'frontend/src/features/schedules/form.tsx': 420,
  'frontend/src/features/schedules/script-form.tsx': 400,
  'frontend/src/features/git/multi-commit/editor.tsx': 410,
  'frontend/src/features/git/views.tsx': 440,
  'frontend/src/features/git/files/reader.tsx': 400,
  'frontend/src/features/inspector/settings/page.tsx': 480,
  'frontend/src/features/inspector/settings/gateway-form.tsx': 360,
  'frontend/src/features/inspector/settings/providers-card.tsx': 300,
  'frontend/src/features/sidebar/sidebar-preferences.ts': 70,
  'frontend/src/features/sidebar/storage.ts': 300,
  'frontend/src/features/sidebar/sort.ts': 240,
  'frontend/src/features/sidebar/reorder.ts': 240,
  'server/modules/schedules/scheduler.ts': 410,
  'server/modules/providers/anthropic-bridge.ts': 260,
  'desktop/main.mts': 340,
};

const ROOT_FILE_ALLOWLIST: Readonly<
  Record<string, { markerDir: string; allowed: ReadonlySet<string> }>
> = {
  'desktop/channels': {
    markerDir: 'desktop/channels/telegram',
    allowed: new Set([
      'channel-manager.mts',
      'channels-ipc.mts',
      'config-store.mts',
      'pairing-guard.mts',
      'remote-rebuild.mts',
      'runtime-error.mts',
      'secret-store.mts',
      'server-client-types.mts',
      'server-client.mts',
      'session-router.mts',
      'types.mts',
    ]),
  },
  'desktop/host': {
    markerDir: 'desktop/host/rpc',
    allowed: new Set(['credential-store.mts', 'i18n.mts']),
  },
  'frontend/src/app': {
    markerDir: 'frontend/src/app/workspace',
    allowed: new Set([
      'drafts.ts',
      'drafts.test.ts',
      'events.ts',
      'events.test.ts',
      'projects.tsx',
      'storage-keys.ts',
      'store.ts',
      'types.ts',
    ]),
  },
  shared: {
    markerDir: 'shared/desktop',
    allowed: new Set([
      'agents.ts',
      'errors.ts',
      'schedules.ts',
      'shortcuts.ts',
      'terminal.ts',
      'text-enhancement.ts',
      'types.ts',
      'voice.ts',
    ]),
  },
  server: {
    markerDir: 'server/infra',
    allowed: new Set([
      'app.ts',
      'client-assets.ts',
      'data-migration.ts',
      'data-owner.ts',
      'diagnostics.ts',
      'main.ts',
      'migrate-data.ts',
      'store.ts',
    ]),
  },
  'server/modules/channels': {
    markerDir: 'server/modules/channels/telegram',
    allowed: new Set([
      'deletion-participant.ts',
      'index.ts',
      'mobile-approvals.ts',
      'route-session.ts',
      'session-routing.ts',
      'voice-transcribe.ts',
    ]),
  },
  'server/modules/runs': {
    markerDir: 'server/modules/runs/sdk',
    allowed: new Set([
      'accepted-message.ts',
      'context-usage.ts',
      'controls.ts',
      'create-run.ts',
      'execution-policy.ts',
      'execution-slots.ts',
      'index.ts',
      'load-message-context.ts',
      'message-input.ts',
      'message-queue.ts',
      'prepare-run-scope.ts',
      'recovery.ts',
      'run-environment.ts',
      'run-execution-scope.ts',
      'run-outcome.ts',
      'run-process-owner.ts',
      'run-transcript-ledger.ts',
      'schedule-dispatch.ts',
      'start-accepted-run.ts',
      'transcript.ts',
      'usage.ts',
    ]),
  },
  'frontend/src/features/inspector': {
    markerDir: 'frontend/src/features/inspector/settings',
    allowed: new Set([
      'browser-approval.test.ts',
      'channel-session-settings.tsx',
      'channel-settings.tsx',
      'collections.tsx',
      'desktop-browser-status.test.ts',
      'diff-model.ts',
      'diff-view.test.ts',
      'diff-view.tsx',
      'hosted-search-options.test.ts',
      'hosted-search-options.ts',
      'index.tsx',
      'inspector-simplification.test.ts',
      'inspector.test.ts',
      'markdown-frontmatter.test.ts',
      'notification-settings.tsx',
      'permission-dialog.tsx',
      'provider-presets.test.ts',
      'provider-presets.ts',
      'request-timings.tsx',
      'run-inspector-dialogs.tsx',
      'run-trace-facts.ts',
      'run-trace.tsx',
      'shared.tsx',
      'shell-highlight.ts',
      'subagent-progress-model.ts',
      'subagent-progress.tsx',
      'subagents.test.ts',
      'task-planning-settings.tsx',
      'voice-stt-options.test.ts',
      'voice-stt-options.ts',
      'workspace-layout-form.tsx',
      'workspace-panels.test.ts',
      'workspace-state.test.ts',
    ]),
  },
  'frontend/src/features/git': {
    markerDir: 'frontend/src/features/git/multi-commit',
    allowed: new Set([
      'board.tsx',
      'branch-dialogs.tsx',
      'code-selection.ts',
      'commit-area.tsx',
      'commit-dialog.tsx',
      'commit-dialogs.tsx',
      'context-menu.tsx',
      'coords.ts',
      'create-development-session.tsx',
      'diff-model.ts',
      'diff.test.ts',
      'diff.tsx',
      'index.tsx',
      'open-file.ts',
      'quick-commit-dialog.tsx',
      'quick-commit.test.ts',
      'repository-dialog.tsx',
      'repository-preference.ts',
      'session-worktree.tsx',
      'stash-panel.tsx',
      'state-banner.tsx',
      'sync-button.tsx',
      'views.tsx',
      'worktrees.tsx',
    ]),
  },
  'frontend/src/features/extensions': {
    markerDir: 'frontend/src/features/extensions/picker',
    allowed: new Set([
      'api.ts',
      'catalog-controls.test.ts',
      'catalog.tsx',
      'components.tsx',
      'editor.tsx',
      'extension-detail.test.ts',
      'global-skill-browser.test.ts',
      'index.tsx',
      'legacy-skill-copy.tsx',
      'markdown-extension-form.tsx',
      'market.tsx',
      'public-import-browser.test.ts',
      'public-import.tsx',
      'scoped-extension-mutation.test.ts',
      'session-skills.tsx',
      'skillhub-market.tsx',
      'use-session-skills.ts',
      'validation.ts',
    ]),
  },
  'frontend/src/features/chat': {
    markerDir: 'frontend/src/features/chat/composer',
    allowed: new Set([
      'attachment-preview.tsx',
      'automatic-approval.test.ts',
      'chat-web-link-dialog.tsx',
      'conversation.tsx',
      'document-attachments.test.ts',
      'index.tsx',
      'markdown.tsx',
      'mode-selector.tsx',
      'selection-quote-model.ts',
      'selection-quote.tsx',
      'session-tree.test.ts',
      'side-chat-toggle.tsx',
      'sidebar-projects.test.ts',
      'staged-attachments.ts',
      'standalone-session.test.ts',
      'use-auto-follow-scroll.ts',
      'use-composer-keymap.ts',
      'voice-input-button.tsx',
      'voice-recorder.ts',
    ]),
  },
};

function literal(node: t.Node | null | undefined): string | undefined {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0)
    return node.quasis[0]?.value.cooked ?? undefined;
  return undefined;
}

const featureOwner = (file: string): string | undefined =>
  /^frontend\/src\/features\/([^/]+)\//.exec(file)?.[1];
const isFeatureIndex = (file: string): boolean =>
  /^frontend\/src\/features\/[^/]+\/index\.tsx?$/.test(file);
const serverModuleOwner = (file: string): string | undefined =>
  /^server\/modules\/([^/]+)\//.exec(file)?.[1];
const isServerModuleIndex = (file: string): boolean =>
  /^server\/modules\/[^/]+\/index\.ts$/.test(file);

function analyzeSource(
  source: string,
  filename: string,
): {
  references: { specifier: string; line: number }[];
  typeEscapes: { kind: string; line: number }[];
  exportAllLines: number[];
} {
  const tree = parse(source, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: filename.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
  const references: { specifier: string; line: number }[] = [];
  const typeEscapes: { kind: string; line: number }[] = [];
  const exportAllLines: number[] = [];
  const reportedAsAny = new Set<t.Node>();
  t.traverseFast(tree, (node) => {
    if (t.isTSAsExpression(node) && t.isTSAnyKeyword(node.typeAnnotation)) {
      reportedAsAny.add(node.typeAnnotation);
      typeEscapes.push({ kind: 'as any', line: node.loc?.start.line ?? 1 });
    } else if (t.isTSAnyKeyword(node) && !reportedAsAny.has(node)) {
      typeEscapes.push({ kind: 'any', line: node.loc?.start.line ?? 1 });
    }
    let argument: t.Node | null | undefined;
    if (t.isExportAllDeclaration(node)) {
      exportAllLines.push(node.loc?.start.line ?? 1);
      argument = node.source;
    } else if (t.isImportDeclaration(node) || t.isExportNamedDeclaration(node)) {
      if (
        t.isExportNamedDeclaration(node) &&
        node.specifiers.some((spec) => t.isExportNamespaceSpecifier(spec))
      ) {
        exportAllLines.push(node.loc?.start.line ?? 1);
      }
      argument = node.source;
    } else if (t.isImportExpression(node)) argument = node.source;
    else if (t.isTSImportType(node)) argument = node.argument;
    else if (t.isTSExternalModuleReference(node)) argument = node.expression;
    else if (
      t.isCallExpression(node) &&
      (t.isIdentifier(node.callee, { name: 'require' }) ||
        (t.isMemberExpression(node.callee) &&
          t.isIdentifier(node.callee.object, { name: 'require' }) &&
          t.isIdentifier(node.callee.property, { name: 'resolve' })))
    )
      argument = node.arguments[0];
    const specifier = literal(argument);
    if (specifier !== undefined) references.push({ specifier, line: node.loc?.start.line ?? 1 });
  });
  for (const comment of tree.comments ?? []) {
    const match = /@ts-(?:ignore|expect-error|nocheck)\b/.exec(comment.value);
    if (match) {
      typeEscapes.push({ kind: match[0], line: comment.loc?.start.line ?? 1 });
    }
  }
  return { references, typeEscapes, exportAllLines };
}

export interface LineLimitEvaluation {
  error?: string;
  softWarning?: string;
  tier?: 'governed' | 'hard' | 'ratchet' | 'info';
}

export function evaluateLineLimit(
  file: string,
  lines: number,
  legacyLimits: Readonly<Record<string, number>> = LEGACY_LARGE_FILE_LIMITS,
): LineLimitEvaluation {
  if (Object.hasOwn(FILE_LINE_LIMITS, file)) {
    const governedLimit = FILE_LINE_LIMITS[file];
    if (governedLimit !== undefined && lines > governedLimit) {
      return {
        error: `${file}: ${lines} lines exceeds the ${governedLimit}-line boundary.`,
        tier: 'governed',
      };
    }
    return { tier: 'governed' };
  }

  const actionLimit =
    !isTest(file) && inDirectory(file, 'shared/actions') && file !== 'shared/actions/types.ts'
      ? 120
      : undefined;
  const scopedLimit = actionLimit ?? (inDirectory(file, 'server/http') ? 350 : undefined);
  if (scopedLimit !== undefined) {
    if (lines > scopedLimit) {
      return {
        error: `${file}: ${lines} lines exceeds the ${scopedLimit}-line boundary.`,
        tier: 'governed',
      };
    }
    return { tier: 'governed' };
  }

  if (!isTest(file) && /^scripts\/checks\/[^/]+\.mts$/.test(file)) {
    if (lines > RATCHET_LINE_LIMIT) {
      return {
        tier: 'info',
        softWarning: `${file}: ${lines} lines (scripts/checks soft threshold ${RATCHET_LINE_LIMIT}; consider splitting)`,
      };
    }
    return {};
  }

  const isDeclarative = DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((pattern) => pattern.test(file));
  if (isTest(file) || isDeclarative || inDirectory(file, 'scripts')) {
    return {};
  }

  if (Object.hasOwn(legacyLimits, file)) {
    const baseline = legacyLimits[file];
    if (baseline !== undefined && lines > baseline) {
      return {
        error: `${file}: ${lines} lines exceeds the ${baseline}-line legacy ratchet baseline.`,
        tier: lines > HARD_LINE_LIMIT ? 'hard' : 'ratchet',
      };
    }
    if (lines > HARD_LINE_LIMIT) return { tier: 'hard' };
    if (lines > RATCHET_LINE_LIMIT) return { tier: 'ratchet' };
    if (lines > SOFT_LINE_LIMIT) {
      return {
        tier: 'info',
        softWarning: `${file}: ${lines} lines (soft threshold ${SOFT_LINE_LIMIT}; consider splitting by responsibility)`,
      };
    }
    return {};
  }

  if (lines > HARD_LINE_LIMIT) {
    return {
      error: `${file}: ${lines} lines exceeds the ${HARD_LINE_LIMIT}-line hard limit.`,
      tier: 'hard',
    };
  }
  if (lines > RATCHET_LINE_LIMIT) {
    return {
      error: `${file}: ${lines} lines exceeds the ${RATCHET_LINE_LIMIT}-line baseline ratchet; split by responsibility instead of adding new >${RATCHET_LINE_LIMIT}-line files.`,
      tier: 'ratchet',
    };
  }
  if (lines > SOFT_LINE_LIMIT) {
    return {
      tier: 'info',
      softWarning: `${file}: ${lines} lines (soft threshold ${SOFT_LINE_LIMIT}; consider splitting by responsibility)`,
    };
  }
  return {};
}

/**
 * Enforce Single Responsibility Principle on source filenames:
 * reject compound "-and-" filenames (excluding test/spec files), including declarative catalogs and plugin sources.
 */
export function evaluateSrpFileName(file: string): string | undefined {
  if (isTest(file)) return undefined;
  const basename = file.slice(file.lastIndexOf('/') + 1);
  if (/-and-/.test(basename)) {
    return `${file}: compound "-and-" filename violates Single Responsibility Principle; split into dedicated single-purpose modules.`;
  }
  return undefined;
}

const HOST_INTERNAL_ALIAS_RE = /^(?:@(?:shared|features|components)?\/|#(server|shared|desktop)\/)/;

/**
 * Enforce plugin isolation boundaries inside examples/plugins/<name>/src/:
 * disallow relative imports that escape the plugin root directory and disallow host internal aliases.
 */
export function evaluatePluginImportSpecifier(
  pluginDirAbs: string,
  fileAbs: string,
  relFile: string,
  specifier: string,
  line: number,
): string | undefined {
  if (isTest(relFile)) return undefined;
  const clean = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
  if (HOST_INTERNAL_ALIAS_RE.test(clean)) {
    return `${relFile}:${line}: ${JSON.stringify(specifier)}: plugin source cannot import host internal alias; use @atelier/plugin-sdk*.`;
  }
  if (clean.startsWith('.')) {
    const resolvedTarget = resolve(dirname(fileAbs), clean);
    const relToPlugin = relative(pluginDirAbs, resolvedTarget).split('\\').join('/');
    if (relToPlugin === '..' || relToPlugin.startsWith('../') || isAbsolute(relToPlugin)) {
      return `${relFile}:${line}: ${JSON.stringify(specifier)}: plugin relative import escapes plugin root; import from @atelier/plugin-sdk* instead.`;
    }
  }
  return undefined;
}

/**
 * Forbid frontend/src/features/<name>/** (non-test) from importing its own feature via `@features/<name>/*`.
 */
export function evaluateFeatureSelfImport(
  relFile: string,
  specifier: string,
  line: number,
): string | undefined {
  if (isTest(relFile)) return undefined;
  const owner = featureOwner(relFile);
  if (!owner) return undefined;
  const clean = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
  if (clean.startsWith(`@features/${owner}/`)) {
    return `${relFile}:${line}: ${JSON.stringify(specifier)}: self-penetration "@features/${owner}/*" import is forbidden inside features/${owner}/; use a relative path instead.`;
  }
  return undefined;
}

const DIRECT_LOCAL_STORAGE_RE = /\b(?:window|globalThis)\.localStorage\b/g;

/**
 * Forbid frontend/src/app/** (except storage-keys.ts and tests) from calling window/globalThis.localStorage directly.
 */
export function evaluateAppDirectLocalStorage(relFile: string, source: string): string[] {
  if (
    isTest(relFile) ||
    !inDirectory(relFile, 'frontend/src/app') ||
    relFile === 'frontend/src/app/storage-keys.ts'
  ) {
    return [];
  }
  const issues: string[] = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? '';
    if (DIRECT_LOCAL_STORAGE_RE.test(text)) {
      DIRECT_LOCAL_STORAGE_RE.lastIndex = 0;
      issues.push(
        `${relFile}:${i + 1}: direct window/globalThis.localStorage access is forbidden in frontend/src/app/**; use helpers in frontend/src/app/storage-keys.ts.`,
      );
    }
  }
  return issues;
}

/**
 * Forbid shared/** files (non-test) from declaring both FooSchema and handwritten `export interface Foo`.
 */
export function evaluateSharedSchemaInterfaceDuplicate(relFile: string, source: string): string[] {
  if (isTest(relFile) || !inDirectory(relFile, 'shared')) return [];
  const schemas = new Set<string>();
  for (const match of source.matchAll(/\b(?:export\s+)?const\s+([A-Za-z0-9_]+)Schema\s*=/g)) {
    if (match[1]) schemas.add(match[1]);
  }
  if (schemas.size === 0) return [];
  const issues: string[] = [];
  for (const match of source.matchAll(/\bexport\s+interface\s+([A-Za-z0-9_]+)\b/g)) {
    const name = match[1];
    if (name && schemas.has(name)) {
      const line = source.slice(0, match.index ?? 0).split(/\r?\n/).length;
      issues.push(
        `${relFile}:${line}: "${name}" duplicates "${name}Schema"; derive with z.infer<typeof ${name}Schema> instead of handwritten export interface ${name}.`,
      );
    }
  }
  return issues;
}

/** Local architectural enforcement only: does not inspect installed packages or execute imports. */
export async function checkImportBoundaries(root: string): Promise<string[]> {
  const files = new Map<string, string>();
  for (const directory of sourceDirs) {
    const entries = await readdir(resolve(root, directory), {
      withFileTypes: true,
      recursive: true,
    });
    for (const entry of entries) {
      if (!entry.isFile() || !/\.[cm]?tsx?$/.test(entry.name)) continue;
      const path = resolve(entry.parentPath, entry.name);
      files.set(path, relative(root, path).split('\\').join('/'));
    }
  }
  // Match the aliases used by the renderer's tsconfig and Vite; do not invent aliases for other layers.
  const configPath = resolve(root, 'frontend/tsconfig.json');
  const config = configSchema.parse(JSON.parse(await readFile(configPath, 'utf8')));
  const aliases = Object.entries(config.compilerOptions.paths).sort(
    ([left], [right]) =>
      Number(left.includes('*')) - Number(right.includes('*')) ||
      right.indexOf('*') - left.indexOf('*') ||
      right.length - left.length,
  );
  function modulePath(specifier: string, importer: string): string | undefined {
    const name = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
    let bases: string[] = [];
    if (name.startsWith('.')) bases = [resolve(dirname(importer), name)];
    else if (name.startsWith('file:')) bases = [fileURLToPath(name)];
    else if (isAbsolute(name)) bases = [resolve(root, `.${name}`), name];
    else if (name.startsWith('#server/'))
      bases = [resolve(root, 'server', name.slice('#server/'.length))];
    else if (name.startsWith('#shared/'))
      bases = [resolve(root, 'shared', name.slice('#shared/'.length))];
    else if (name.startsWith('#desktop/'))
      bases = [resolve(root, 'desktop', name.slice('#desktop/'.length))];
    else if (isFrontend(files.get(importer) ?? '')) {
      for (const [pattern, targets] of aliases) {
        const star = pattern.indexOf('*');
        const prefix = star < 0 ? pattern : pattern.slice(0, star);
        const suffix = star < 0 ? '' : pattern.slice(star + 1);
        if (star < 0 ? name !== pattern : !name.startsWith(prefix) || !name.endsWith(suffix))
          continue;
        const match = star < 0 ? '' : name.slice(prefix.length, name.length - suffix.length);
        bases = targets.map((target) => resolve(dirname(configPath), target.replace('*', match)));
        break;
      }
    }
    for (const base of bases) {
      const candidates = /\.mjs$/.test(base)
        ? [base.replace(/\.mjs$/, '.mts'), base.replace(/\.mjs$/, '.d.mts')]
        : /\.cjs$/.test(base)
          ? [base.replace(/\.cjs$/, '.cts'), base.replace(/\.cjs$/, '.d.cts')]
          : /\.jsx?$/.test(base)
            ? ['.ts', '.tsx', '.d.ts'].map((extension) => base.replace(/\.jsx?$/, extension))
            : [
                base,
                ...['.ts', '.tsx', '.mts', '.cts'].flatMap((ext) => [
                  base + ext,
                  `${base}/index${ext}`,
                ]),
              ];
      for (const candidate of candidates) {
        const file = files.get(candidate);
        if (file) return file;
      }
    }
    // Still catch an obvious forbidden edge if its target has not been authored yet.
    for (const base of bases) {
      const file = relative(root, base).split('\\').join('/');
      if (/^(?:desktop|server|shared|frontend|packages\/markdown)\//.test(file)) return file;
    }
    return undefined;
  }

  const errors: string[] = [];
  const softWarnings: string[] = [];
  const activeAllowlists = Object.entries(ROOT_FILE_ALLOWLIST).filter(([, rule]) =>
    [...files.values()].some((file) => inDirectory(file, rule.markerDir)),
  );
  for (const [path, file] of files) {
    for (const [dir, rule] of activeAllowlists) {
      if (inDirectory(file, dir)) {
        const rest = file.slice(dir.length + 1);
        if (!rest.includes('/') && !rule.allowed.has(rest)) {
          errors.push(
            `${file}: flat root file is forbidden in ${dir}/; place domain modules in a subdirectory.`,
          );
        }
      }
    }
    const source = await readFile(path, 'utf8');
    const { references, typeEscapes, exportAllLines } = analyzeSource(source, file);
    if (
      !isTest(file) &&
      (inDirectory(file, 'server') ||
        inDirectory(file, 'shared') ||
        inDirectory(file, 'desktop') ||
        isFrontend(file))
    ) {
      for (const escape of typeEscapes) {
        errors.push(
          `${file}:${escape.line}: type-safety escape "${escape.kind}" is forbidden in production source code.`,
        );
      }
      for (const line of exportAllLines) {
        errors.push(
          `${file}:${line}: wildcard re-export ("export * from ..." / "export * as ns from ...") is forbidden; use explicit named exports instead.`,
        );
      }
    }
    if (!isTest(file) && /^frontend\/src\/features\/.*\/quick-actions\.[cm]?tsx?$/.test(file)) {
      errors.push(
        `${file}: declare workbench actions in shared/actions/*.ts instead of feature quick-actions files.`,
      );
    }
    const srpError = evaluateSrpFileName(file);
    if (srpError) {
      errors.push(srpError);
    }
    const atelierLiteralError = evaluateHostAtelierLiterals(file, source);
    if (atelierLiteralError) {
      errors.push(atelierLiteralError);
    }
    errors.push(...evaluateAppDirectLocalStorage(file, source));
    errors.push(...evaluateSharedSchemaInterfaceDuplicate(file, source));
    const lines = source.replace(/\r?\n$/, '').split(/\r?\n/).length;
    const lineEval = evaluateLineLimit(file, lines);
    if (lineEval.error) {
      errors.push(lineEval.error);
    } else if (lineEval.softWarning) {
      softWarnings.push(lineEval.softWarning);
    }
    const fileFeature = featureOwner(file);
    const fileModule = serverModuleOwner(file);
    for (const { specifier, line } of references) {
      const target = modulePath(specifier, path);
      const location = `${file}:${line}: ${JSON.stringify(specifier)}`;
      const cleanForPathGuard = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
      const targetFeature = target ? featureOwner(target) : undefined;
      const targetModule = target ? serverModuleOwner(target) : undefined;
      const selfImportError = evaluateFeatureSelfImport(file, specifier, line);
      if (selfImportError) {
        errors.push(selfImportError);
      }
      const isIntraFeatureRelative = Boolean(
        fileFeature && targetFeature === fileFeature && cleanForPathGuard.startsWith('.'),
      );
      if (
        !isTest(file) &&
        !isIntraFeatureRelative &&
        /^(?:\.\/)*\.\.\/\.\.(?:\/|$)/.test(cleanForPathGuard) &&
        !(
          inDirectory(file, 'scripts/smoke') &&
          cleanForPathGuard.startsWith('../../tests/fixtures/')
        )
      ) {
        const hint = isFrontend(file)
          ? '@/*, @features/*, @components/*, or @shared/*'
          : '#server/*, #shared/*, or #desktop/*';
        errors.push(
          `${location}: deep relative imports (../..*) are forbidden; use ${hint} instead.`,
        );
      }
      if (!isTest(file) && /^\.(?:\/(?:index(?:\.[cm]?[jt]sx?)?)?)?$/.test(cleanForPathGuard)) {
        errors.push(
          `${location}: intra-module barrel imports (./ or ./index) are forbidden; import the target file directly.`,
        );
      }
      if (
        !isTest(file) &&
        target &&
        ((fileFeature &&
          targetFeature === fileFeature &&
          isFeatureIndex(target) &&
          file !== target) ||
          (fileModule &&
            targetModule === fileModule &&
            isServerModuleIndex(target) &&
            file !== target))
      ) {
        errors.push(
          `${location}: intra-module barrel back-import is forbidden; import the target file directly.`,
        );
      }
      if (!isTest(file) && target) {
        if (
          fileFeature &&
          targetFeature &&
          fileFeature !== targetFeature &&
          !isFeatureIndex(target)
        ) {
          errors.push(
            `${location}: cross-feature imports must go through frontend/src/features/${targetFeature}/index.ts(x).`,
          );
        }
        if (
          fileModule &&
          targetModule &&
          fileModule !== targetModule &&
          !isServerModuleIndex(target)
        ) {
          errors.push(
            `${location}: cross-module imports must go through server/modules/${targetModule}/index.ts.`,
          );
        }
        if (inDirectory(file, 'frontend/src/app') && targetFeature && !isFeatureIndex(target)) {
          errors.push(
            `${location}: app shell imports into features must go through frontend/src/features/${targetFeature}/index.ts(x).`,
          );
        }
        if (inDirectory(file, 'server/http') && targetModule && !isServerModuleIndex(target)) {
          errors.push(
            `${location}: HTTP route adapters must import server/modules/${targetModule}/ through its root index.ts.`,
          );
        }
      }
      if (isFrontend(file) && /^@\/(?:features|components)\//.test(cleanForPathGuard)) {
        const preferred = cleanForPathGuard.replace(/^@\//, '@');
        errors.push(
          `${location}: use canonical alias "${preferred}" instead of "@/features/*" or "@/components/*".`,
        );
      }
      if (
        !isTest(file) &&
        (inDirectory(file, 'shared/actions') || inDirectory(file, 'shared/plugins'))
      ) {
        const scopeDir = inDirectory(file, 'shared/plugins') ? 'shared/plugins' : 'shared/actions';
        const scopeIndex = `${scopeDir}/index.ts`;
        const cleanSpecifier = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
        const validSharedImport =
          (cleanSpecifier.startsWith('.') || cleanSpecifier.startsWith('#shared/')) &&
          Boolean(target && inDirectory(target, 'shared')) &&
          !(file !== scopeIndex && target === scopeIndex);
        if (cleanSpecifier !== 'zod' && !validSharedImport) {
          errors.push(
            `${location}: ${scopeDir} modules may only import zod or shared contracts (relative or #shared/*) without barrel back-imports.`,
          );
        }
      }
      const domain = inDirectory(file, 'server/modules');
      if (target && domain && inDirectory(target, 'server/http'))
        errors.push(`${location}: server domain modules cannot import HTTP adapters.`);
      if (
        target &&
        (domain || inDirectory(file, 'server/http')) &&
        (/^server\/(?:app|main)\.[cm]?[jt]s$/.test(target) || inDirectory(target, 'server/runtime'))
      )
        errors.push(`${location}: HTTP and domain modules cannot import runtime composition.`);
      if (
        (isFrontend(file) || inDirectory(file, 'shared')) &&
        !isTest(file) &&
        runtimeModule(specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, ''))
      )
        errors.push(`${location}: frontend/shared cannot import Node or Electron runtime modules.`);
      if (
        isFrontend(file) &&
        target &&
        (inDirectory(target, 'desktop') || inDirectory(target, 'server'))
      )
        errors.push(
          `${location}: frontend cannot import desktop/server implementations; use shared contracts.`,
        );
      if (
        inDirectory(file, 'shared') &&
        target &&
        (isFrontend(target) || inDirectory(target, 'desktop') || inDirectory(target, 'server'))
      )
        errors.push(`${location}: shared cannot import application implementations.`);
      if (
        inDirectory(file, 'desktop') &&
        target &&
        (inDirectory(target, 'server') || isFrontend(target))
      )
        errors.push(
          `${location}: desktop cannot import runtime/frontend implementations; use shared contracts.`,
        );
      if (
        inDirectory(file, 'server') &&
        target &&
        (inDirectory(target, 'desktop') || isFrontend(target))
      )
        errors.push(
          `${location}: server cannot import desktop/frontend implementations; use shared contracts.`,
        );
      if (
        target &&
        isHost(target) &&
        !isHost(file) &&
        file !== 'desktop/main.mts' &&
        !inDirectory(file, 'desktop/bootstrap')
      )
        errors.push(
          `${location}: private desktop/host modules are only exposed to desktop/main.mts and desktop/bootstrap/.`,
        );
    }
  }

  // Enforce SRP "-and-" filename hygiene across all frontend/src CSS stylesheets.
  const frontendSrcDir = resolve(root, 'frontend/src');
  try {
    const cssEntries = await readdir(frontendSrcDir, { withFileTypes: true, recursive: true });
    for (const entry of cssEntries) {
      if (!entry.isFile() || !entry.name.endsWith('.css')) continue;
      const absPath = resolve(entry.parentPath, entry.name);
      const relFile = relative(root, absPath).split('\\').join('/');
      const srpError = evaluateSrpFileName(relFile);
      if (srpError) errors.push(srpError);
    }
  } catch {
    // frontend/src may not exist in minimal test fixtures
  }

  // Also enforce SRP "-and-" filename hygiene and plugin-root import isolation inside example plugin sources.
  const pluginsDir = resolve(root, 'examples/plugins');
  try {
    const pluginEntries = await readdir(pluginsDir, { withFileTypes: true });
    for (const pluginEntry of pluginEntries) {
      if (!pluginEntry.isDirectory()) continue;
      const pluginDirAbs = resolve(pluginsDir, pluginEntry.name);
      const pluginSrcDir = resolve(pluginDirAbs, 'src');
      try {
        const srcEntries = await readdir(pluginSrcDir, {
          withFileTypes: true,
          recursive: true,
        });
        for (const entry of srcEntries) {
          if (!entry.isFile()) continue;
          const isCodeFile = /\.[cm]?tsx?$/.test(entry.name);
          const isCssFile = entry.name.endsWith('.css');
          if (!isCodeFile && !isCssFile) continue;
          const absPath = resolve(entry.parentPath, entry.name);
          const relFile = relative(root, absPath).split('\\').join('/');
          if (relFile.includes('/node_modules/') || relFile.includes('/dist/')) continue;
          const srpError = evaluateSrpFileName(relFile);
          if (srpError) errors.push(srpError);
          if (isCodeFile && !isTest(relFile)) {
            const pluginSource = await readFile(absPath, 'utf8');
            const { references } = analyzeSource(pluginSource, relFile);
            for (const { specifier, line } of references) {
              const pluginImportError = evaluatePluginImportSpecifier(
                pluginDirAbs,
                absPath,
                relFile,
                specifier,
                line,
              );
              if (pluginImportError) errors.push(pluginImportError);
            }
          }
        }
      } catch {
        // Plugin directory without src/ is ignored.
      }
    }
  } catch {
    // Temp test roots without examples/plugins/ are ignored.
  }

  const filteredSoftWarnings = (() => {
    const diffArg = process.argv.find((arg) => arg.startsWith('--diff='));
    const diffRef = diffArg?.slice('--diff='.length).trim();
    if (!diffRef) return softWarnings;
    try {
      const output = execFileSync('git', ['diff', '--name-only', `${diffRef}...HEAD`], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const changed = new Set(output.split(/\r?\n/).filter(Boolean));
      return softWarnings.filter((warning) => {
        const colonIdx = warning.indexOf(':');
        return colonIdx > 0 && changed.has(warning.slice(0, colonIdx));
      });
    } catch {
      return softWarnings;
    }
  })();

  if (
    filteredSoftWarnings.length > 0 &&
    root === fileURLToPath(new URL('../../', import.meta.url))
  ) {
    console.warn(
      `[line-limit soft warnings: ${filteredSoftWarnings.length} files (threshold ${SOFT_LINE_LIMIT}; scripts/checks ${RATCHET_LINE_LIMIT})]`,
    );
    for (const warning of filteredSoftWarnings) {
      console.warn(`  - ${warning}`);
    }
  }
  return errors;
}

export async function generateLineLimitReport(root: string): Promise<{
  hard: Array<{ file: string; lines: number; baseline?: number }>;
  ratchet: Array<{ file: string; lines: number; baseline?: number }>;
  info: Array<{ file: string; lines: number }>;
  governedCount: number;
}> {
  const hard: Array<{ file: string; lines: number; baseline?: number }> = [];
  const ratchet: Array<{ file: string; lines: number; baseline?: number }> = [];
  const info: Array<{ file: string; lines: number }> = [];
  let governedCount = 0;

  for (const directory of sourceDirs) {
    const entries = await readdir(resolve(root, directory), {
      withFileTypes: true,
      recursive: true,
    });
    for (const entry of entries) {
      if (!entry.isFile() || !/\.[cm]?tsx?$/.test(entry.name)) continue;
      const absPath = resolve(entry.parentPath, entry.name);
      const file = relative(root, absPath).split('\\').join('/');
      const source = await readFile(absPath, 'utf8');
      const lines = source.replace(/\r?\n$/, '').split(/\r?\n/).length;
      const evaluation = evaluateLineLimit(file, lines);
      if (evaluation.tier === 'governed') {
        governedCount += 1;
      } else if (evaluation.tier === 'hard') {
        hard.push({ file, lines, baseline: LEGACY_LARGE_FILE_LIMITS[file] });
      } else if (evaluation.tier === 'ratchet') {
        ratchet.push({ file, lines, baseline: LEGACY_LARGE_FILE_LIMITS[file] });
      } else if (evaluation.tier === 'info') {
        info.push({ file, lines });
      }
    }
  }

  hard.sort((a, b) => b.lines - a.lines);
  ratchet.sort((a, b) => b.lines - a.lines);
  info.sort((a, b) => b.lines - a.lines);
  return { hard, ratchet, info, governedCount };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    assert.equal(
      DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((r) => r.test('server/db/schema.ts')),
      false,
      'dead regex server/db/schema.ts must be removed',
    );
    assert.equal(
      DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((r) => r.test('shared/types.ts')),
      false,
      'dead regex shared/types.ts must be removed',
    );
    // FILE_LINE_LIMITS governed file should skip soft warnings when within its limit
    const governedOk = evaluateLineLimit('server/modules/git/development-worktrees.ts', 500);
    assert.equal(governedOk.error, undefined);
    assert.equal(governedOk.softWarning, undefined);
    assert.equal(governedOk.tier, 'governed');

    // Tier 1 (>550 info; 450 should have no soft warning)
    const belowSoftEval = evaluateLineLimit('server/modules/demo/service.ts', 450);
    assert.equal(belowSoftEval.error, undefined);
    assert.equal(belowSoftEval.softWarning, undefined);
    assert.equal(belowSoftEval.tier, undefined);

    const infoEval = evaluateLineLimit('server/modules/demo/service.ts', 600);
    assert.equal(infoEval.error, undefined);
    assert.ok(infoEval.softWarning?.includes('600'));
    assert.equal(infoEval.tier, 'info');

    // scripts/checks/*.mts (>800 soft warning only, never fails CI)
    const checkScriptSoft = evaluateLineLimit('scripts/checks/demo.mts', 850);
    assert.equal(checkScriptSoft.error, undefined);
    assert.ok(checkScriptSoft.softWarning?.includes('850'));
    assert.equal(checkScriptSoft.tier, 'info');

    // Tier 2 (>800 unbaselined error)
    const ratchetEval = evaluateLineLimit('server/modules/demo/service.ts', 850);
    assert.ok(ratchetEval.error?.includes('800-line baseline ratchet'));
    assert.equal(ratchetEval.tier, 'ratchet');

    // Tier 3 (>1200 unbaselined hard cap error)
    const hardEval = evaluateLineLimit('server/modules/demo/service.ts', 1250);
    assert.ok(hardEval.error?.includes('1200-line hard limit'));
    assert.equal(hardEval.tier, 'hard');

    // All Wave 1 & Wave 2 legacy large files have been split; ratchet baseline is now empty.
    assert.equal(Object.keys(LEGACY_LARGE_FILE_LIMITS).length, 0);

    // Exercise legacy ratchet branch with a synthetic baseline map
    const syntheticLegacyLimits = { 'server/modules/demo/legacy.ts': 950 };
    const legacyWithinBaseline = evaluateLineLimit(
      'server/modules/demo/legacy.ts',
      950,
      syntheticLegacyLimits,
    );
    assert.equal(legacyWithinBaseline.error, undefined);
    assert.equal(legacyWithinBaseline.tier, 'ratchet');

    const legacyOverBaseline = evaluateLineLimit(
      'server/modules/demo/legacy.ts',
      951,
      syntheticLegacyLimits,
    );
    assert.ok(legacyOverBaseline.error?.includes('950-line legacy ratchet baseline'));
    assert.equal(legacyOverBaseline.tier, 'ratchet');

    // SRP compound "-and-" filename guardrail
    assert.ok(
      evaluateSrpFileName('frontend/src/components/code/monaco/use-vim-and-nav.ts')?.includes(
        'Single Responsibility Principle',
      ),
    );
    assert.ok(
      evaluateSrpFileName('shared/i18n/catalogs/en/foo-and-bar.ts')?.includes(
        'Single Responsibility Principle',
      ),
    );
    assert.ok(
      evaluateSrpFileName('examples/plugins/api-studio/src/client/store/a-and-b.ts')?.includes(
        'Single Responsibility Principle',
      ),
    );
    assert.equal(
      evaluateSrpFileName('frontend/src/components/code/monaco/use-vim-mode.ts'),
      undefined,
    );
    assert.equal(
      evaluateSrpFileName('frontend/src/components/code/monaco/use-vim-and-nav.test.ts'),
      undefined,
    );

    // Plugin import isolation guardrail
    assert.ok(
      evaluatePluginImportSpecifier(
        '/repo/examples/plugins/demo',
        '/repo/examples/plugins/demo/src/client/modal.tsx',
        'examples/plugins/demo/src/client/modal.tsx',
        '../../../../../shared/editor-extensions/vim-cheatsheet',
        13,
      )?.includes('escapes plugin root'),
    );
    assert.ok(
      evaluatePluginImportSpecifier(
        '/repo/examples/plugins/demo',
        '/repo/examples/plugins/demo/src/client/modal.tsx',
        'examples/plugins/demo/src/client/modal.tsx',
        '@shared/editor-extensions/vim-cheatsheet',
        14,
      )?.includes('host internal alias'),
    );
    assert.equal(
      evaluatePluginImportSpecifier(
        '/repo/examples/plugins/demo',
        '/repo/examples/plugins/demo/src/client/modal.tsx',
        'examples/plugins/demo/src/client/modal.tsx',
        '@atelier/plugin-sdk',
        8,
      ),
      undefined,
    );
    assert.equal(
      evaluatePluginImportSpecifier(
        '/repo/examples/plugins/demo',
        '/repo/examples/plugins/demo/src/client/modal.tsx',
        'examples/plugins/demo/src/client/modal.tsx',
        '../shared/types',
        9,
      ),
      undefined,
    );

    // Self-penetration @features/<self>/* guardrail
    assert.ok(
      evaluateFeatureSelfImport(
        'frontend/src/features/inspector/settings/voice/stt/stt-draft.ts',
        '@features/inspector/voice-stt-options',
        7,
      )?.includes('self-penetration'),
    );
    assert.equal(
      evaluateFeatureSelfImport(
        'frontend/src/features/inspector/settings/voice/tts/use-voice-tts-settings.ts',
        '@features/voice-tts',
        10,
      ),
      undefined,
    );
    assert.equal(
      evaluateFeatureSelfImport(
        'frontend/src/features/inspector/settings/voice/stt/stt-draft.test.ts',
        '@features/inspector/voice-stt-options',
        7,
      ),
      undefined,
    );

    // Direct window/globalThis.localStorage guardrail in frontend/src/app/**
    assert.equal(
      evaluateAppDirectLocalStorage(
        'frontend/src/app/browser/home-url.ts',
        'const v = window.localStorage.getItem("k");',
      ).length,
      1,
    );
    assert.equal(
      evaluateAppDirectLocalStorage(
        'frontend/src/app/browser/home-url.ts',
        'const v = globalThis.localStorage.getItem("k");',
      ).length,
      1,
    );
    assert.equal(
      evaluateAppDirectLocalStorage(
        'frontend/src/app/storage-keys.ts',
        'return window.localStorage.getItem(key);',
      ).length,
      0,
    );
    assert.equal(
      evaluateAppDirectLocalStorage(
        'frontend/src/app/drafts.test.ts',
        'const prev = globalThis.localStorage;',
      ).length,
      0,
    );

    // Shared FooSchema + handwritten export interface Foo duplicate guardrail
    assert.equal(
      evaluateSharedSchemaInterfaceDuplicate(
        'shared/demo.ts',
        'export const widgetSchema = z.object({});\nexport const WidgetSchema = z.object({});\nexport interface Widget { id: string; }',
      ).length,
      1,
    );
    assert.equal(
      evaluateSharedSchemaInterfaceDuplicate(
        'shared/demo.ts',
        'export const WidgetSchema = z.object({});\nexport type Widget = z.infer<typeof WidgetSchema>;',
      ).length,
      0,
    );

    console.log('Import boundaries self-test passed.');
  } else if (process.argv.includes('--report')) {
    const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
    const report = await generateLineLimitReport(repoRoot);
    console.log(`=== Line-Limit 3-Tier Report ===`);
    console.log(`Governed (FILE_LINE_LIMITS / scoped): ${report.governedCount} files`);
    console.log(`Tier 3 (> ${HARD_LINE_LIMIT} lines, baselined): ${report.hard.length} files`);
    for (const item of report.hard) {
      console.log(`  ${item.lines} / ${item.baseline ?? HARD_LINE_LIMIT}  ${item.file}`);
    }
    console.log(
      `Tier 2 (${RATCHET_LINE_LIMIT + 1}-${HARD_LINE_LIMIT} lines, baselined): ${report.ratchet.length} files`,
    );
    for (const item of report.ratchet) {
      console.log(`  ${item.lines} / ${item.baseline ?? RATCHET_LINE_LIMIT}  ${item.file}`);
    }
    console.log(
      `Tier 1 (${SOFT_LINE_LIMIT + 1}-${RATCHET_LINE_LIMIT} lines, info): ${report.info.length} files`,
    );
    for (const item of report.info.slice(0, 20)) {
      console.log(`  ${item.lines}  ${item.file}`);
    }
    if (report.info.length > 20) {
      console.log(`  ... and ${report.info.length - 20} more files`);
    }
  }
}
