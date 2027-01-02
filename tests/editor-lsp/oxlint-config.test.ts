/**
 * @file 回归验证 .oxlintrc.json 与 .oxlintrc.type-aware.json 的关键配置不变量（循环依赖、前端 React/A11y/Compiler、后端 Node 协议、插件 dist 忽略、类型感知 Promise 防线及测试豁免）。
 * @implementation 将仓库真实的 Oxlint 配置文件复制到隔离临时夹具目录，运行本地 oxlint 二进制并解析 JSON 诊断，确保根级 plugins + overrides 分域规则、ignorePatterns 与 type-aware 规则不会静默失效。
 * @updated 2026-12-28T13:04:00-08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OXLINT_BIN = join(REPO_ROOT, 'node_modules', 'oxlint', 'bin', 'oxlint');

interface OxlintDiagnostic {
  readonly code: string;
  readonly filename: string;
  readonly severity: string;
}

interface OxlintJsonReport {
  readonly diagnostics: readonly OxlintDiagnostic[];
}

async function writeFixtureFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
  }
}

async function runOxlintJson(
  cwd: string,
  targets: readonly string[],
  extraArgs: readonly string[] = [],
): Promise<readonly OxlintDiagnostic[]> {
  try {
    const { stdout } = await execFileAsync(
      process.execPath,
      [OXLINT_BIN, '--format=json', ...extraArgs, ...targets],
      { cwd },
    );
    const parsed = JSON.parse(stdout) as OxlintJsonReport;
    return parsed.diagnostics;
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string };
    if (err.stdout && err.stdout.trim().startsWith('{')) {
      const parsed = JSON.parse(err.stdout) as OxlintJsonReport;
      return parsed.diagnostics;
    }
    throw error;
  }
}

async function createBaseFixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'atelier-oxlint-config-'));
  await copyFile(join(REPO_ROOT, '.oxlintrc.json'), join(root, '.oxlintrc.json'));
  await writeFixtureFiles(root, {
    'package.json': JSON.stringify({
      name: 'oxlint-fixture',
      type: 'module',
      imports: {
        '#shared/*': './shared/*',
        '#server/*': './server/*',
      },
    }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
      },
    }),
    'frontend/tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        strict: true,
        baseUrl: '.',
        paths: {
          '@/*': ['./src/*'],
          '@features/*': ['./src/features/*'],
        },
      },
    }),
  });
  return root;
}

test('oxlint config catches synthetic circular dependencies via import/no-cycle', async () => {
  const root = await createBaseFixture();
  try {
    await writeFixtureFiles(root, {
      'shared/cycle-a.ts':
        "import { b } from '#shared/cycle-b.ts';\nexport const a = () => b() + 1;\n",
      'shared/cycle-b.ts':
        "import { a } from '#shared/cycle-a.ts';\nexport const b = () => a() + 1;\n",
      'frontend/src/features/a.ts':
        "import { fb } from '@features/b';\nexport const fa = () => fb() + 1;\n",
      'frontend/src/features/b.ts':
        "import { fa } from '@features/a';\nexport const fb = () => fa() + 1;\n",
    });

    const sharedDiags = await runOxlintJson(root, ['shared']);
    assert.ok(
      sharedDiags.some((d) => d.code === 'import(no-cycle)' && d.severity === 'error'),
      `expected import(no-cycle) error on #shared/* cycle, got: ${JSON.stringify(sharedDiags)}`,
    );

    const feDiags = await runOxlintJson(root, ['frontend/src']);
    assert.ok(
      feDiags.some((d) => d.code === 'import(no-cycle)' && d.severity === 'error'),
      `expected import(no-cycle) error on @features/* cycle, got: ${JSON.stringify(feDiags)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('oxlint config enforces frontend React, A11y, and React Compiler rules via overrides', async () => {
  const root = await createBaseFixture();
  try {
    await writeFixtureFiles(root, {
      'frontend/src/bad-component.tsx': [
        "import { useState } from 'react';",
        'export function BadComponent({ flag }: { flag: boolean }) {',
        '  if (flag) {',
        '    const [count] = useState(0);',
        '    return <button role="switch">{count}</button>;',
        '  }',
        '  const now = Date.now();',
        '  return <button role="switch">{now}</button>;',
        '}',
        '',
      ].join('\n'),
    });

    const diagnostics = await runOxlintJson(root, ['frontend/src']);
    const codes = new Set(diagnostics.filter((d) => d.severity === 'error').map((d) => d.code));
    assert.ok(
      codes.has('react-hooks(rules-of-hooks)'),
      `expected react-hooks(rules-of-hooks) error, got: ${JSON.stringify(Array.from(codes))}`,
    );
    assert.ok(
      codes.has('jsx-a11y(role-has-required-aria-props)'),
      `expected jsx-a11y(role-has-required-aria-props) error, got: ${JSON.stringify(Array.from(codes))}`,
    );
    assert.ok(
      codes.has('react(purity)'),
      `expected react(purity) error, got: ${JSON.stringify(Array.from(codes))}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('oxlint config enforces server unicorn/prefer-node-protocol via overrides', async () => {
  const root = await createBaseFixture();
  try {
    await writeFixtureFiles(root, {
      'server/bad-node-import.ts':
        "import { join } from 'path';\nexport const buildPath = (a: string, b: string) => join(a, b);\n",
    });

    const diagnostics = await runOxlintJson(root, ['server']);
    assert.ok(
      diagnostics.some((d) => d.code === 'unicorn(prefer-node-protocol)' && d.severity === 'error'),
      `expected unicorn(prefer-node-protocol) error, got: ${JSON.stringify(diagnostics)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('oxlint config ignores compiled plugin bundles under examples/plugins/*/dist/**', async () => {
  const root = await createBaseFixture();
  try {
    await writeFixtureFiles(root, {
      'examples/plugins/demo/dist/client/index.mjs': [
        'export const bad = new Promise((r) => setTimeout(r, 10));',
        'export const x = (1 === 1) ? 1 : 2;',
        'const a = 1; a = 2;',
        '',
      ].join('\n'),
      'examples/plugins/demo/src/shared/clean.ts': 'export const ok = 1;\n',
    });

    const diagnostics = await runOxlintJson(root, ['examples/plugins']);
    assert.equal(
      diagnostics.length,
      0,
      `expected examples/plugins/*/dist/** to be ignored with 0 diagnostics, got: ${JSON.stringify(diagnostics)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('oxlint config catches type-only circular dependencies (ignoreTypes: false)', async () => {
  const root = await createBaseFixture();
  try {
    await writeFixtureFiles(root, {
      'shared/type-a.ts':
        "import type { TypeB } from './type-b.ts';\nexport interface TypeA { b?: TypeB; }\n",
      'shared/type-b.ts':
        "import type { TypeA } from './type-a.ts';\nexport interface TypeB { a?: TypeA; }\n",
    });

    const diagnostics = await runOxlintJson(root, ['shared']);
    assert.ok(
      diagnostics.some((d) => d.code === 'import(no-cycle)' && d.severity === 'error'),
      `expected import(no-cycle) error on type-only cycle, got: ${JSON.stringify(diagnostics)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('oxlint config enforces eslint/no-promise-executor-return in prod while exempting tests and scripts', async () => {
  const root = await createBaseFixture();
  try {
    await writeFixtureFiles(root, {
      'server/bad-promise.ts':
        'export const wait = () => new Promise<void>((r) => setTimeout(r, 10));\n',
      'server/ok-promise.test.ts':
        'export const wait = () => new Promise<void>((r) => setTimeout(r, 10));\n',
      'scripts/ok-script.mts':
        'export const wait = () => new Promise<void>((r) => setTimeout(r, 10));\n',
    });

    const prodDiags = await runOxlintJson(root, ['server/bad-promise.ts']);
    assert.ok(
      prodDiags.some(
        (d) => d.code === 'eslint(no-promise-executor-return)' && d.severity === 'error',
      ),
      `expected eslint(no-promise-executor-return) error in prod, got: ${JSON.stringify(prodDiags)}`,
    );

    const exemptedDiags = await runOxlintJson(root, [
      'server/ok-promise.test.ts',
      'scripts/ok-script.mts',
    ]);
    assert.equal(
      exemptedDiags.filter((d) => d.code === 'eslint(no-promise-executor-return)').length,
      0,
      `expected tests and scripts to be exempted, got: ${JSON.stringify(exemptedDiags)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('type-aware oxlint config catches floating promises and non-thenable awaits while exempting test files from no-floating-promises', async () => {
  const root = await createBaseFixture();
  try {
    await copyFile(
      join(REPO_ROOT, '.oxlintrc.type-aware.json'),
      join(root, '.oxlintrc.type-aware.json'),
    );
    await symlink(
      join(REPO_ROOT, 'node_modules'),
      join(root, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    await writeFixtureFiles(root, {
      'server/async-defect.ts': [
        'export async function badProd(): Promise<void> {',
        '  Promise.resolve(1);',
        '  await 123;',
        '}',
        '',
      ].join('\n'),
      'server/async-defect.test.ts': [
        'export async function badTest(): Promise<void> {',
        '  Promise.resolve(1);',
        '  await 123;',
        '}',
        '',
      ].join('\n'),
    });

    const diagnostics = await runOxlintJson(
      root,
      ['server'],
      ['--type-aware', '-c', '.oxlintrc.type-aware.json'],
    );
    const prodDiags = diagnostics.filter((d) => d.filename.endsWith('async-defect.ts'));
    const testDiags = diagnostics.filter((d) => d.filename.endsWith('async-defect.test.ts'));

    assert.ok(
      prodDiags.some(
        (d) => d.code === 'typescript(no-floating-promises)' && d.severity === 'error',
      ),
      `expected no-floating-promises error in prod file, got: ${JSON.stringify(prodDiags)}`,
    );
    assert.ok(
      prodDiags.some((d) => d.code === 'typescript(await-thenable)' && d.severity === 'error'),
      `expected await-thenable error in prod file, got: ${JSON.stringify(prodDiags)}`,
    );
    assert.equal(
      testDiags.filter((d) => d.code === 'typescript(no-floating-promises)').length,
      0,
      `expected test file to be exempted from no-floating-promises, got: ${JSON.stringify(testDiags)}`,
    );
    assert.ok(
      testDiags.some((d) => d.code === 'typescript(await-thenable)' && d.severity === 'error'),
      `expected await-thenable to remain enforced in test file, got: ${JSON.stringify(testDiags)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
