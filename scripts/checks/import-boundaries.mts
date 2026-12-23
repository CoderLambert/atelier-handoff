/**
 * @file 检查桌面宿主、运行时及共享契约的静态模块边界。
 * @implementation 解析导入与重导出，报告 desktop/host、shared、server/modules 循环依赖、shared/actions 纯声明白名单及关键文件行数上限。
 * @updated 2026-12-22T03:45:00-08:00
 */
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
const isTest = (file: string) => /\.(?:test|spec)\.[cm]?tsx?$/.test(file);
const runtimeModule = (specifier: string) =>
  specifier.startsWith('node:') ||
  isBuiltin(specifier) ||
  /^(?:electron|@electron\/remote)(?:\/|$)/.test(specifier);

/** Soft line-count warning threshold for general source files (prompts responsibility review). */
export const SOFT_LINE_LIMIT = 400;

/** Explicit exemptions for pure declarative files (catalogs, schemas, migrations, protocol maps). */
export const DECLARATIVE_LINE_LIMIT_EXEMPTIONS: readonly RegExp[] = [
  /^shared\/i18n\/catalogs\//,
  /^server\/db\/migrations\//,
  /^server\/db\/schema\.ts$/,
  /^shared\/desktop-rpc\//,
  /^shared\/actions\//,
  /^shared\/plugins\//,
  /^shared\/types\.ts$/,
  /^shared\/lsp\/language-descriptors\.ts$/,
  /^server\/modules\/editor-extensions\/curated-tools-lock\.ts$/,
  /^shared\/editor-extensions\/catalog-lsp\.ts$/,
];

const FILE_LINE_LIMITS: Readonly<Record<string, number>> = {
  'server/app.ts': 360,
  'shared/types.ts': 300,
  'server/infra/agent/agent.ts': 850,
  'server/infra/skills/package-execution.ts': 320,
  'server/modules/terminal/manager.ts': 820,
  'server/modules/gateway/search.ts': 60,
  'server/modules/search/hosted.ts': 40,
  'server/modules/search/router.ts': 500,
  'server/modules/git/development-worktrees.ts': 600,
  'server/modules/git/commit-journal.ts': 560,
  'desktop/browser/controller.mts': 820,
  'frontend/src/app/workspace/workspace.tsx': 880,
  'frontend/src/app/browser/desktop-browser.tsx': 430,
  'frontend/src/app/sidebar/sidebar.tsx': 400,
  'frontend/src/app/browser/downloads.tsx': 520,
  'desktop/host/git/merge.mts': 360,
  'desktop/host/git/branch.mts': 220,
  'desktop/channels/telegram/adapter.mts': 580,
  'desktop/channels/telegram/menu-commands.mts': 230,
  'frontend/src/features/chat/composer/composer.tsx': 730,
  'frontend/src/features/chat/conversation.tsx': 315,
  'frontend/src/features/extensions/editor.tsx': 80,
  'frontend/src/features/extensions/picker/picker.tsx': 580,
  'frontend/src/features/schedules/form.tsx': 420,
  'frontend/src/features/schedules/script-form.tsx': 400,
  'frontend/src/features/git/multi-commit/editor.tsx': 410,
  'frontend/src/features/git/views.tsx': 440,
  'frontend/src/features/git/files/reader.tsx': 400,
  'frontend/src/features/inspector/settings/page.tsx': 480,
  'frontend/src/features/inspector/settings/gateway-form.tsx': 360,
  'frontend/src/features/inspector/settings/providers-card.tsx': 300,
  'frontend/src/features/sidebar/sidebar-preferences.ts': 40,
  'frontend/src/features/sidebar/storage.ts': 300,
  'frontend/src/features/sidebar/sort.ts': 240,
  'frontend/src/features/sidebar/reorder.ts': 240,
  'server/modules/schedules/scheduler.ts': 410,
  'server/modules/providers/anthropic-bridge.ts': 260,
  'desktop/main.mts': 340,
};

const CYCLE_SCOPES = ['desktop/host', 'shared', 'server/modules'] as const;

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
    allowed: new Set(['drafts.ts', 'events.ts', 'projects.tsx', 'store.ts', 'types.ts']),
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
} {
  const tree = parse(source, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: filename.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
  const references: { specifier: string; line: number }[] = [];
  const typeEscapes: { kind: string; line: number }[] = [];
  const reportedAsAny = new Set<t.Node>();
  t.traverseFast(tree, (node) => {
    if (t.isTSAsExpression(node) && t.isTSAnyKeyword(node.typeAnnotation)) {
      reportedAsAny.add(node.typeAnnotation);
      typeEscapes.push({ kind: 'as any', line: node.loc?.start.line ?? 1 });
    } else if (t.isTSAnyKeyword(node) && !reportedAsAny.has(node)) {
      typeEscapes.push({ kind: 'any', line: node.loc?.start.line ?? 1 });
    }
    let argument: t.Node | null | undefined;
    if (
      t.isImportDeclaration(node) ||
      t.isExportAllDeclaration(node) ||
      t.isExportNamedDeclaration(node)
    )
      argument = node.source;
    else if (t.isImportExpression(node)) argument = node.source;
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
  return { references, typeEscapes };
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
  const fullGraph = new Map<string, Set<string>>();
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
    if (!isTest(file)) fullGraph.set(file, new Set());
    const source = await readFile(path, 'utf8');
    const { references, typeEscapes } = analyzeSource(source, file);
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
    }
    if (!isTest(file) && /^frontend\/src\/features\/.*\/quick-actions\.[cm]?tsx?$/.test(file)) {
      errors.push(
        `${file}: declare workbench actions in shared/actions/*.ts instead of feature quick-actions files.`,
      );
    }
    const actionLimit =
      !isTest(file) && inDirectory(file, 'shared/actions') && file !== 'shared/actions/types.ts'
        ? 120
        : undefined;
    const lines = source.replace(/\r?\n$/, '').split(/\r?\n/).length;
    const isDeclarative = DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((pattern) => pattern.test(file));
    const limit =
      FILE_LINE_LIMITS[file] ?? actionLimit ?? (inDirectory(file, 'server/http') ? 350 : undefined);
    if (limit !== undefined && lines > limit) {
      errors.push(`${file}: ${lines} lines exceeds the ${limit}-line boundary.`);
    } else if (
      !isTest(file) &&
      !isDeclarative &&
      !inDirectory(file, 'scripts') &&
      lines > SOFT_LINE_LIMIT
    ) {
      softWarnings.push(
        `${file}: ${lines} lines (soft threshold ${SOFT_LINE_LIMIT}; consider splitting by responsibility)`,
      );
    }
    const fileFeature = featureOwner(file);
    const fileModule = serverModuleOwner(file);
    for (const { specifier, line } of references) {
      const target = modulePath(specifier, path);
      const location = `${file}:${line}: ${JSON.stringify(specifier)}`;
      const cleanForPathGuard = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
      if (
        !isTest(file) &&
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
      const targetFeature = target ? featureOwner(target) : undefined;
      const targetModule = target ? serverModuleOwner(target) : undefined;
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
        const validSharedRelative =
          cleanSpecifier.startsWith('.') &&
          Boolean(target && inDirectory(target, 'shared')) &&
          !(file !== scopeIndex && target === scopeIndex);
        if (cleanSpecifier !== 'zod' && !validSharedRelative) {
          errors.push(
            `${location}: ${scopeDir} modules may only import zod or relative shared contracts without barrel back-imports.`,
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
      if (!isTest(file) && target && !isTest(target)) {
        fullGraph.get(file)?.add(target);
      }
    }
  }

  const visited = new Set<string>();
  const active = new Set<string>();
  const stack: string[] = [];
  const visit = (file: string): void => {
    if (active.has(file)) {
      const cycle = [...stack.slice(stack.indexOf(file)), file];
      const matchedScope = CYCLE_SCOPES.find((candidate) =>
        cycle.every((node) => inDirectory(node, candidate)),
      );
      const prefix = matchedScope ? `${matchedScope} dependency cycle` : 'dependency cycle';
      errors.push(`${prefix}: ${cycle.join(' -> ')}`);
      return;
    }
    if (visited.has(file)) return;
    active.add(file);
    stack.push(file);
    for (const target of fullGraph.get(file) ?? []) visit(target);
    stack.pop();
    active.delete(file);
    visited.add(file);
  };
  for (const file of fullGraph.keys()) visit(file);
  if (softWarnings.length > 0 && root === fileURLToPath(new URL('../../', import.meta.url))) {
    console.warn(
      `[line-limit soft warnings: ${softWarnings.length} files > ${SOFT_LINE_LIMIT} lines]`,
    );
  }
  return errors;
}
