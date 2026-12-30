/**
 * @file 验证工作台快捷入口派生排序、Git 同仓无损切 Tab、Redux 面板意图竞态与防回放 UI 事件过滤。
 * @implementation 覆盖 manifest.views 单源展开、确定性排序、状态未就绪等待、跨项目意图隔离、双语格式化与快捷键绑定合法性。
 * @updated 2026-12-13T23:35:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultShortcutPreferences,
  getNavigationKey,
  getShortcutBinding,
  shortcutPreferencesSchema,
} from '@shared/shortcuts';
import type { Project, RunEvent } from '@shared/types';
import { evaluateQuickCommitIntent } from '@features/git/hooks/use-git-quick-commit';
import { uiActionTargetSchema } from '@shared/actions';
import { isGitSyncActionReady } from '@features/git/sync-button';
import { shouldAcceptLiveUiActionEvent } from '../../events';
import { resolveNextGitBoardRequest } from '../../panels/git-board-request';
import { actions, createWorkspaceStore } from '../../store';
import {
  buildPanelIntentPayload,
  isBrowserActionReady,
  isScheduleActionReady,
  isSideChatActionReady,
  isTerminalActionReady,
  matchPanelActionIntent,
} from '../panel-action-runtime';
import {
  deriveStaticQuickActions,
  evaluateQuickActionWhen,
  filterQuickActionGroups,
} from '../registry';
import { resolvePluginCommandCopy } from '../plugin-command-i18n';
import { formatScheduleRunMeta, formatUpdateAllLocalFeedback } from '../use-quick-actions';

const sampleProject = (id: string, name = id): Project => ({
  id,
  name,
  path: `/tmp/${id}`,
  branch: 'main',
  available: true,
  createdAt: '2026-12-03T00:00:00Z',
});

test('deriveStaticQuickActions derives Git sub-views from panel manifest, excludes LLM-only actions, and sorts deterministically', () => {
  const items = deriveStaticQuickActions((key) => key);
  const ids = items.map((item) => item.id);

  assert.equal(
    ids.includes('workbench.openPanel'),
    false,
    'LLM-only actions must not appear in UI',
  );
  assert.deepEqual(
    items.filter((item) => item.group === 'git').map((item) => item.id),
    [
      'git.pull',
      'git.aiCommit',
      'git.push',
      'git.refresh',
      'git.latestCommit',
      'panel:atelier.git:files',
      'panel:atelier.git:history',
      'panel:atelier.git:worktrees',
    ],
  );
  assert.deepEqual(
    items.filter((item) => item.isSubView).map((item) => item.id),
    ['panel:atelier.git:files', 'panel:atelier.git:history', 'panel:atelier.git:worktrees'],
  );
  assert.deepEqual(
    items.filter((item) => item.group === 'tools').map((item) => item.id),
    [
      'panel:atelier.terminal',
      'terminal.new',
      'terminal.clear',
      'panel:atelier.browser',
      'browser.newTab',
      'browser.reload',
      'sideChat.new',
      'plugins.updateAllLocal',
      'workbench.openSnippetStudio',
    ],
  );
  assert.deepEqual(
    items.filter((item) => item.group === 'automation').map((item) => item.id),
    ['schedule.new', 'schedule.refresh'],
  );
});

test('resolveNextGitBoardRequest preserves selectionId and instanceId when switching tabs on the same repository', () => {
  let seq = 0;
  const nextId = () => `id-${++seq}`;
  const repoA = sampleProject('repo-a');
  const repoB = sampleProject('repo-b');

  const first = resolveNextGitBoardRequest(undefined, repoA, 'files', undefined, nextId);
  assert.equal(first.reusedSelection, false);
  assert.equal(first.next.instance.instanceId, 'id-1');
  assert.equal(first.next.selectionId, 'id-2');
  assert.equal(first.next.tab, 'files');
  assert.equal(first.next.tabRequestSeq, 1);

  const switchHistory = resolveNextGitBoardRequest(first.next, repoA, 'history', undefined, nextId);
  assert.equal(switchHistory.reusedSelection, true);
  assert.equal(switchHistory.next.instance.instanceId, 'id-1');
  assert.equal(switchHistory.next.selectionId, 'id-2');
  assert.equal(switchHistory.next.tab, 'history');
  assert.equal(switchHistory.next.tabRequestSeq, 2);

  const switchRepo = resolveNextGitBoardRequest(
    switchHistory.next,
    repoB,
    'worktrees',
    'wt-1',
    nextId,
  );
  assert.equal(switchRepo.reusedSelection, false);
  assert.equal(switchRepo.next.instance.instanceId, 'id-1');
  assert.equal(switchRepo.next.selectionId, 'id-3');
  assert.equal(switchRepo.next.tree, 'wt-1');
});

test('Redux panelIntent and evaluateQuickCommitIntent wait for status readiness and isolate across projects', () => {
  const store = createWorkspaceStore();
  store.dispatch(
    actions.requestPanelIntent({
      panelId: 'atelier.git',
      action: 'ai-commit',
      projectId: 'repo-a',
      sessionId: 'sess-1',
    }),
  );

  const intent = store.getState().workspace.panelIntent;
  assert.ok(intent);

  // Lazy-loading state: status not ready yet with totalCount=0 must wait, NOT falsely report "no changes"
  assert.deepEqual(
    evaluateQuickCommitIntent(intent, {
      projectId: 'repo-a',
      worktreeReady: true,
      statusReady: false,
      statusFailed: false,
      conflictCount: 0,
      hasPendingMultiCommit: false,
      totalCount: 0,
    }),
    { kind: 'wait' },
  );

  // Wrong project mounted: ignore without consuming or opening in wrong repo
  assert.deepEqual(
    evaluateQuickCommitIntent(intent, {
      projectId: 'repo-b',
      worktreeReady: true,
      statusReady: true,
      statusFailed: false,
      conflictCount: 0,
      hasPendingMultiCommit: false,
      totalCount: 3,
    }),
    { kind: 'ignore' },
  );

  // Ready with conflicts -> reject with conflict message
  assert.deepEqual(
    evaluateQuickCommitIntent(intent, {
      projectId: 'repo-a',
      worktreeReady: true,
      statusReady: true,
      statusFailed: false,
      conflictCount: 2,
      hasPendingMultiCommit: false,
      totalCount: 3,
    }),
    { kind: 'reject', reasonKey: 'commit.quickHasConflicts' },
  );

  // Ready with zero changes -> reject with no-changes message
  assert.deepEqual(
    evaluateQuickCommitIntent(intent, {
      projectId: 'repo-a',
      worktreeReady: true,
      statusReady: true,
      statusFailed: false,
      conflictCount: 0,
      hasPendingMultiCommit: false,
      totalCount: 0,
    }),
    { kind: 'reject', reasonKey: 'commit.quickNoChanges' },
  );

  // Ready with changes -> open dialog
  assert.deepEqual(
    evaluateQuickCommitIntent(intent, {
      projectId: 'repo-a',
      worktreeReady: true,
      statusReady: true,
      statusFailed: false,
      conflictCount: 0,
      hasPendingMultiCommit: false,
      totalCount: 2,
    }),
    { kind: 'open' },
  );

  // Switching to another session clears session-bound intent
  store.dispatch(actions.clearPanelIntent({ keepSessionId: 'sess-2' }));
  assert.equal(store.getState().workspace.panelIntent, undefined);
});

test('shouldAcceptLiveUiActionEvent blocks historical replays, stale reconnect events, and background sessions', () => {
  const nowMs = Date.parse('2026-12-03T13:00:10.000Z');
  const makeEvent = (overrides: Partial<RunEvent> = {}): RunEvent => ({
    id: 25,
    runId: 'run-1',
    sessionId: 'sess-active',
    seq: 1,
    type: 'ui.action',
    at: '2026-12-03T13:00:08.000Z',
    payload: {
      actionId: 'workbench.openPanel',
      projectId: 'repo-a',
      target: { kind: 'panel', panelId: 'atelier.git', tab: 'history' },
    },
    ...overrides,
  });

  // Valid live event on active session
  const accepted = shouldAcceptLiveUiActionEvent(makeEvent(), {
    minLiveEventId: 20,
    viewedSessionId: 'sess-active',
    nowMs,
  });
  assert.equal(accepted?.actionId, 'workbench.openPanel');

  // Replay cursor <= minLiveEventId rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(makeEvent({ id: 20 }), {
      minLiveEventId: 20,
      viewedSessionId: 'sess-active',
      nowMs,
    }),
    null,
  );

  // Background session rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(makeEvent({ sessionId: 'sess-other' }), {
      minLiveEventId: 20,
      viewedSessionId: 'sess-active',
      nowMs,
    }),
    null,
  );

  // Stale backlog event on SSE reconnect rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(makeEvent({ at: '2026-12-03T12:55:00.000Z' }), {
      minLiveEventId: 20,
      viewedSessionId: 'sess-active',
      nowMs,
    }),
    null,
  );
});

test('formatScheduleRunMeta localizes exit code and quickActions.open shortcut preferences validate cleanly', () => {
  assert.equal(
    formatScheduleRunMeta({ exitCode: 0, durationMs: 420 }, (code) => `exit ${code}`),
    ' · exit 0 · 420ms',
  );
  assert.equal(
    formatScheduleRunMeta({ exitCode: 1, durationMs: 1500 }, (code) => `退出码 ${code}`),
    ' · 退出码 1 · 1.5s',
  );

  const parsed = shortcutPreferencesSchema.safeParse(defaultShortcutPreferences);
  assert.equal(parsed.success, true);
  assert.deepEqual(getShortcutBinding(defaultShortcutPreferences, 'quickActions.open'), {
    code: 'KeyK',
    modifiers: ['Mod', 'Shift'],
  });
  assert.equal(getNavigationKey(defaultShortcutPreferences, 'quickActions.open'), 'Q');

  assert.deepEqual(
    evaluateQuickActionWhen(
      [],
      {
        hasSession: true,
        hasSnapshot: true,
        projectAvailable: true,
        gitBusy: false,
        terminalLoading: false,
      },
      'quickActions.reason.taskPaused',
    ),
    { ok: false, reasonKey: 'quickActions.reason.taskPaused' },
  );
});

test('matchPanelActionIntent enforces panel, project, handler registration, and readiness', () => {
  const store = createWorkspaceStore();
  store.dispatch(
    actions.requestPanelIntent({
      panelId: 'atelier.git',
      action: 'pull',
      projectId: 'repo-a',
      sessionId: 'sess-1',
    }),
  );
  const intent = store.getState().workspace.panelIntent;
  assert.ok(intent);

  assert.deepEqual(
    matchPanelActionIntent(intent, {
      panelId: 'atelier.git',
      projectId: 'repo-a',
      ready: true,
      registeredActions: ['refresh'],
    }),
    { kind: 'ignore' },
  );

  assert.deepEqual(
    matchPanelActionIntent(intent, {
      panelId: 'atelier.git',
      projectId: 'repo-b',
      ready: true,
      registeredActions: ['pull', 'push'],
    }),
    { kind: 'ignore' },
  );

  assert.deepEqual(
    matchPanelActionIntent(intent, {
      panelId: 'atelier.git',
      projectId: 'repo-a',
      ready: false,
      registeredActions: ['pull', 'push'],
    }),
    { kind: 'wait' },
  );

  assert.deepEqual(
    matchPanelActionIntent(intent, {
      panelId: 'atelier.git',
      projectId: 'repo-a',
      ready: true,
      registeredActions: ['pull', 'push'],
    }),
    { kind: 'run', action: 'pull', requestId: intent.requestId },
  );
});

test('isGitSyncActionReady waits for repoStatus when bridge exists and runs immediately without bridge', () => {
  assert.equal(
    isGitSyncActionReady({ hasBridge: false, cwd: undefined, status: null, isSyncing: false }),
    true,
  );
  assert.equal(
    isGitSyncActionReady({ hasBridge: true, cwd: '/tmp/repo', status: null, isSyncing: false }),
    false,
  );
  assert.equal(
    isGitSyncActionReady({
      hasBridge: true,
      cwd: '/tmp/repo',
      status: {
        currentBranch: 'main',
        upstream: 'origin/main',
        ahead: 0,
        behind: 2,
        isDirty: false,
        repoState: 'NORMAL',
        conflictFiles: [],
      },
      isSyncing: true,
    }),
    false,
  );
  assert.equal(
    isGitSyncActionReady({
      hasBridge: true,
      cwd: '/tmp/repo',
      status: {
        currentBranch: 'main',
        upstream: 'origin/main',
        ahead: 0,
        behind: 2,
        isDirty: false,
        repoState: 'NORMAL',
        conflictFiles: [],
      },
      isSyncing: false,
    }),
    true,
  );
});

test('filterQuickActionGroups filters by activeTab and searches across all groups including paused tasks', () => {
  const staticItems = deriveStaticQuickActions((key) => key);
  const pausedTask = {
    ...staticItems[0]!,
    id: 'schedule:paused-1',
    group: 'automation' as const,
    title: 'Nightly sync',
    subtitle: 'atelier-handoff',
    badge: 'Script',
    isPaused: true,
    source: 'schedule' as const,
    target: { kind: 'schedule-run' as const, taskId: 'paused-1' },
  };
  const allItems = [...staticItems, pausedTask];

  const gitOnly = filterQuickActionGroups(allItems, { query: '', activeTab: 'git' });
  assert.deepEqual(
    gitOnly.map((section) => section.group),
    ['git'],
  );

  // Searching while on tools tab still finds matching paused automation task
  const crossSearch = filterQuickActionGroups(allItems, {
    query: 'nightly',
    activeTab: 'tools',
  });
  assert.deepEqual(
    crossSearch.map((section) => section.group),
    ['automation'],
  );
  assert.equal(crossSearch[0]?.items[0]?.id, 'schedule:paused-1');
});

test('uiActionTargetSchema and buildPanelIntentPayload validate per-panel actions and reject cross-panel mismatches', () => {
  assert.equal(
    uiActionTargetSchema.safeParse({
      kind: 'panel',
      panelId: 'atelier.terminal',
      panelAction: 'new',
    }).success,
    true,
  );
  assert.equal(
    uiActionTargetSchema.safeParse({
      kind: 'panel',
      panelId: 'atelier.browser',
      panelAction: 'new-tab',
    }).success,
    true,
  );
  assert.equal(
    uiActionTargetSchema.safeParse({
      kind: 'panel',
      panelId: 'atelier.schedule',
      panelAction: 'refresh',
    }).success,
    true,
  );
  assert.equal(
    uiActionTargetSchema.safeParse({
      kind: 'panel',
      panelId: 'atelier.side-chat',
      panelAction: 'new',
    }).success,
    true,
  );

  // Cross-panel mismatch must be rejected
  assert.equal(
    uiActionTargetSchema.safeParse({
      kind: 'panel',
      panelId: 'atelier.terminal',
      panelAction: 'pull',
    }).success,
    false,
  );
  assert.equal(
    uiActionTargetSchema.safeParse({
      kind: 'panel',
      panelId: 'atelier.plan',
      panelAction: 'new',
    }).success,
    false,
  );

  assert.deepEqual(
    buildPanelIntentPayload('atelier.browser', 'reload', {
      projectId: 'proj-1',
      sessionId: 'sess-1',
    }),
    {
      panelId: 'atelier.browser',
      action: 'reload',
      projectId: 'proj-1',
      sessionId: 'sess-1',
    },
  );
  assert.equal(
    buildPanelIntentPayload('atelier.terminal', 'reload', { projectId: 'proj-1' }),
    undefined,
  );
});

test('panel action readiness helpers and intent matching isolate projects across terminal, browser, schedule, and side-chat', () => {
  // Readiness gates
  assert.equal(
    isTerminalActionReady({
      busy: false,
      capabilitiesPending: true,
      supported: true,
      listPending: false,
    }),
    false,
  );
  assert.equal(
    isTerminalActionReady({
      busy: false,
      capabilitiesPending: false,
      supported: true,
      listPending: true,
    }),
    false,
  );
  assert.equal(
    isTerminalActionReady({
      busy: false,
      capabilitiesPending: false,
      supported: false,
      listPending: true,
    }),
    true,
  );
  assert.equal(
    isTerminalActionReady({
      busy: false,
      capabilitiesPending: false,
      supported: true,
      listPending: false,
    }),
    true,
  );

  assert.equal(
    isBrowserActionReady({
      hasBridge: false,
      hasState: false,
      pending: false,
      transferring: false,
    }),
    true,
  );
  assert.equal(
    isBrowserActionReady({ hasBridge: true, hasState: false, pending: false, transferring: false }),
    false,
  );
  assert.equal(
    isBrowserActionReady({ hasBridge: true, hasState: true, pending: true, transferring: false }),
    false,
  );
  assert.equal(
    isBrowserActionReady({ hasBridge: true, hasState: true, pending: false, transferring: false }),
    true,
  );

  assert.equal(isScheduleActionReady({ loading: true }), false);
  assert.equal(isScheduleActionReady({ loading: false }), true);
  assert.equal(isSideChatActionReady({ listPending: true, createPending: false }), false);
  assert.equal(isSideChatActionReady({ listPending: false, createPending: true }), false);
  assert.equal(isSideChatActionReady({ listPending: false, createPending: false }), true);

  // Project isolation & readiness gating via Redux store for non-Git panels
  const store = createWorkspaceStore();
  store.dispatch(
    actions.requestPanelIntent({
      panelId: 'atelier.terminal',
      action: 'clear',
      projectId: 'proj-a',
      sessionId: 'sess-1',
    }),
  );
  const termIntent = store.getState().workspace.panelIntent;
  assert.ok(termIntent);
  assert.deepEqual(
    matchPanelActionIntent(termIntent, {
      panelId: 'atelier.terminal',
      projectId: 'proj-b',
      ready: true,
      registeredActions: ['new', 'clear'],
    }),
    { kind: 'ignore' },
  );
  assert.deepEqual(
    matchPanelActionIntent(termIntent, {
      panelId: 'atelier.terminal',
      projectId: 'proj-a',
      ready: false,
      registeredActions: ['new', 'clear'],
    }),
    { kind: 'wait' },
  );
  assert.deepEqual(
    matchPanelActionIntent(termIntent, {
      panelId: 'atelier.terminal',
      projectId: 'proj-a',
      ready: true,
      registeredActions: ['new', 'clear'],
    }),
    { kind: 'run', action: 'clear', requestId: termIntent.requestId },
  );

  // Clearing schedule intent only clears schedule panel, leaving terminal intent intact
  store.dispatch(actions.clearPanelIntent({ panelId: 'atelier.schedule' }));
  assert.equal(store.getState().workspace.panelIntent?.panelId, 'atelier.terminal');

  store.dispatch(
    actions.requestPanelIntent({
      panelId: 'atelier.schedule',
      action: 'new',
      projectId: 'proj-a',
    }),
  );
  const schedIntent = store.getState().workspace.panelIntent;
  assert.deepEqual(
    matchPanelActionIntent(schedIntent, {
      panelId: 'atelier.schedule',
      projectId: 'proj-a',
      ready: true,
      registeredActions: ['new', 'refresh'],
    }),
    { kind: 'run', action: 'new', requestId: schedIntent!.requestId },
  );
  store.dispatch(actions.clearPanelIntent({ panelId: 'atelier.schedule' }));
  assert.equal(store.getState().workspace.panelIntent, undefined);
});

test('formatUpdateAllLocalFeedback formats up-to-date, updated+confirm, and failure summaries', () => {
  const t = (key: string, params?: Record<string, string | number>) =>
    `${key}:${JSON.stringify(params ?? {})}`;

  assert.deepEqual(
    formatUpdateAllLocalFeedback(
      {
        total: 3,
        updatedCount: 0,
        upToDateCount: 3,
        needsConfirmationCount: 0,
        failedCount: 0,
        results: [],
      },
      t,
    ),
    {
      kind: 'success',
      text: 'external.updateAllLocalAllUpToDate:{"count":3}',
    },
  );

  assert.deepEqual(
    formatUpdateAllLocalFeedback(
      {
        total: 4,
        updatedCount: 2,
        upToDateCount: 1,
        needsConfirmationCount: 1,
        failedCount: 0,
        results: [],
      },
      t,
    ),
    {
      kind: 'success',
      text: 'external.updateAllLocalSummary:{"updated":2,"upToDate":1} external.updateAllLocalNeedsConfirm:{"count":1}',
    },
  );

  assert.deepEqual(
    formatUpdateAllLocalFeedback(
      {
        total: 2,
        updatedCount: 1,
        upToDateCount: 0,
        needsConfirmationCount: 0,
        failedCount: 1,
        results: [],
      },
      t,
    ),
    {
      kind: 'error',
      text: 'external.updateAllLocalSummary:{"updated":1,"upToDate":0} external.updateAllLocalFailed:{"count":1}',
    },
  );
});

test('resolvePluginCommandCopy localizes plugin command titles and descriptions across zh and en', () => {
  // Known official plugin without explicit titleZh still localizes cleanly in zh and en
  assert.deepEqual(
    resolvePluginCommandCopy(
      {
        pluginId: 'community.code-explorer-ide',
        id: 'open-search',
        title: 'Code Explorer: Search in Workspace',
      },
      'zh-CN',
    ),
    {
      title: '代码工作台：工作区搜索',
      subtitle: '在当前项目中搜索文本或 AST 结构代码',
    },
  );
  assert.deepEqual(
    resolvePluginCommandCopy(
      {
        pluginId: 'community.code-explorer-ide',
        id: 'open-search',
        title: 'Code Explorer: Search in Workspace',
      },
      'en',
    ),
    {
      title: 'Code Explorer: Search in Workspace',
      subtitle: 'Search text or AST patterns across the workspace',
    },
  );

  // Explicit titleZh / descriptionZh from a third-party plugin take precedence
  assert.deepEqual(
    resolvePluginCommandCopy(
      {
        pluginId: 'thirdparty.custom',
        id: 'run-lint',
        title: 'Custom: Run Lint',
        titleZh: '自定义：运行代码检查',
        description: 'Run custom lint checks',
        descriptionZh: '执行自定义代码规范检查',
      },
      'zh-CN',
    ),
    {
      title: '自定义：运行代码检查',
      subtitle: '执行自定义代码规范检查',
    },
  );
  assert.deepEqual(
    resolvePluginCommandCopy(
      {
        pluginId: 'thirdparty.custom',
        id: 'run-lint',
        title: 'Custom: Run Lint',
        titleZh: '自定义：运行代码检查',
        description: 'Run custom lint checks',
        descriptionZh: '执行自定义代码规范检查',
      },
      'en',
    ),
    {
      title: 'Custom: Run Lint',
      subtitle: 'Run custom lint checks',
    },
  );

  // Unknown third-party plugin without description falls back to pluginId
  assert.deepEqual(
    resolvePluginCommandCopy(
      {
        pluginId: 'thirdparty.minimal',
        id: 'ping',
        title: 'Minimal: Ping',
      },
      'zh-CN',
    ),
    {
      title: 'Minimal: Ping',
      subtitle: 'thirdparty.minimal',
    },
  );
});
