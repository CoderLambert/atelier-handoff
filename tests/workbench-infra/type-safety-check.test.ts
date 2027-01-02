/**
 * @file 验证类型逃逸检查器能识别非空断言、双重断言、未校验请求、插件独立棘轮以及 errno 守卫边界。
 * @implementation 以内存源码样例运行 AST 统计，验证宿主遗留预算与插件独立棘轮防增/收紧及 as never/apiLegacy 零容忍逻辑，并覆盖 isErrnoException 边界用例。
 * @updated 2026-12-28T04:43:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildMergedPluginTypeSafetyInventory,
  checkBudget,
  checkPluginTypeSafetyBudget,
  inspectSource,
  isCheckedPluginSource,
} from '../../scripts/checks/type-safety.mjs';
import { buildMergedUiPluginInventory } from '../../scripts/checks/ui.mjs';
import { isErrnoException } from '../../shared/errors.js';

test('inspectSource counts non-null, double assertions and apiLegacy calls', () => {
  const source = `
    const value = maybe!;
    const one = input as never;
    const two = input as unknown as string;
    const three = apiLegacy('/api/items');
  `;
  const escapes = inspectSource(source, 'sample.ts');
  assert.equal(escapes.nonNullAssertions, 1);
  assert.equal(escapes.asNever, 1);
  assert.equal(escapes.doubleAssertions, 1);
  assert.equal(escapes.apiLegacy, 1);
});

test('checkBudget rejects growth beyond the recorded count', () => {
  const budget = {
    nonNullAssertions: {},
    doubleAssertions: {},
    apiLegacy: { 'frontend/src/use-query/sample.ts': 1 },
  };
  const escapes = {
    'frontend/src/use-query/sample.ts': {
      nonNullAssertions: 0,
      doubleAssertions: 0,
      apiLegacy: 2,
      asNever: 0,
    },
  };
  const errors = checkBudget(escapes, budget);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /apiLegacy grew from 1 to 2/u);
});

test('checkBudget allows a recorded count and rejects as never', () => {
  const budget = {
    nonNullAssertions: { 'shared/sample.ts': 1 },
    doubleAssertions: {},
    apiLegacy: {},
  };
  const escapes = {
    'shared/sample.ts': {
      nonNullAssertions: 1,
      doubleAssertions: 0,
      apiLegacy: 0,
      asNever: 1,
    },
  };
  const errors = checkBudget(escapes, budget);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /as never/u);
});

test('checkBudget requires tightening when legacy counts shrink or reach zero', () => {
  const budget = {
    nonNullAssertions: {},
    doubleAssertions: {},
    apiLegacy: {
      'frontend/src/use-query/shrunk.ts': 2,
      'frontend/src/use-query/migrated.ts': 1,
    },
  };
  const escapes = {
    'frontend/src/use-query/shrunk.ts': {
      nonNullAssertions: 0,
      doubleAssertions: 0,
      apiLegacy: 1,
      asNever: 0,
    },
  };
  const errors = checkBudget(escapes, budget);
  assert.equal(errors.length, 2);
  assert.match(errors[0] ?? '', /shrunk\.ts: apiLegacy shrank from 2 to 1/u);
  assert.match(errors[1] ?? '', /migrated\.ts: apiLegacy shrank from 1 to 0/u);
});

test('isCheckedPluginSource matches plugin src files and excludes tests, stories, and d.ts', () => {
  assert.equal(isCheckedPluginSource('examples/plugins/demo/src/client/App.tsx'), true);
  assert.equal(isCheckedPluginSource('examples/plugins/demo/src/worker/index.ts'), true);
  assert.equal(isCheckedPluginSource('examples/plugins/demo/src/client/App.test.tsx'), false);
  assert.equal(isCheckedPluginSource('examples/plugins/demo/src/client/App.spec.ts'), false);
  assert.equal(isCheckedPluginSource('examples/plugins/demo/src/client/App.stories.tsx'), false);
  assert.equal(isCheckedPluginSource('examples/plugins/demo/src/types.d.ts'), false);
  assert.equal(isCheckedPluginSource('examples/plugins/demo/dist/client/index.js'), false);
});

test('checkPluginTypeSafetyBudget enforces zero-tolerance on asNever/apiLegacy and ratchets nonNull/doubleAssertions', () => {
  const budget = {
    nonNullAssertions: { 'examples/plugins/demo/src/client/App.tsx': 2 },
    doubleAssertions: { 'examples/plugins/demo/src/worker/index.ts': 1 },
  };
  assert.deepEqual(
    checkPluginTypeSafetyBudget(
      {
        'examples/plugins/demo/src/client/App.tsx': {
          nonNullAssertions: 2,
          doubleAssertions: 0,
          apiLegacy: 0,
          asNever: 0,
        },
        'examples/plugins/demo/src/worker/index.ts': {
          nonNullAssertions: 0,
          doubleAssertions: 1,
          apiLegacy: 0,
          asNever: 0,
        },
      },
      budget,
    ),
    [],
  );

  const hardErrors = checkPluginTypeSafetyBudget(
    {
      'examples/plugins/demo/src/client/App.tsx': {
        nonNullAssertions: 2,
        doubleAssertions: 0,
        apiLegacy: 1,
        asNever: 1,
      },
      'examples/plugins/demo/src/worker/index.ts': {
        nonNullAssertions: 0,
        doubleAssertions: 1,
        apiLegacy: 0,
        asNever: 0,
      },
    },
    budget,
  );
  assert.equal(hardErrors.length, 2);
  assert.ok(hardErrors.some((e) => e.includes('"as never"')));
  assert.ok(hardErrors.some((e) => e.includes('"apiLegacy"')));

  const ratchetErrors = checkPluginTypeSafetyBudget(
    {
      'examples/plugins/demo/src/client/App.tsx': {
        nonNullAssertions: 3,
        doubleAssertions: 0,
        apiLegacy: 0,
        asNever: 0,
      },
    },
    budget,
  );
  assert.equal(ratchetErrors.length, 2);
  assert.ok(ratchetErrors.some((e) => e.includes('nonNullAssertions grew from 2 to 3')));
  assert.ok(
    ratchetErrors.some(
      (e) =>
        e.includes('doubleAssertions shrank from 1 to 0') &&
        e.includes('scripts/checks/plugin-ratchet.json'),
    ),
  );
});

test('isErrnoException requires an object with a string code property', () => {
  const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' });
  assert.equal(isErrnoException(enoent), true);
  assert.equal(isErrnoException({ code: 'EEXIST' }), true);
  assert.equal(isErrnoException({}), false);
  assert.equal(isErrnoException(new Error('plain')), false);
  assert.equal(isErrnoException({ code: 404 }), false);
  assert.equal(isErrnoException(null), false);
  assert.equal(isErrnoException('ENOENT'), false);
});

test('plugin-inventory builders merge with existing plugin-ratchet.json without dropping sibling buckets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-plugin-ratchet-'));
  try {
    for (const rel of [
      'scripts/checks',
      'server',
      'shared',
      'desktop',
      'frontend/src',
      'packages/markdown/src',
      'examples/plugins/demo/src/client',
    ]) {
      await mkdir(join(dir, rel), { recursive: true });
    }
    await writeFile(
      join(dir, 'scripts/checks/plugin-ratchet.json'),
      JSON.stringify(
        {
          largeFiles: { 'examples/plugins/demo/src/client/old.ts': 700 },
          hardcodedHexColors: { demo: 2 },
          rawCheckbox: { 'examples/plugins/demo/src/client/View.tsx': 1 },
          rawTextarea: {},
          nonNullAssertions: { 'examples/plugins/demo/src/client/old.ts': 3 },
          doubleAssertions: { 'examples/plugins/demo/src/client/old.ts': 1 },
        },
        null,
        2,
      ),
    );
    await writeFile(
      join(dir, 'examples/plugins/demo/src/client/View.tsx'),
      'export function View({ x }: { x?: string }) { return <input type="checkbox" value={x!} />; }\n',
    );

    const mergedTypeSafety = await buildMergedPluginTypeSafetyInventory(dir);
    assert.deepEqual(mergedTypeSafety.largeFiles, {
      'examples/plugins/demo/src/client/old.ts': 700,
    });
    assert.deepEqual(mergedTypeSafety.rawCheckbox, {
      'examples/plugins/demo/src/client/View.tsx': 1,
    });
    assert.deepEqual(mergedTypeSafety.nonNullAssertions, {
      'examples/plugins/demo/src/client/View.tsx': 1,
    });

    const mergedUi = await buildMergedUiPluginInventory(dir);
    assert.deepEqual(mergedUi.nonNullAssertions, {
      'examples/plugins/demo/src/client/old.ts': 3,
    });
    assert.deepEqual(mergedUi.doubleAssertions, {
      'examples/plugins/demo/src/client/old.ts': 1,
    });
    assert.deepEqual(mergedUi.rawCheckbox, {
      'examples/plugins/demo/src/client/View.tsx': 1,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
