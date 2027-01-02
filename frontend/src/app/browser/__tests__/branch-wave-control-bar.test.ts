/**
 * @file 验证多宫格分支任务控制栏、按项目隔离布局、瞬态 SSE 联动与样式/无障碍静态契约（T3）。
 * @implementation 覆盖按项目隔离和按可用空间分页，核验任务绑定、多账号 Gemini URL 与组件契约。
 * @updated 2027-01-02T13:10:26+08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import type { ActiveWaveTaskSummary } from '@shared/branch-orchestration';
import { extractConcreteCloudSessionUrl, isIdleDefaultBrowserUrl } from '@shared/desktop/browser';
import {
  formatAttentionBadge,
  readProjectGridLayout,
  resolveWaveGridTabs,
  resolveLiveGridDimensions,
  resolveLiveGridPresentation,
  resolveSlotControlBarModel,
  writeProjectGridLayout,
  type GridLayoutMode,
} from '../multi-slot-control-bar';

function makeTask(overrides: Partial<ActiveWaveTaskSummary> = {}): ActiveWaveTaskSummary {
  return {
    taskId: 'task-1',
    waveId: 'wave-1',
    title: 'Implement OAuth flow',
    branchName: 'feat/oauth-login-very-long-branch-name-for-truncation',
    executor: 'cloud-web',
    status: 'running',
    tabId: 'tab-1',
    sessionUrl: 'https://gemini.google.com/app/abc',
    turnCount: 1,
    maxTurns: 3,
    pendingApproval: null,
    stalled: false,
    stalledSince: null,
    pausedByHuman: false,
    tabDetached: false,
    lastError: null,
    needsAttention: false,
    ...overrides,
  };
}

test('T3: gridLayout is isolated per projectId and defaults to 1x1', () => {
  let map: Record<string, GridLayoutMode> = {};
  assert.equal(readProjectGridLayout(map, 'proj-a'), '1x1');
  map = writeProjectGridLayout(map, 'proj-a', '2x2');
  assert.equal(readProjectGridLayout(map, 'proj-a'), '2x2');
  assert.equal(readProjectGridLayout(map, 'proj-b'), '1x1');
  map = writeProjectGridLayout(map, 'proj-b', '2x1');
  assert.equal(readProjectGridLayout(map, 'proj-a'), '2x2');
  assert.equal(readProjectGridLayout(map, 'proj-b'), '2x1');
});

test('T3: resolveSlotControlBarModel binds by tabId and prioritizes runtime metadata tones', () => {
  const unbound = resolveSlotControlBarModel(
    { id: 'tab-plain', title: 'MDN Docs', url: 'https://developer.mozilla.org' },
    undefined,
  );
  assert.equal(unbound.kind, 'browser');
  assert.equal(unbound.primaryLabel, 'MDN Docs');

  const running = resolveSlotControlBarModel(
    { id: 'tab-1', title: 'Gemini', url: 'https://gemini.google.com/app/1' },
    makeTask({ status: 'running' }),
  );
  assert.equal(running.kind, 'branch-task');
  assert.equal(running.badgeTone, 'running');
  assert.equal(running.badgeKey, 'branchWaves.status.running');

  const paused = resolveSlotControlBarModel(
    { id: 'tab-1', title: 'Gemini', url: 'https://gemini.google.com/app/1' },
    makeTask({ status: 'running', pausedByHuman: true, stalled: true }),
  );
  assert.equal(paused.kind, 'branch-task');
  assert.equal(paused.badgeTone, 'paused');
  assert.equal(paused.badgeKey, 'branchWaves.slot.pausedByHuman');

  const detached = resolveSlotControlBarModel(
    { id: 'tab-1', title: 'Gemini', url: 'https://gemini.google.com/app/1' },
    makeTask({ status: 'running', tabDetached: true, pausedByHuman: true }),
  );
  assert.equal(detached.kind, 'branch-task');
  assert.equal(detached.badgeTone, 'detached');
  assert.equal(detached.badgeKey, 'branchWaves.slot.tabDetached');

  const stalled = resolveSlotControlBarModel(
    { id: 'tab-1', title: 'Gemini', url: 'https://gemini.google.com/app/1' },
    makeTask({ status: 'running', stalled: true, needsAttention: true }),
  );
  assert.equal(stalled.kind, 'branch-task');
  assert.equal(stalled.badgeTone, 'attention');
  assert.equal(stalled.badgeKey, 'branchWaves.slot.stalled');

  const approval = resolveSlotControlBarModel(
    { id: 'tab-1', title: 'Gemini', url: 'https://gemini.google.com/app/1' },
    makeTask({ status: 'needs_approval', needsAttention: true }),
  );
  assert.equal(approval.kind, 'branch-task');
  assert.equal(approval.badgeTone, 'attention');
  assert.equal(approval.badgeKey, 'branchWaves.status.needsApproval');

  const ready = resolveSlotControlBarModel(
    { id: 'tab-1', title: 'Gemini', url: 'https://gemini.google.com/app/1' },
    makeTask({ status: 'ready_for_verify', needsAttention: true }),
  );
  assert.equal(ready.kind, 'branch-task');
  assert.equal(ready.badgeTone, 'ready');
  assert.equal(ready.badgeKey, 'branchWaves.status.readyForVerify');
});

test('T3: formatAttentionBadge hides zero and caps counts at 9+', () => {
  assert.equal(formatAttentionBadge(0), null);
  assert.equal(formatAttentionBadge(-1), null);
  assert.equal(formatAttentionBadge(1), '1');
  assert.equal(formatAttentionBadge(9), '9');
  assert.equal(formatAttentionBadge(10), '9+');
  assert.equal(formatAttentionBadge(42), '9+');
});

test('T3: static contracts for ephemeral SSE, zero autoWatch interval, and CSS coverage', () => {
  const root = process.cwd();
  const eventsSrc = readFileSync(resolve(root, 'frontend/src/app/events.ts'), 'utf8');
  assert.match(eventsSrc, /addEventListener\('branch_orchestration\.updated'/);
  assert.match(eventsSrc, /branchWaveKeys\.all/);

  const dialogSrc = readFileSync(
    resolve(root, 'frontend/src/features/branch-orchestration/branch-wave-dialog.tsx'),
    'utf8',
  );
  assert.doesNotMatch(dialogSrc, /setInterval\s*\(/, 'BranchWaveDialog must remove 8s autoWatch');
  assert.doesNotMatch(dialogSrc, /\bautoWatch\b/, 'BranchWaveDialog must remove autoWatch state');
  assert.match(dialogSrc, /focusTarget\?:/);

  const browserSrc = readFileSync(
    resolve(root, 'frontend/src/app/browser/desktop-browser.tsx'),
    'utf8',
  );
  assert.match(browserSrc, /useActiveBranchWaveSummary/);
  assert.match(browserSrc, /command\('close-tab',\s*tab\.id\)/);

  const cssSrc = readFileSync(resolve(root, 'frontend/src/app/browser/browser.css'), 'utf8');
  for (const cls of [
    '.desktop-browser-live-cell-actions',
    '.desktop-browser-live-cell-badge',
    '.desktop-browser-live-cell-branch',
    '.desktop-browser-live-cell-icon',
    '.desktop-browser-branch-trigger',
    '.desktop-browser-branch-badge',
  ]) {
    assert.ok(cssSrc.includes(cls), `browser.css must define ${cls}`);
  }

  const hookSrc = readFileSync(
    resolve(root, 'frontend/src/use-query/branch-orchestration/use-branch-orchestration.ts'),
    'utf8',
  );
  assert.match(
    hookSrc,
    /useActiveBranchWaveSummary[\s\S]*?queryFn:\s*\(\{\s*signal\s*\}\)\s*=>[\s\S]*?schema:\s*activeBranchWaveSummaryResponseSchema,\s*signal/,
  );
});

test('resolveLiveGridDimensions scales "all" mode automatically across 2x1, 2x2, 3x2, and 3x3 up to 9 slots', () => {
  assert.deepEqual(resolveLiveGridDimensions('all', 2), { maxSlots: 2, cols: 2, rows: 1 });
  assert.deepEqual(resolveLiveGridDimensions('all', 4), { maxSlots: 4, cols: 2, rows: 2 });
  assert.deepEqual(resolveLiveGridDimensions('all', 5), { maxSlots: 5, cols: 3, rows: 2 });
  assert.deepEqual(resolveLiveGridDimensions('all', 6), { maxSlots: 6, cols: 3, rows: 2 });
  assert.deepEqual(resolveLiveGridDimensions('all', 8), { maxSlots: 8, cols: 3, rows: 3 });
  assert.deepEqual(resolveLiveGridDimensions('all', 12), { maxSlots: 9, cols: 3, rows: 3 });
});

test('T3: resolveLiveGridPresentation maximizes a single slot while preserving underlying gridLayout', () => {
  const tabs = [
    { id: 't1', title: 'T06' },
    { id: 't2', title: 'T05' },
    { id: 't3', title: 'T07' },
  ];
  const normal = resolveLiveGridPresentation(tabs, 't1', '2x2', null);
  assert.equal(normal.isMaximized, false);
  assert.equal(normal.maximizedTabId, null);
  assert.equal(normal.liveGridTabs.length, 3);
  assert.equal(normal.cols, 2);
  assert.equal(normal.rows, 2);

  const maximized = resolveLiveGridPresentation(tabs, 't1', '2x2', 't2');
  assert.equal(maximized.isMaximized, true);
  assert.equal(maximized.maximizedTabId, 't2');
  assert.deepEqual(
    maximized.liveGridTabs.map((t) => t.id),
    ['t2'],
  );
  assert.equal(maximized.cols, 1);
  assert.equal(maximized.rows, 1);

  // Closed maximized tab falls back cleanly to normal multi-slot layout
  const closedFallback = resolveLiveGridPresentation(tabs, 't1', '2x2', 't-closed');
  assert.equal(closedFallback.isMaximized, false);
  assert.equal(closedFallback.maximizedTabId, null);
  assert.equal(closedFallback.liveGridTabs.length, 3);

  // Single remaining tab exits maximized mode cleanly
  const singleTab = resolveLiveGridPresentation([{ id: 't2', title: 'T05' }], 't2', '1x1', 't2');
  assert.equal(singleTab.isMaximized, false);
  assert.equal(singleTab.maximizedTabId, null);
  assert.equal(singleTab.liveGridTabs.length, 0);
});

test('multi-account Gemini URLs (/u/<idx>/app) are recognized for idle cleanup and session locking', () => {
  assert.equal(isIdleDefaultBrowserUrl('https://gemini.google.com/u/0/app'), true);
  assert.equal(isIdleDefaultBrowserUrl('https://gemini.google.com/u/2/app/'), true);
  assert.equal(isIdleDefaultBrowserUrl('https://gemini.google.com/u/0/app/8f3a92c1'), false);
  assert.equal(
    extractConcreteCloudSessionUrl('https://gemini.google.com/u/0/app/8f3a92c1?hl=zh-CN'),
    'https://gemini.google.com/u/0/app/8f3a92c1',
  );
  assert.equal(
    extractConcreteCloudSessionUrl('https://gemini.google.com/u/1/gem/coder/99ab12cd'),
    'https://gemini.google.com/u/1/gem/coder/99ab12cd',
  );
});

test('wave pages follow the active task without squeezing six tabs into a small pane', () => {
  const tabs = Array.from({ length: 6 }, (_, i) => ({ id: 'T' + (9 + i) }));
  const grid = (width: number, height: number, active = 'T9') =>
    resolveLiveGridPresentation(tabs, active, 'wave', null, { width, height });
  const pane = grid(1460, 1290, 'T13');
  assert.equal(pane.cols, 2);
  assert.equal(pane.rows, 1);
  assert.deepEqual(pane.liveGridTabs, tabs.slice(4));
  assert.equal(pane.previousTabId, 'T9');
  assert.equal(pane.nextTabId, undefined);
  assert.equal(grid(1460, 1290).nextTabId, 'T13');
  assert.equal(grid(2540, 1290).liveGridTabs.length, 6);
  assert.deepEqual(grid(650, 620, 'T11').liveGridTabs, [tabs[2]]);
  assert.equal(grid(800, 1200).cols, 1);
  assert.equal(grid(800, 1200).rows, 2);
  assert.equal(grid(1920, 920).liveGridTabs.length, 2);
});

test('prefill keeps incoming tabs offscreen until bound and isolates wave layout choices', () => {
  const tabs = ['home', 'T09', 'T10', 'T11', 'T12', 'T05'].map((id) => ({
    id,
    url: 'https://gemini.google.com/app',
    control: id === 'T12',
  }));
  const bindings = {
    T09: makeTask({ waveId: 'w3', tabId: 'T09' }),
    T10: makeTask({ waveId: 'w3', tabId: 'T10' }),
    T05: makeTask({ waveId: 'w2', tabId: 'T05' }),
  };
  const grid = (active: string) =>
    resolveWaveGridTabs('p', tabs, active, bindings, [['home', 'T05']]);
  assert.equal(grid('T11').staging, true);
  assert.equal(grid('T12').staging, false);
  assert.equal(grid('home').staging, false);
  const wave = grid('T09');
  assert.deepEqual(
    wave.waveTabs.map((tab) => tab.id),
    ['T09', 'T10'],
  );
  assert.deepEqual(
    wave.tabs.map((tab) => tab.id),
    ['home', 'T09', 'T10', 'T12', 'T05'],
  );
  assert.equal(readProjectGridLayout({ p: 'all' }, wave.layoutKey, wave.hasWave), 'wave');
  assert.equal(resolveWaveGridTabs('p', tabs, 'T11', bindings, []).staging, false);
});
