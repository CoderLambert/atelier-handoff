/**
 * @file 存放导入边界检查器的静态配置常量、目录白名单与路径归属判定函数。
 * @implementation 集中定义受管源目录、三级行数阈值、FILE_LINE_LIMITS、ROOT_FILE_ALLOWLIST 与层级归属纯函数，供入口与评估器复用。
 * @updated 2026-12-29T23:12:00+08:00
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

/** Tier 1 (soft ratchet): general source files must stay <= 550 lines unless baselined below. */
export const SOFT_LINE_LIMIT = 550;

/** Tier 2 (ratchet): baseline ceiling for general source files; no new >600-line files allowed. */
export const RATCHET_LINE_LIMIT = 600;

/** Dedicated soft warning threshold for scripts/checks/*.mts check scripts. */
export const SCRIPTS_CHECKS_SOFT_LIMIT = 800;

/** Ratchet limit for build, packaging, smoke, and eval scripts under scripts/. */
export const SCRIPTS_RATCHET_LIMIT = 800;

/**
 * Only-down-never-up ratchet ceiling for existing >800-line scripts under scripts/.
 * New scripts >800 lines are rejected; listed scripts must shrink or split by stage/scenario.
 */
export const SCRIPTS_LINE_RATCHET: Readonly<Record<string, number>> = {
  'scripts/p1-smoke/driver.mts': 2387,
  'scripts/linux/package.mts': 1581,
  'scripts/evals/harness.mts': 1270,
  'scripts/create-plugin.mts': 1185,
  'scripts/smoke/compact-layout.mts': 938,
  'scripts/p1-smoke/fixtures.mts': 815,
};

/** Tier 3 (hard cap): strict upper bound for unbaselined source files. */
export const HARD_LINE_LIMIT = 1200;

/**
 * Only-down-never-up ratchet ceiling for existing >550-line business files.
 * New files >550 lines are rejected; listed files may stay at or shrink below their ceiling.
 */
export const SOFT_LINE_RATCHET: Readonly<Record<string, number>> = {
  'frontend/src/app/session/chat.tsx': 596,
  'frontend/src/components/preview/pro-archive-preview.tsx': 560,
  'frontend/src/features/branch-orchestration/branch-wave/wave-task-list-section.tsx': 576,
  'frontend/src/features/extensions/public-import.tsx': 571,
  'frontend/src/features/inspector/channel-settings.tsx': 552,
  'frontend/src/features/inspector/settings/web-search-card.tsx': 571,
  'server/db/repositories/schedules.ts': 596,
  'server/infra/agent/harness-progress.ts': 565,
  'server/infra/archives/archive-tar.ts': 567,
  'server/infra/attachments/artifacts.ts': 565,
  'server/modules/ast-rules/search.ts': 587,
  'server/modules/editor-extensions/tarball-installer.ts': 576,
  'server/modules/git/git-reader.ts': 582,
  'server/modules/plugins/external/installer-service.ts': 572,
  'server/modules/providers/discovery.ts': 592,
  'server/modules/terminal/agent/input-driver.ts': 594,
  'server/modules/tickets/service.ts': 568,
};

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

export const FILE_LINE_LIMITS: Readonly<Record<string, number>> = {
  'server/app.ts': 280,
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
  'frontend/src/features/chat/composer/composer.tsx': 260,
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
