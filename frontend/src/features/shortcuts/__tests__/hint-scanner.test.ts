/**
 * @file 校验智能实时 Hint 扫描器的权重排序、前缀无冲突不变量、过滤与动作分化。
 * @implementation 使用纯数据结构测试单/双键互斥池、前缀无冲突性、侧栏/树降权、黑盒焦点守卫及实时前缀过滤。
 * @updated 2026-12-29T09:40:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOME_KEYS,
  SINGLE_KEY_PRIORITY,
  TREE_PREFIX_KEYS,
  assignHintLabels,
  executeHintTarget,
  filterHintsByPrefix,
  isBlackboxFocusTarget,
  isContainingBlockForFixed,
  clipRectWithAncestors,
  scoreHintCandidate,
  type HintCandidate,
  type HintResolvedTarget,
} from '../hint-scanner';

function makeCandidate(
  id: string,
  overrides: Partial<HintCandidate> & { weight?: number } = {},
): HintCandidate {
  const { weight = 60, ...rest } = overrides;
  return {
    id,
    element: {
      tagName: 'BUTTON',
      isContentEditable: false,
      focus: () => {},
      click: () => {},
    },
    rect: { top: 100, left: 100, width: 80, height: 28 },
    zone: 'main',
    weight,
    ...rest,
  };
}

test('SINGLE_KEY_PRIORITY and TREE_PREFIX_KEYS are strictly disjoint', () => {
  const singleSet = new Set<string>(SINGLE_KEY_PRIORITY);
  for (const prefix of TREE_PREFIX_KEYS) {
    assert.equal(
      singleSet.has(prefix),
      false,
      `TREE_PREFIX_KEYS entry "${prefix}" must not overlap SINGLE_KEY_PRIORITY`,
    );
  }
  assert.equal(new Set(SINGLE_KEY_PRIORITY).size, SINGLE_KEY_PRIORITY.length);
  assert.equal(new Set(TREE_PREFIX_KEYS).size, TREE_PREFIX_KEYS.length);
  assert.equal(new Set(HOME_KEYS).size, HOME_KEYS.length);
});

test('assignHintLabels preserves prefix-free invariant and reserves 1-key pool for high weight', () => {
  const treeItems: HintCandidate[] = Array.from({ length: 25 }, (_, i) =>
    makeCandidate(`tree-${i}`, {
      zone: 'tree',
      weight: 10,
      rect: { top: 80 + i * 24, left: 16, width: 180, height: 22 },
    }),
  );
  const mainControls: HintCandidate[] = [
    makeCandidate('url-input', {
      zone: 'main',
      weight: 140,
      rect: { top: 50, left: 260, width: 420, height: 32 },
    }),
    makeCandidate('send-btn', {
      zone: 'main',
      weight: 130,
      rect: { top: 50, left: 700, width: 80, height: 32 },
    }),
    makeCandidate('tab-body', {
      zone: 'main',
      weight: 120,
      rect: { top: 96, left: 260, width: 64, height: 28 },
    }),
    makeCandidate('switch-pretty', {
      zone: 'main',
      weight: 110,
      rect: { top: 96, left: 500, width: 40, height: 22 },
    }),
  ];

  // Tree items intentionally come first in DOM order.
  const assigned = assignHintLabels([...treeItems, ...mainControls]);
  const byId = new Map(assigned.map((item) => [item.id, item]));

  // All high-weight main controls MUST receive single-key home-row labels.
  assert.equal(byId.get('url-input')?.label, SINGLE_KEY_PRIORITY[0]);
  assert.equal(byId.get('send-btn')?.label, SINGLE_KEY_PRIORITY[1]);
  assert.equal(byId.get('tab-body')?.label, SINGLE_KEY_PRIORITY[2]);
  assert.equal(byId.get('switch-pretty')?.label, SINGLE_KEY_PRIORITY[3]);

  // All low-weight tree items MUST receive 2-key labels from disjoint prefix pool.
  for (let i = 0; i < treeItems.length; i++) {
    const item = byId.get(`tree-${i}`);
    assert.ok(item, `tree-${i} should be assigned`);
    assert.equal(item.label.length, 2, `tree-${i} label "${item.label}" must be 2 chars`);
    assert.ok(
      TREE_PREFIX_KEYS.includes(item.label.charAt(0) as (typeof TREE_PREFIX_KEYS)[number]),
      `tree-${i} label prefix "${item.label.charAt(0)}" must come from TREE_PREFIX_KEYS`,
    );
  }

  // Prefix-free invariant across ALL assigned labels.
  const labels = assigned.map((item) => item.label);
  assert.equal(new Set(labels).size, labels.length, 'all labels must be unique');
  for (let i = 0; i < labels.length; i++) {
    for (let j = 0; j < labels.length; j++) {
      if (i === j) continue;
      assert.equal(
        labels[j]?.startsWith(labels[i] ?? ''),
        false,
        `label "${labels[i]}" must not be a prefix of "${labels[j]}"`,
      );
    }
  }
});

test('assignHintLabels gracefully overflows excess high-weight controls into 2-key pool', () => {
  const manyMain = Array.from({ length: SINGLE_KEY_PRIORITY.length + 5 }, (_, i) =>
    makeCandidate(`btn-${i}`, {
      zone: 'main',
      weight: 100 - i,
      rect: { top: 40 + i * 20, left: 300, width: 60, height: 24 },
    }),
  );
  const assigned = assignHintLabels(manyMain);
  assert.equal(assigned.length, SINGLE_KEY_PRIORITY.length + 5);
  assert.equal(
    assigned.filter((item) => item.label.length === 1).length,
    SINGLE_KEY_PRIORITY.length,
  );
  assert.equal(assigned.filter((item) => item.label.length === 2).length, 5);
});

test('scoreHintCandidate prioritizes main inputs/tabs/switches/primary over treeitems and honors overrides', () => {
  const inputScore = scoreHintCandidate({
    tagName: 'INPUT',
    role: null,
    zone: 'main',
    isPrimary: false,
    explicitWeight: null,
  });
  const tabScore = scoreHintCandidate({
    tagName: 'BUTTON',
    role: 'tab',
    zone: 'main',
    isPrimary: false,
    explicitWeight: null,
  });
  const switchScore = scoreHintCandidate({
    tagName: 'BUTTON',
    role: 'switch',
    zone: 'main',
    isPrimary: false,
    explicitWeight: null,
  });
  const primaryScore = scoreHintCandidate({
    tagName: 'BUTTON',
    role: null,
    zone: 'main',
    isPrimary: true,
    explicitWeight: null,
  });
  const treeScore = scoreHintCandidate({
    tagName: 'BUTTON',
    role: 'treeitem',
    zone: 'tree',
    isPrimary: false,
    explicitWeight: null,
  });
  const customHigh = scoreHintCandidate({
    tagName: 'DIV',
    role: null,
    zone: 'sidebar',
    isPrimary: false,
    explicitWeight: 250,
  });

  assert.ok(inputScore >= 100);
  assert.ok(tabScore >= 100);
  assert.ok(switchScore >= 100);
  assert.ok(primaryScore >= 100);
  assert.ok(treeScore < 50);
  assert.equal(customHigh, 250);
});

test('filterHintsByPrefix returns exact match and matched subset accurately', () => {
  const hints: HintResolvedTarget[] = assignHintLabels([
    makeCandidate('m1', { zone: 'main', weight: 120 }),
    makeCandidate('t1', { zone: 'tree', weight: 10 }),
    makeCandidate('t2', { zone: 'tree', weight: 10 }),
  ]);

  const firstSingle = hints.find((h) => h.id === 'm1')?.label ?? '';
  const singleMatch = filterHintsByPrefix(hints, firstSingle);
  assert.equal(singleMatch.exact?.id, 'm1');
  assert.equal(singleMatch.matches.length, 1);

  const prefix = TREE_PREFIX_KEYS[0];
  const prefixMatch = filterHintsByPrefix(hints, prefix);
  assert.equal(prefixMatch.exact, null);
  assert.equal(prefixMatch.matches.length, 2);

  const noMatch = filterHintsByPrefix(hints, 'zzz');
  assert.equal(noMatch.exact, null);
  assert.equal(noMatch.matches.length, 0);
});

test('isBlackboxFocusTarget blocks iframe, webview, .xterm, and .monaco-editor', () => {
  assert.equal(isBlackboxFocusTarget(null), false);
  assert.equal(isBlackboxFocusTarget({ tagName: 'DIV', closest: () => null }), false);
  for (const selectorToken of ['iframe', 'webview', '.xterm', '.monaco-editor']) {
    assert.equal(
      isBlackboxFocusTarget({
        tagName: 'DIV',
        closest: (selector: string) =>
          selector
            .split(',')
            .map((s) => s.trim())
            .includes(selectorToken)
            ? {}
            : null,
      }),
      true,
    );
  }
});

test('executeHintTarget focuses inputs/contenteditable and clicks buttons/tabs/treeitems', () => {
  let focused = 0;
  let selected = 0;
  let clicked = 0;

  executeHintTarget({
    tagName: 'INPUT',
    isContentEditable: false,
    focus: () => {
      focused += 1;
    },
    select: () => {
      selected += 1;
    },
    click: () => {
      clicked += 1;
    },
  });
  assert.equal(focused, 1);
  assert.equal(selected, 1);
  assert.equal(clicked, 0);

  executeHintTarget({
    tagName: 'BUTTON',
    isContentEditable: false,
    focus: () => {
      focused += 1;
    },
    click: () => {
      clicked += 1;
    },
  });
  assert.equal(focused, 1);
  assert.equal(clicked, 1);

  executeHintTarget({
    tagName: 'DIV',
    isContentEditable: true,
    focus: () => {
      focused += 1;
    },
    click: () => {
      clicked += 1;
    },
  });
  assert.equal(focused, 2);
  assert.equal(clicked, 1);
});

test('clipRectToBounds clips against scrollable/overflow ancestors and drops < 14px intersections', async () => {
  const { clipRectToBounds, intersectHintRects } = await import('../hint-scanner');

  // Partial overlap still >= 14px in both axes.
  assert.deepEqual(
    intersectHintRects(
      { top: 10, left: 10, width: 100, height: 40 },
      { top: 0, left: 0, width: 80, height: 30 },
    ),
    { top: 10, left: 10, width: 70, height: 20 },
  );

  // Scrolled almost out of container (< 14px tall visible) -> dropped.
  assert.equal(
    clipRectToBounds({ top: 90, left: 10, width: 100, height: 30 }, [
      { top: 0, left: 0, width: 1280, height: 800 },
      { top: 0, left: 0, width: 300, height: 100 },
    ]),
    null,
  );

  // Fully visible inside nested scroll container -> clipped rect preserved.
  assert.deepEqual(
    clipRectToBounds({ top: 20, left: 20, width: 120, height: 32 }, [
      { top: 0, left: 0, width: 1280, height: 800 },
      { top: 10, left: 10, width: 100, height: 100 },
    ]),
    { top: 20, left: 20, width: 90, height: 32 },
  );
});

test('isHintTargetOccluded skips targets covered by unrelated overlays and accepts self/descendant/ancestor', async () => {
  const { isHintTargetOccluded } = await import('../hint-scanner');
  const target = {
    contains: (other: unknown) => other === child,
  } as unknown as Element;
  const child = { contains: () => false } as unknown as Element;
  const overlay = { contains: () => false } as unknown as Element;
  const wrapper = {
    contains: (other: unknown) => other === target,
  } as unknown as Element;
  const rect = { top: 20, left: 20, width: 80, height: 28 };

  assert.equal(
    isHintTargetOccluded(target, rect, () => target),
    false,
  );
  assert.equal(
    isHintTargetOccluded(target, rect, () => child),
    false,
  );
  assert.equal(
    isHintTargetOccluded(target, rect, () => wrapper),
    false,
  );
  assert.equal(
    isHintTargetOccluded(target, rect, () => overlay),
    true,
  );
  assert.equal(
    isHintTargetOccluded(target, rect, () => null),
    true,
  );
});

test('isContainingBlockForFixed identifies CSS containing blocks for position: fixed targets', async () => {
  const { isContainingBlockForFixed } = await import('../hint-scanner');

  assert.equal(isContainingBlockForFixed({}), false);
  assert.equal(
    isContainingBlockForFixed({
      transform: 'none',
      filter: 'none',
      perspective: 'none',
      contain: 'none',
    }),
    false,
  );
  assert.equal(isContainingBlockForFixed({ transform: 'translateX(0px)' }), true);
  assert.equal(isContainingBlockForFixed({ filter: 'blur(4px)' }), true);
  assert.equal(isContainingBlockForFixed({ perspective: '800px' }), true);
  assert.equal(isContainingBlockForFixed({ contain: 'paint' }), true);
  assert.equal(isContainingBlockForFixed({ contain: 'layout' }), true);
  assert.equal(isContainingBlockForFixed({ contain: 'style' }), false);
});

test('clipRectWithAncestors ignores collapsed overflow ancestors above a position:fixed overlay (e.g. fullscreen Git panel)', () => {
  const viewport = { top: 0, left: 0, width: 1440, height: 900 };
  const buttonRect = { top: 64, left: 220, width: 110, height: 28 };
  const clipped = clipRectWithAncestors(
    buttonRect,
    'static',
    [
      // Scrollable list inside Git board
      {
        rect: { top: 48, left: 0, width: 1440, height: 852 },
        style: { position: 'static', overflowY: 'auto' },
      },
      // Fullscreen .workspace-right-tool[data-expanded]
      {
        rect: { top: 0, left: 0, width: 1440, height: 900 },
        style: { position: 'fixed', overflow: 'hidden' },
      },
      // Collapsed 0px react-resizable-panels <Panel id="inspector">
      {
        rect: { top: 0, left: 1440, width: 0, height: 900 },
        style: { position: 'static', overflow: 'hidden' },
      },
    ],
    viewport,
  );
  assert.deepEqual(clipped, buttonRect);
});

test('clipRectWithAncestors still clips against a transformed containing block above a position:fixed ancestor', () => {
  const viewport = { top: 0, left: 0, width: 1440, height: 900 };
  const buttonRect = { top: 500, left: 100, width: 80, height: 28 };
  const clipped = clipRectWithAncestors(
    buttonRect,
    'static',
    [
      {
        rect: { top: 0, left: 0, width: 1440, height: 900 },
        style: { position: 'fixed', overflow: 'hidden' },
      },
      {
        rect: { top: 0, left: 0, width: 400, height: 300 },
        style: { position: 'relative', overflow: 'hidden', transform: 'translateZ(0)' },
      },
    ],
    viewport,
  );
  assert.equal(clipped, null);
});

test('isContainingBlockForFixed recognizes contain strict/content, backdropFilter, and willChange', () => {
  assert.equal(isContainingBlockForFixed({ contain: 'strict' }), true);
  assert.equal(isContainingBlockForFixed({ contain: 'content' }), true);
  assert.equal(isContainingBlockForFixed({ backdropFilter: 'blur(8px)' }), true);
  assert.equal(isContainingBlockForFixed({ willChange: 'transform' }), true);
  assert.equal(isContainingBlockForFixed({ willChange: 'opacity' }), false);
  assert.equal(isContainingBlockForFixed({ contain: 'size' }), false);
});
