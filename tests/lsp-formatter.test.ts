/**
 * @file 验证受控代码格式化执行器（Prettier / Biome 路由、超时保护、停用拦截与路径穿越护栏）。
 * @implementation 使用临时项目目录与受控 mock JS 格式化脚本验证 workspace node_modules 安全解析、biome.json 优先级与失败降级。
 * @updated 2026-12-21T08:36:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { computeFullDocumentTextEdit, computeMinimalDocumentTextEdits, formatProjectDocument } from '#server/modules/lsp/index.js';

async function setupMockPackage(projectRoot: string, pkgName: string, binName: string, script: string) {
  const pkgDir = join(projectRoot, 'node_modules', ...pkgName.split('/'));
  await mkdir(join(pkgDir, 'bin'), { recursive: true });
  await writeFile(
    join(pkgDir, 'package.json'),
    JSON.stringify({ name: pkgName, version: '1.0.0', bin: { [binName]: `./bin/${binName}.mjs` } }),
    'utf8',
  );
  await writeFile(join(pkgDir, 'bin', `${binName}.mjs`), script, 'utf8');
}

test('formatProjectDocument runs workspace prettier safely and emits minimal line-level TextEdit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-data-'));
  try {
    await writeFile(join(root, 'index.ts'), 'const x=1\n', 'utf8');
    await setupMockPackage(
      root,
      'prettier',
      'prettier',
      `
let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { data += c; });
process.stdin.on('end', () => {
  process.stdout.write(data.replace('const x=1', 'const x = 1;'));
});
`,
    );

    const res = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'index.ts',
      content: 'const x=1\n',
      isExtensionEnabled: (_pid, id) => id === 'formatter.prettier',
    });

    assert.equal(res.formatted, true);
    assert.equal(res.formatterId, 'formatter.prettier');
    assert.equal(res.edits.length, 1);
    assert.equal(res.edits[0]?.newText, 'const x = 1;\n');
    assert.deepEqual(res.edits[0]?.range, { line: 1, column: 1, endLine: 2, endColumn: 1 });

    // Disabled formatter returns empty edits without running.
    const disabled = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'index.ts',
      content: 'const x=1\n',
      isExtensionEnabled: () => false,
    });
    assert.equal(disabled.formatted, false);
    assert.equal(disabled.edits.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument prefers biome when biome.json exists and handles timeouts/errors safely', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-biome-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-biome-data-'));
  try {
    await writeFile(join(root, 'biome.json'), '{}\n', 'utf8');
    await writeFile(join(root, 'app.ts'), 'const y=2\n', 'utf8');

    await setupMockPackage(
      root,
      '@biomejs/biome',
      'biome',
      `
let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { data += c; });
process.stdin.on('end', () => {
  process.stdout.write('/* biome */\\n' + data);
});
`,
    );
    await setupMockPackage(
      root,
      'prettier',
      'prettier',
      `process.stdout.write('/* prettier */');`,
    );

    const res = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'app.ts',
      content: 'const y=2\n',
      isExtensionEnabled: () => true,
    });
    assert.equal(res.formatted, true);
    assert.equal(res.formatterId, 'formatter.biome');
    assert.equal(res.edits[0]?.newText, '/* biome */\n');
    assert.deepEqual(res.edits[0]?.range, { line: 1, column: 1, endLine: 1, endColumn: 1 });

    // Timeout fallback returns unformatted empty edits without throwing.
    const timedOut = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'app.ts',
      content: 'const y=2\n',
      timeoutMs: 30,
      runProcess: () => new Promise((r) => setTimeout(() => r({ ok: false, stdout: '' }), 50)),
      isExtensionEnabled: () => true,
    });
    assert.equal(timedOut.formatted, false);
    assert.equal(timedOut.edits.length, 0);

    // Path traversal is rejected.
    await assert.rejects(() =>
      formatProjectDocument({
        projectId: 'p1',
        projectRoot: root,
        dataDir,
        relativePath: '../escape.ts',
        content: 'const z = 1;',
      }),
    );

    // Unchanged content produces empty edits.
    assert.deepEqual(computeFullDocumentTextEdit('same\n', 'same\n'), []);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('computeMinimalDocumentTextEdits emits localized multi-hunk edits without touching unchanged lines', () => {
  const original = [
    'const a=1',
    'const keep1 = 10;',
    'const keep2 = 20;',
    'const b=2',
    'const keep3 = 30;',
  ].join('\n') + '\n';
  const formatted = [
    'const a = 1;',
    'const keep1 = 10;',
    'const keep2 = 20;',
    'const b = 2;',
    'const keep3 = 30;',
  ].join('\n') + '\n';

  const edits = computeMinimalDocumentTextEdits(original, formatted);
  assert.equal(edits.length, 2);
  assert.deepEqual(edits[0], {
    range: { line: 1, column: 1, endLine: 2, endColumn: 1 },
    newText: 'const a = 1;\n',
  });
  assert.deepEqual(edits[1], {
    range: { line: 4, column: 1, endLine: 5, endColumn: 1 },
    newText: 'const b = 2;\n',
  });

  // Identical content returns empty edits.
  assert.deepEqual(computeMinimalDocumentTextEdits(original, original), []);
});

test('computeMinimalDocumentTextEdits handles CRLF, EOF newline changes, and empty-file transitions', () => {
  const crlfOrig = 'a=1\r\nb=2\r\n';
  const crlfFmt = 'a = 1;\r\nb=2\r\n';
  const crlfEdits = computeMinimalDocumentTextEdits(crlfOrig, crlfFmt);
  assert.equal(crlfEdits.length, 1);
  assert.deepEqual(crlfEdits[0], {
    range: { line: 1, column: 1, endLine: 2, endColumn: 1 },
    newText: 'a = 1;\r\n',
  });

  // Adding trailing newline at EOF
  const eofAdd = computeMinimalDocumentTextEdits('const a = 1;', 'const a = 1;\n');
  assert.equal(eofAdd.length, 1);
  assert.equal(eofAdd[0]?.newText, 'const a = 1;\n');

  // Empty -> non-empty and non-empty -> empty
  const fromEmpty = computeMinimalDocumentTextEdits('', 'hello\n');
  assert.deepEqual(fromEmpty, [
    { range: { line: 1, column: 1, endLine: 1, endColumn: 1 }, newText: 'hello\n' },
  ]);
  const toEmpty = computeMinimalDocumentTextEdits('hello\n', '');
  assert.equal(toEmpty.length, 1);
  assert.equal(toEmpty[0]?.newText, '');
});
