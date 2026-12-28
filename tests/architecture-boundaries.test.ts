/**
 * @file 验证跨层导入、宿主循环、共享动作纯声明约束和运行时入口边界。
 * @implementation 在临时源码树中覆盖解析规则、允许的依赖方向、循环检查扩展、shared/actions 白名单与热点文件行数上限。
 * @updated 2026-12-28T12:36:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { checkWorkbenchActions } from '../scripts/checks/architecture.mjs';
import { checkImportBoundaries } from '../scripts/checks/import-boundaries.mjs';

async function check(sources: Record<string, string>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'atelier-architecture-'));
  try {
    for (const directory of [
      'desktop',
      'server',
      'shared',
      'frontend/src',
      'scripts',
      'packages/markdown/src',
      'packages/markdown/scripts',
    ])
      await mkdir(join(root, directory), { recursive: true });
    for (const [file, source] of Object.entries({
      'frontend/tsconfig.json': JSON.stringify({
        compilerOptions: { paths: { '@/*': ['./src/*'], '@shared/*': ['../shared/*'] } },
      }),
      'desktop/host/runtime.mts': 'export interface Runtime {}',
      'desktop/host/window.mts': 'export const window = 1;',
      'desktop/preload.cts': 'export {};',
      'server/main.ts': 'export const server = 1;',
      'frontend/src/app.tsx': 'export const app = <main />;',
      'shared/desktop-host.ts': 'export interface Host {}',
      ...sources,
    })) {
      await mkdir(dirname(join(root, file)), { recursive: true });
      await writeFile(join(root, file), source);
    }
    return await checkImportBoundaries(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('runtime routes can call domain use cases, but neither can import composition', async () => {
  const allowed = {
    'server/app.ts': `import './http/git/routes.js'; import './modules/git/index.js';`,
    'server/http/git/routes.ts': `import '#server/modules/git/index.js';`,
    'server/modules/git/index.ts': 'export const useCase = 1;',
  };
  assert.deepEqual(await check(allowed), []);
  const errors = await check({
    ...allowed,
    'server/http/git/bad.ts': `import '../../app.js';`,
    'server/modules/git/bad.ts': `export * from '../../http/git/routes.js'; import '../../main.js';`,
  });
  assert.equal(
    errors.filter((error) => error.includes('cannot import runtime composition')).length,
    2,
  );
  assert.equal(errors.filter((error) => error.includes('cannot import HTTP adapters')).length, 1);
});

test('the runtime entry and HTTP files have independent size limits', async () => {
  const lines = (count: number) => 'export {};\n' + '// line\n'.repeat(count - 1);
  assert.deepEqual(
    await check({
      'server/app.ts': lines(360),
      'server/http/git/routes.ts': lines(350),
      'server/modules/git/service.ts': lines(351),
    }),
    [],
  );
  const errors = await check({
    'server/app.ts': lines(361),
    'server/http/git/routes.ts': lines(351),
  });
  assert.ok(errors.some((error) => error.includes('server/app.ts: 361 lines')));
  assert.ok(errors.some((error) => error.includes('server/http/git/routes.ts: 351 lines')));
});

test('P2 composition, shared contracts and one-way host dependencies are allowed', async () => {
  assert.deepEqual(
    await check({
      'desktop/main.mts': `import './host/runtime.mjs'; import './host/window.mjs';`,
      'desktop/host/window.mts': `import type { Runtime } from './runtime.mjs';`,
      'desktop/host/runtime.mts': `import type { Host } from '#shared/desktop-host.js';`,
      'desktop/preload.cts': `import type { Host } from '../shared/desktop/host.js';`,
      'frontend/src/use-host.ts': `import type { Host } from '@shared/desktop/host';`,
      'server/main.ts': `import type { Host } from '../shared/desktop/host.js';`,
      'frontend/src/model.test.ts': `import test from 'node:test'; import assert from 'node:assert/strict';`,
    }),
    [],
  );
});

for (const specifier of [
  'node:fs',
  'node:sqlite',
  'fs/promises',
  'fs/promises?raw',
  'electron?raw',
  'child_process',
  'electron',
  'electron/renderer',
  '@electron/remote',
]) {
  test(`frontend rejects runtime module ${specifier}`, async () => {
    const errors = await check({ 'frontend/src/bad.ts': `import '${specifier}';` });
    assert.ok(
      errors.some((error) => error.includes('cannot import Node or Electron')),
      errors.join('\n'),
    );
  });
}

for (const [name, source] of [
  ['static import', `import '../../desktop/host/runtime.mjs';`],
  ['type import', `import type { Runtime } from '../../desktop/host/runtime.mjs';`],
  ['named re-export', `export { server } from '../../server/main.js';`],
  ['star re-export', `export * from '../../desktop/preload.cjs';`],
  ['dynamic import', `void import('../../server/main.js');`],
  ['template import', 'void import(`../../server/main.js`);'],
  ['require', `require('../../server/main.js');`],
  ['require.resolve', `require.resolve('../../server/main.js');`],
  ['import equals', `import server = require('../../server/main.js');`],
  ['inline import type', `type Runtime = import('../../desktop/host/runtime.mjs').Runtime;`],
  ['frontend alias traversal', `import '@/../../server/main.js';`],
  ['shared alias traversal', `export * from '@shared/../server/main.js';`],
  ['Vite root path', `import '/desktop/host/runtime.mjs?raw';`],
] as const) {
  test(`frontend rejects application implementations through ${name}`, async () => {
    const errors = await check({ 'frontend/src/bad.ts': source });
    assert.ok(
      errors.some((error) => error.includes('frontend cannot import desktop/server')),
      errors.join('\n'),
    );
  });
}

test('frontend aliases prefer exact names and try existing fallback targets', async () => {
  const errors = await check({
    'frontend/tsconfig.json': JSON.stringify({
      compilerOptions: {
        paths: {
          '@layer/*': ['./src/*'],
          '@layer/runtime': ['../server/main.ts'],
          '@fallback/*': ['./missing/*', '../server/*'],
        },
      },
    }),
    'frontend/src/bad.ts': `import '@layer/runtime'; import '@fallback/main.js';`,
  });
  assert.equal(
    errors.filter((error) => error.includes('frontend cannot import desktop/server')).length,
    2,
  );
});

test('shared contracts cannot depend on application implementations', async () => {
  const errors = await check({
    'shared/desktop-host.ts': `
      export * from '../server/main.js';
      export type { Runtime } from '../desktop/host/runtime.mjs';
      import '../frontend/src/app.js';
    `,
  });
  assert.equal(
    errors.filter((error) => error.includes('shared cannot import application')).length,
    3,
  );
});

test('shared contracts cannot pull Node runtime into frontend transitively', async () => {
  const errors = await check({
    'shared/desktop-host.ts': `import { readFile } from 'node:fs/promises';`,
  });
  assert.ok(
    errors.some((error) => error.includes('cannot import Node or Electron')),
    errors.join('\n'),
  );
});

test('desktop cannot reach runtime or frontend implementations', async () => {
  const errors = await check({
    'desktop/host/runtime.mts': `import '../../server/main.js';`,
    'desktop/main.mts': `import '../frontend/src/app.js';`,
    'desktop/preload.cts': `import '../packages/markdown/src/index.js';`,
    'packages/markdown/src/index.tsx': `export const markdown = <main />;`,
  });
  assert.equal(
    errors.filter((error) => error.includes('desktop cannot import runtime/frontend')).length,
    3,
  );
});

test('private host imports are restricted to the composition entry and host peers', async () => {
  const errors = await check({
    'desktop/other.mts': `export * from './host/window.mjs';`,
    'desktop/preload.cts': `void import('./host/runtime.mjs');`,
    'server/main.ts': `import '../desktop/host/runtime.mjs';`,
    'scripts/other.mts': `import '../desktop/host/window.mjs';`,
  });
  assert.equal(errors.filter((error) => error.includes('private desktop/host')).length, 4);
});

test('host cycles resolve .mjs, .js and directory indexes, including type edges', async () => {
  const errors = await check({
    'desktop/host/runtime.mts': `import type { Window } from './window.mjs';`,
    'desktop/host/window.mts': `export * from './support';`,
    'desktop/host/support/index.ts': `export type { Runtime } from '../runtime.mjs';`,
  });
  assert.ok(
    errors.some((error) =>
      error.includes(
        'desktop/host/runtime.mts -> desktop/host/window.mts -> desktop/host/support/index.ts -> desktop/host/runtime.mts',
      ),
    ),
    errors.join('\n'),
  );
});

test('host cycles include static dynamic imports and CommonJS source extensions', async () => {
  const errors = await check({
    'desktop/host/runtime.mts': `void import('./bridge.cjs');`,
    'desktop/host/bridge.cts': `require('./runtime.mjs');`,
  });
  assert.ok(
    errors.some((error) => error.includes('desktop/host dependency cycle')),
    errors.join('\n'),
  );
});

test('host self-imports are cycles', async () => {
  const errors = await check({ 'desktop/host/runtime.mts': `import './runtime.mjs';` });
  assert.ok(
    errors.some((error) => error.includes('desktop/host/runtime.mts -> desktop/host/runtime.mts')),
  );
});

test('source text, property names and import.meta URLs are not import edges', async () => {
  assert.deepEqual(
    await check({
      'frontend/src/strings.ts': `
        const example = "import 'node:fs';";
        const object = { require: 'electron' };
        // import '../../desktop/host/runtime.mjs';
      `,
      'desktop/host/runtime.mts': `new URL('../../server/main.js', import.meta.url);`,
    }),
    [],
  );
});

test('shared and server/modules reject circular imports across files', async () => {
  const errors = await check({
    'shared/a.ts': `import type { B } from './b.js'; export interface A { b?: B }`,
    'shared/b.ts': `import type { A } from './a.js'; export interface B { a?: A }`,
    'server/modules/runs/alpha.ts': `import './beta.js'; export const alpha = 1;`,
    'server/modules/runs/beta.ts': `import './alpha.js'; export const beta = 2;`,
  });
  assert.ok(
    errors.some((error) => error.includes('shared dependency cycle:')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('server/modules dependency cycle:')),
    errors.join('\n'),
  );
});

test('refactored hotspot ratchets reject oversized files', async () => {
  const lines = (count: number) => 'export {};\n' + '// line\n'.repeat(count - 1);
  assert.deepEqual(
    await check({
      'shared/types.ts': lines(300),
      'frontend/src/features/extensions/editor.tsx': lines(80),
    }),
    [],
  );
  const errors = await check({
    'shared/types.ts': lines(301),
    'frontend/src/features/extensions/editor.tsx': lines(81),
  });
  assert.ok(errors.some((error) => error.includes('shared/types.ts: 301 lines')));
  assert.ok(
    errors.some((error) => error.includes('frontend/src/features/extensions/editor.tsx: 81 lines')),
  );
});

test('shared/actions enforces pure imports, no barrel back-imports, 120-line limit, and bans legacy feature quick-actions', async () => {
  const lines = (count: number) => 'export {};\n' + '// line\n'.repeat(count - 1);
  assert.deepEqual(
    await check({
      'shared/actions/types.ts': lines(180),
      'shared/actions/git.ts': `import { z } from 'zod'; import './types.js'; export const ok = z.string();`,
      'shared/actions/index.ts': `export { type Action } from './types.js'; export { gitAction } from './git.js';`,
    }),
    [],
  );

  const errors = await check({
    'shared/actions/types.ts': 'export interface T {}',
    'shared/actions/index.ts': `export * from './types.js';`,
    'shared/actions/bad-ui.ts': `import { Sparkles } from 'lucide-react'; export const icon = Sparkles;`,
    'shared/actions/bad-barrel.ts': `import './index.js';`,
    'shared/actions/too-long.ts': lines(121),
    'frontend/src/features/git/quick-actions.ts': 'export const quickActions = [];',
  });
  assert.ok(
    errors.some(
      (error) =>
        error.includes('bad-ui.ts') && error.includes('shared/actions modules may only import zod'),
    ),
    errors.join('\n'),
  );
  assert.ok(
    errors.some(
      (error) => error.includes('bad-barrel.ts') && error.includes('without barrel back-imports'),
    ),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) =>
      error.includes('shared/actions/too-long.ts: 121 lines exceeds the 120-line boundary'),
    ),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('declare workbench actions in shared/actions/*.ts')),
    errors.join('\n'),
  );
});

test('checkWorkbenchActions detects unaggregated domain files, duplicate IDs, and invalid i18n or LLM tool metadata', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-action-check-'));
  try {
    await mkdir(join(root, 'shared/actions'), { recursive: true });
    await writeFile(join(root, 'shared/actions/types.ts'), 'export {};');
    await writeFile(join(root, 'shared/actions/git.ts'), 'export const gitActions = [];');
    await writeFile(join(root, 'shared/actions/orphan.ts'), 'export const orphanActions = [];');
    await writeFile(
      join(root, 'shared/actions/index.ts'),
      `import './git.js'; export const allWorkbenchActions = [];`,
    );

    const errors = await checkWorkbenchActions(
      root,
      [
        {
          id: 'git.aiCommit',
          group: 'git',
          titleKey: 'git:missing.key' as never,
          icon: 'sparkles',
          exposure: ['ui', 'llm'],
          llmToolName: 'Invalid-Name',
          llmDescription: 'short',
          riskLevel: 'ui',
          target: { kind: 'panel', panelId: 'atelier.git' },
        },
        {
          id: 'git.aiCommit',
          group: 'git',
          titleKey: 'git:commit.ai',
          icon: 'sparkles',
          exposure: ['ui'],
          target: { kind: 'panel', panelId: 'atelier.git' },
        },
        {
          id: 'git.chineseTool',
          group: 'git',
          titleKey: 'git:commit.ai',
          icon: 'sparkles',
          exposure: ['llm'],
          llmToolName: 'open_chinese_panel',
          llmDescription:
            '当用户希望查看指定工作区面板时调用此工具；仅展开界面，不会执行任何命令。',
          riskLevel: 'ui',
          inputShape: {
            surface: z.enum(['files', 'history']),
          },
          target: { kind: 'panel', panelId: 'atelier.git' },
        },
      ],
      { git: { 'commit.ai': ['AI 提交', 'AI commit'] } },
    );
    assert.ok(
      errors.some((item) => item.includes('orphan.ts: domain action module is not aggregated')),
    );
    assert.ok(errors.some((item) => item.includes('duplicate workbench action id')));
    assert.ok(errors.some((item) => item.includes('unknown i18n message key "git:missing.key"')));
    assert.ok(errors.some((item) => item.includes('llmToolName "Invalid-Name"')));
    assert.ok(errors.some((item) => item.includes('llmDescription')));
    assert.ok(
      errors.some(
        (item) =>
          item.includes('git.chineseTool') &&
          item.includes('inputShape field "surface" must provide a non-empty .describe'),
      ),
    );
    assert.equal(
      errors.some((item) => item.includes('git.chineseTool') && item.includes('llmDescription')),
      false,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('root-file allowlist blocks unauthorized flat files in refactored directories', async () => {
  const errors = await check({
    'desktop/host/rpc/core.mts': 'export const ok = 1;',
    'desktop/host/rogue-ipc.mts': 'export const bad = 1;',
  });
  assert.ok(
    errors.some(
      (error) =>
        error.includes('desktop/host/rogue-ipc.mts') &&
        error.includes('flat root file is forbidden'),
    ),
    errors.join('\n'),
  );
});

test('deep relative imports (../..) and intra-module barrel imports (./index) are rejected', async () => {
  const errors = await check({
    'server/modules/a/deep.ts': `import '../../store.js';`,
    'server/modules/a/self.ts': `import './index.js';`,
    'frontend/src/features/a/sub/deep.tsx': `import '../../b/view';`,
    'shared/desktop-rpc/bad.ts': `import './index';`,
  });
  assert.equal(errors.filter((e) => e.includes('deep relative imports')).length, 2);
  assert.equal(errors.filter((e) => e.includes('intra-module barrel imports')).length, 2);
});

test('frontend canonical @features/* and @components/* aliases reject @/features/* and @/components/*', async () => {
  const errors = await check({
    'frontend/src/app/sample.tsx': `import { Foo } from '@/features/chat'; import { Bar } from '@/components/ui/button';`,
  });
  assert.equal(errors.filter((e) => e.includes('use canonical alias')).length, 2);
});

test('production code rejects any type escapes and @ts-ignore directives', async () => {
  const errors = await check({
    'server/bad-any.ts': 'export const value = (1 as any);',
    'frontend/src/bad-ignore.ts': '// @ts-ignore\nexport const x = 1;',
    'tests/allowed.test.ts': 'export const ok = (1 as any);',
  });
  assert.ok(errors.some((e) => e.includes('server/bad-any.ts') && e.includes('as any')));
  assert.ok(
    errors.some((e) => e.includes('frontend/src/bad-ignore.ts') && e.includes('@ts-ignore')),
  );
  assert.ok(!errors.some((e) => e.includes('tests/allowed.test.ts')));
});

test('#desktop/* alias enforces cross-layer bans, private desktop/host encapsulation, and host cycles', async () => {
  const errors = await check({
    'server/main.ts': `import '#desktop/host/runtime.mjs';`,
    'shared/desktop-host.ts': `import type { Runtime } from '#desktop/host/runtime.mjs';`,
    'desktop/preload.cts': `import '#desktop/host/window.mjs';`,
    'desktop/host/runtime.mts': `import '#desktop/host/window.mjs';`,
    'desktop/host/window.mts': `export type { Runtime } from '#desktop/host/runtime.mjs';`,
  });
  assert.ok(
    errors.some((error) => error.includes('server cannot import desktop/frontend')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('shared cannot import application')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some(
      (error) => error.includes('desktop/preload.cts') && error.includes('private desktop/host'),
    ),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('desktop/host dependency cycle')),
    errors.join('\n'),
  );
});

test('AST type-safety guard catches generic any and @ts-nocheck without false-positiving on English prose', async () => {
  assert.deepEqual(
    await check({
      'shared/copy.ts': `
        // Note: any unsaved edits will be preserved as any other draft.
        export const message = 'treat input as any other text; Note: any item works';
      `,
    }),
    [],
  );
  const errors = await check({
    'server/bad-types.ts': `
      // @ts-nocheck
      export type MapLike = Record<string, any>;
      export type Box = Array<any>;
    `,
  });
  assert.ok(
    errors.some((error) => error.includes('type-safety escape "@ts-nocheck"')),
    errors.join('\n'),
  );
  assert.equal(
    errors.filter((error) => error.includes('type-safety escape "any"')).length,
    2,
    errors.join('\n'),
  );
});

test('Babel AST guard catches export-type cycles, cross-module internals, bare ../.., and subdirectory barrel back-imports', async () => {
  const errors = await check({
    'frontend/tsconfig.json': JSON.stringify({
      compilerOptions: {
        paths: {
          '@/*': ['./src/*'],
          '@features/*': ['./src/features/*'],
          '@shared/*': ['../shared/*'],
        },
      },
    }),
    'frontend/src/features/alpha/index.tsx': `export type { BetaType } from '@features/beta/internal';`,
    'frontend/src/features/beta/index.tsx': `export type { BetaType } from './internal';`,
    'frontend/src/features/beta/internal.ts': `export type BetaType = string;`,
    'frontend/src/features/beta/hooks/use-beta.ts': `import '../index';`,
    'frontend/src/app/shell.tsx': `import '@features/beta/internal';`,
    'server/modules/a/index.ts': `export type { B } from '../b/index.js';`,
    'server/modules/b/index.ts': `export type { A } from '../a/index.js';`,
    'server/modules/a/sub/deep.ts': `import '../..';`,
  });
  assert.ok(
    errors.some((error) => error.includes('cross-feature imports must go through')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('app shell imports into features must go through')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('intra-module barrel back-import is forbidden')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('server/modules dependency cycle')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((error) => error.includes('deep relative imports (../..*) are forbidden')),
    errors.join('\n'),
  );
});

test('SRP naming guard rejects compound "-and-" source files across core and plugin src while allowing tests', async () => {
  const errors = await check({
    'frontend/src/features/demo/use-vim-and-nav.ts': 'export const ok = true;',
    'shared/i18n/catalogs/en/foo-and-bar.ts': 'export const messages = {};',
    'examples/plugins/demo-plugin/src/client/state-and-ipc.ts': 'export const state = {};',
    'examples/plugins/demo-plugin/src/client/styles/base-and-shell.css': '.demo { color: red; }',
    'frontend/src/features/demo/styles/panel-and-modal.css': '.demo { color: blue; }',
    'frontend/src/features/demo/use-vim-and-nav.test.ts': 'export {};',
    'frontend/src/features/demo/use-vim-mode.ts': 'export const vim = true;',
  });
  const srpErrors = errors.filter((error) => error.includes('Single Responsibility Principle'));
  assert.equal(srpErrors.length, 5, srpErrors.join('\n'));
  assert.ok(srpErrors.some((error) => error.includes('use-vim-and-nav.ts')));
  assert.ok(srpErrors.some((error) => error.includes('foo-and-bar.ts')));
  assert.ok(srpErrors.some((error) => error.includes('state-and-ipc.ts')));
  assert.ok(srpErrors.some((error) => error.includes('base-and-shell.css')));
  assert.ok(srpErrors.some((error) => error.includes('panel-and-modal.css')));
});

test('plugin import guard rejects escaping relative paths and host internal aliases while allowing @atelier/plugin-sdk and intra-plugin imports', async () => {
  const errors = await check({
    'examples/plugins/demo-plugin/src/shared/types.ts': 'export type Ok = true;',
    'examples/plugins/demo-plugin/src/client/ok.tsx': `import type { Ok } from '../shared/types'; import '@atelier/plugin-sdk'; export type X = Ok;`,
    'examples/plugins/demo-plugin/src/client/escape.tsx': `import '../../../../../shared/desktop-host';`,
    'examples/plugins/demo-plugin/src/client/host-alias.tsx': `import '@shared/desktop-host'; import '#server/main.js';`,
  });
  assert.ok(
    errors.some((e) => e.includes('escape.tsx') && e.includes('escapes plugin root')),
    errors.join('\n'),
  );
  assert.equal(
    errors.filter((e) => e.includes('host-alias.tsx') && e.includes('host internal alias')).length,
    2,
    errors.join('\n'),
  );
  assert.equal(errors.filter((e) => e.includes('ok.tsx')).length, 0, errors.join('\n'));
});

test('no-export-star guard rejects wildcard and namespace re-exports in core production source while allowing explicit named exports and tests', async () => {
  const errors = await check({
    'server/modules/demo/types.ts': 'export type Demo = string;',
    'server/modules/demo/index.ts': `export * from './types.js';`,
    'shared/demo/index.ts': `export * as demoNs from './types.js';`,
    'shared/demo/types.ts': 'export const DEMO = 1;',
    'desktop/demo/index.ts': `export type * from './types.js';`,
    'desktop/demo/types.ts': 'export type DesktopDemo = string;',
    'frontend/src/features/demo/types.ts': 'export type UiDemo = string;',
    'frontend/src/features/demo/index.ts': `export type { UiDemo } from './types';`,
    'frontend/src/features/demo/demo.test.ts': `export * from './types';`,
  });
  const starErrors = errors.filter((e) => e.includes('wildcard re-export'));
  assert.equal(starErrors.length, 3, errors.join('\n'));
  assert.ok(starErrors.some((e) => e.includes('server/modules/demo/index.ts:1')));
  assert.ok(starErrors.some((e) => e.includes('shared/demo/index.ts:1')));
  assert.ok(starErrors.some((e) => e.includes('desktop/demo/index.ts:1')));
});

test('server/runtime must import server/modules through root index.ts while exempting tests', async () => {
  const errors = await check({
    'server/modules/git/index.ts': 'export const ok = 1;',
    'server/modules/git/internal.ts': 'export const secret = 2;',
    'server/runtime/good.ts': `import { ok } from '#server/modules/git/index.js'; export const a = ok;`,
    'server/runtime/bad.ts': `import { secret } from '#server/modules/git/internal.js'; export const b = secret;`,
    'server/runtime/bad.test.ts': `import { secret } from '#server/modules/git/internal.js'; export const c = secret;`,
  });
  const runtimeErrors = errors.filter((e) =>
    e.includes('runtime composition modules must import server/modules/'),
  );
  assert.equal(runtimeErrors.length, 1, errors.join('\n'));
  assert.ok(runtimeErrors[0]?.includes('server/runtime/bad.ts:1'), runtimeErrors[0]);
});

test('server/infra cannot import server/modules in production or test files', async () => {
  const errors = await check({
    'server/modules/git/index.ts': 'export const ok = 1;',
    'server/infra/bad.ts': `import { ok } from '#server/modules/git/index.js'; export const a = ok;`,
    'server/infra/bad.test.ts': `import { ok } from '#server/modules/git/index.js'; export const b = ok;`,
  });
  const infraErrors = errors.filter((e) =>
    e.includes('server/infra modules cannot import server/modules'),
  );
  assert.equal(infraErrors.length, 2, errors.join('\n'));
  assert.ok(infraErrors.some((e) => e.includes('server/infra/bad.ts:1')));
  assert.ok(infraErrors.some((e) => e.includes('server/infra/bad.test.ts:1')));
});
