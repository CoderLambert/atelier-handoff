/**
 * @file 验证工作台底部面板并排双栏分屏状态机与内置终端可见性判定。
 * @implementation 覆盖底部副栏开关、同键防重复挂载、主副栏点击交换、比例钳位、热卸载回退，以及终端位于主栏或副栏时的可见性判定。
 * @updated 2026-12-23T20:48:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSlotItemKey,
  clampWorkbenchBottomSplitRatio,
  resolveSecondaryBottomSlotKey,
  WorkbenchNavigationStore,
} from '../workbench-navigation-store';
import {
  isWorkbenchTerminalVisible,
  TERMINAL_BOTTOM_SLOT_KEY,
} from '../../builtin-terminal-adapter';

const PROBLEMS_ITEM = { pluginId: 'code-explorer-ide', id: 'problems' } as const;
const TERMINAL_ITEM = { pluginId: 'atelier.terminal', id: 'terminal' } as const;
const TASKS_ITEM = { pluginId: 'task-runner', id: 'tasks' } as const;

const PROBLEMS_KEY = buildSlotItemKey(PROBLEMS_ITEM.pluginId, PROBLEMS_ITEM.id);
const TASKS_KEY = buildSlotItemKey(TASKS_ITEM.pluginId, TASKS_ITEM.id);
const ALL_ITEMS = [PROBLEMS_ITEM, TERMINAL_ITEM, TASKS_ITEM];
const ALL_KEYS = [PROBLEMS_KEY, TERMINAL_BOTTOM_SLOT_KEY, TASKS_KEY];

test('WorkbenchNavigationStore manages bottom panel side-by-side split, swaps on collision, and clamps ratio', () => {
  const store = new WorkbenchNavigationStore({ persist: false });
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, null);
  assert.equal(store.getSnapshot().bottomSplitRatio, 50);

  // Set primary to Problems and open split -> automatically picks Terminal
  store.setActiveBottomPanelKey(PROBLEMS_KEY);
  store.openBottomSplit(null, ALL_KEYS);
  assert.equal(store.getSnapshot().activeBottomPanelKey, PROBLEMS_KEY);
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, TERMINAL_BOTTOM_SLOT_KEY);

  // Guard: cannot set secondary to the same key as primary
  store.setSecondaryBottomPanelKey(PROBLEMS_KEY);
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, TERMINAL_BOTTOM_SLOT_KEY);

  // Switch secondary to Tasks
  store.setSecondaryBottomPanelKey(TASKS_KEY);
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, TASKS_KEY);

  // Clicking Tasks in the primary tab bar swaps primary & secondary instead of duplicating
  store.setActiveBottomPanelKey(TASKS_KEY);
  assert.equal(store.getSnapshot().activeBottomPanelKey, TASKS_KEY);
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, PROBLEMS_KEY);

  // Clamp split ratio to [20, 80]
  store.setBottomSplitRatio(5);
  assert.equal(store.getSnapshot().bottomSplitRatio, 20);
  store.setBottomSplitRatio(95);
  assert.equal(store.getSnapshot().bottomSplitRatio, 80);
  store.setBottomSplitRatio(62);
  assert.equal(store.getSnapshot().bottomSplitRatio, 62);
  assert.equal(clampWorkbenchBottomSplitRatio(Number.NaN), 50);

  // Close split
  store.closeBottomSplit();
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, null);
});

test('resolveSecondaryBottomSlotKey drops missing or colliding keys deterministically', () => {
  assert.equal(resolveSecondaryBottomSlotKey(ALL_ITEMS, PROBLEMS_KEY, null), null);
  assert.equal(resolveSecondaryBottomSlotKey(ALL_ITEMS, PROBLEMS_KEY, PROBLEMS_KEY), null);
  assert.equal(resolveSecondaryBottomSlotKey(ALL_ITEMS, PROBLEMS_KEY, 'unknown:panel'), null);
  assert.equal(
    resolveSecondaryBottomSlotKey(ALL_ITEMS, PROBLEMS_KEY, TERMINAL_BOTTOM_SLOT_KEY),
    TERMINAL_BOTTOM_SLOT_KEY,
  );
  // Hot-unload of secondary plugin falls back cleanly to null
  assert.equal(
    resolveSecondaryBottomSlotKey(
      [PROBLEMS_ITEM, TASKS_ITEM],
      PROBLEMS_KEY,
      TERMINAL_BOTTOM_SLOT_KEY,
    ),
    null,
  );
});

test('isWorkbenchTerminalVisible returns true when terminal is in either primary or secondary bottom pane', () => {
  // Primary = Problems, Secondary = Terminal -> visible!
  assert.equal(
    isWorkbenchTerminalVisible(
      {
        mode: 'workbench',
        bottomPanelOpen: true,
        activeBottomPanelKey: PROBLEMS_KEY,
        secondaryBottomPanelKey: TERMINAL_BOTTOM_SLOT_KEY,
      },
      ALL_ITEMS,
    ),
    true,
  );

  // Primary = Terminal, Secondary = Tasks -> visible!
  assert.equal(
    isWorkbenchTerminalVisible(
      {
        mode: 'workbench',
        bottomPanelOpen: true,
        activeBottomPanelKey: TERMINAL_BOTTOM_SLOT_KEY,
        secondaryBottomPanelKey: TASKS_KEY,
      },
      ALL_ITEMS,
    ),
    true,
  );

  // Primary = Problems, Secondary = Tasks -> NOT visible
  assert.equal(
    isWorkbenchTerminalVisible(
      {
        mode: 'workbench',
        bottomPanelOpen: true,
        activeBottomPanelKey: PROBLEMS_KEY,
        secondaryBottomPanelKey: TASKS_KEY,
      },
      ALL_ITEMS,
    ),
    false,
  );

  // Bottom panel collapsed -> NOT visible even if secondary is Terminal
  assert.equal(
    isWorkbenchTerminalVisible(
      {
        mode: 'workbench',
        bottomPanelOpen: false,
        activeBottomPanelKey: PROBLEMS_KEY,
        secondaryBottomPanelKey: TERMINAL_BOTTOM_SLOT_KEY,
      },
      ALL_ITEMS,
    ),
    false,
  );
});

test('WorkbenchNavigationStore handles openBottomSplit with <2 items and opens collapsed bottom panel', () => {
  const store = new WorkbenchNavigationStore({ persist: false });
  store.setBottomPanelOpen(false);
  // Fewer than 2 items -> no-op
  store.openBottomSplit(null, [PROBLEMS_KEY]);
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, null);
  assert.equal(store.getSnapshot().bottomPanelOpen, false);

  // With 2+ items while collapsed -> opens bottom panel and sets both primary and secondary
  store.openBottomSplit(null, [PROBLEMS_KEY, TERMINAL_BOTTOM_SLOT_KEY]);
  assert.equal(store.getSnapshot().bottomPanelOpen, true);
  assert.equal(store.getSnapshot().activeBottomPanelKey, PROBLEMS_KEY);
  assert.equal(store.getSnapshot().secondaryBottomPanelKey, TERMINAL_BOTTOM_SLOT_KEY);

  // Clicking secondary when activeBottomPanelKey was null promotes cleanly without duplicating
  const fresh = new WorkbenchNavigationStore({ persist: false });
  fresh.setSecondaryBottomPanelKey(TERMINAL_BOTTOM_SLOT_KEY);
  fresh.setActiveBottomPanelKey(TERMINAL_BOTTOM_SLOT_KEY);
  assert.equal(fresh.getSnapshot().activeBottomPanelKey, TERMINAL_BOTTOM_SLOT_KEY);
  assert.equal(fresh.getSnapshot().secondaryBottomPanelKey, null);
});
