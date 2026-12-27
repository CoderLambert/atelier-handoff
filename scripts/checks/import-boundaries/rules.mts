/**
 * @file 存放导入边界检查器的静态配置常量、目录白名单与路径归属判定函数。
 * @implementation 集中定义受管源目录、三级行数阈值、FILE_LINE_LIMITS、ROOT_FILE_ALLOWLIST、HOST_ATELIER_LITERAL_LIMITS 与层级归属纯函数，供入口与评估器复用。
 * @updated 2026-12-27T04:05:00-06:00
 */
import { isBuiltin } from 'node:module';

export const sourceDirs = [
  'desktop',
  'server',
  'shared',
  'frontend/src',
  'scripts',
  'packages/markdown/src',
  'packages/markdown/scripts',
];

export const inDirectory = (file: string, directory: string) => file.startsWith(`${directory}/`);
export const isFrontend = (file: string) =>
  inDirectory(file, 'frontend/src') || inDirectory(file, 'packages/markdown/src');
export const isHost = (file: string) => inDirectory(file, 'desktop/host');
export const isTest = (file: string) =>
  /\.(?:test|spec)\.[cm]?tsx?$/.test(file) || file.startsWith('frontend/src/test-utils/');
export const runtimeModule = (specifier: string) =>
  specifier.startsWith('node:') ||
  isBuiltin(specifier) ||
  /^(?:electron|@electron\/remote)(?:\/|$)/.test(specifier);

export const featureOwner = (file: string): string | undefined =>
  /^frontend\/src\/features\/([^/]+)\//.exec(file)?.[1];
export const isFeatureIndex = (file: string): boolean =>
  /^frontend\/src\/features\/[^/]+\/index\.tsx?$/.test(file);
export const serverModuleOwner = (file: string): string | undefined =>
  /^server\/modules\/([^/]+)\//.exec(file)?.[1];
export const isServerModuleIndex = (file: string): boolean =>
  /^server\/modules\/[^/]+\/index\.ts$/.test(file);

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

export const FILE_LINE_LIMITS: Readonly<Record<string, number>> = {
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

export const ROOT_FILE_ALLOWLIST: Readonly<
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
