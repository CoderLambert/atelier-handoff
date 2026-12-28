/**
 * @file 验证受控代码格式化执行器（Prettier / Biome 路由、超时保护、停用拦截与路径穿越护栏）。
 * @implementation 使用临时项目目录与受控 mock JS 格式化脚本验证 workspace node_modules 安全解析、biome.json 优先级与失败降级。
 * @updated 2026-12-28T11:32:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildFormatterArgs,
  computeFullDocumentTextEdit,
  computeMinimalDocumentTextEdits,
  disposeOxfmtLspPool,
  formatProjectDocument,
  inferFormatterLanguage,
} from '#server/modules/lsp/index.js';

async function setupMockPackage(
  projectRoot: string,
  pkgName: string,
  binName: string,
  script: string,
) {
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
    await setupMockPackage(root, 'prettier', 'prettier', `process.stdout.write('/* prettier */');`);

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
  const original =
    ['const a=1', 'const keep1 = 10;', 'const keep2 = 20;', 'const b=2', 'const keep3 = 30;'].join(
      '\n',
    ) + '\n';
  const formatted =
    [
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

test('formatProjectDocument uses host-managed Prettier in-process ESM API for MD, JSON, JSONC, YAML, GraphQL and isolates syntax errors', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-prettier-esm-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-prettier-esm-data-'));
  try {
    await writeFile(join(root, 'README.md'), '#  Hello   World\n\n-  item\n', 'utf8');
    await writeFile(join(root, 'config.json'), '{"a":1,"b":2}\n', 'utf8');
    await writeFile(join(root, 'settings.jsonc'), '// comment\n{"a":1}\n', 'utf8');
    await writeFile(join(root, 'ci.yaml'), 'name:   ci\n', 'utf8');
    await writeFile(join(root, 'schema.graphql'), 'type Query{ok:Boolean}\n', 'utf8');
    await writeFile(join(root, 'broken.json'), '{bad json', 'utf8');

    const pkgDir = join(dataDir, 'editor-extensions', 'packages', 'formatter.prettier');
    await mkdir(join(pkgDir, 'bin'), { recursive: true });
    await writeFile(
      join(pkgDir, 'install-receipt.json'),
      JSON.stringify({
        version: 1,
        extensionId: 'formatter.prettier',
        packageName: 'prettier',
        packageVersion: '3.10.1',
        integrity: 'sha512-test',
        platform: process.platform,
        arch: process.arch,
        entryRelativePath: 'bin/prettier.cjs',
        installedAt: new Date().toISOString(),
      }),
      'utf8',
    );
    await writeFile(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: 'prettier',
        version: '3.10.1',
        bin: { prettier: './bin/prettier.cjs' },
      }),
      'utf8',
    );
    // If subprocess were mistakenly spawned instead of managed in-process ESM API, exit(99) fails the test.
    await writeFile(join(pkgDir, 'bin', 'prettier.cjs'), 'process.exit(99);\n', 'utf8');
    await writeFile(
      join(pkgDir, 'index.mjs'),
      [
        'export async function resolveConfig(_file, opts) {',
        '  if (opts?.useCache !== false) throw new Error("Expected useCache: false");',
        '  return { semi: true };',
        '}',
        'export async function format(source, opts) {',
        '  if (opts.filepath.endsWith("broken.json")) {',
        '    throw new SyntaxError("Unexpected token");',
        '  }',
        '  if (opts.filepath.endsWith(".json")) {',
        '    return JSON.stringify(JSON.parse(source), null, opts.tabWidth ?? 2) + "\\n";',
        '  }',
        '  if (opts.filepath.endsWith(".jsonc")) {',
        '    return source.replace("{\\"a\\":1}", "{\\n  \\"a\\": 1\\n}");',
        '  }',
        '  if (opts.filepath.endsWith(".md")) {',
        '    return source.replace("#  Hello   World", "# Hello World").replace("-  item", "- item");',
        '  }',
        '  if (opts.filepath.endsWith(".yaml")) {',
        '    return source.replace("name:   ci", "name: ci");',
        '  }',
        '  if (opts.filepath.endsWith(".graphql")) {',
        '    return source.replace("type Query{ok:Boolean}", "type Query { ok: Boolean }");',
        '  }',
        '  return source;',
        '}',
      ].join('\n'),
      'utf8',
    );

    const mdRes = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'README.md',
      content: '#  Hello   World\n\n-  item\n',
      isExtensionEnabled: (_pid, id) => id === 'formatter.prettier',
    });
    assert.equal(mdRes.formatted, true);
    assert.equal(mdRes.formatterId, 'formatter.prettier');
    assert.equal(mdRes.edits.length, 2);

    const jsonRes = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'config.json',
      content: '{"a":1,"b":2}\n',
      tabSize: 2,
      insertSpaces: true,
      isExtensionEnabled: (_pid, id) => id === 'formatter.prettier',
    });
    assert.equal(jsonRes.formatted, true);
    assert.equal(jsonRes.edits[0]?.newText, '{\n  "a": 1,\n  "b": 2\n}\n');

    const jsoncRes = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'settings.jsonc',
      content: '// comment\n{"a":1}\n',
      isExtensionEnabled: (_pid, id) => id === 'formatter.prettier',
    });
    assert.equal(jsoncRes.formatted, true);

    const yamlRes = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'ci.yaml',
      content: 'name:   ci\n',
      isExtensionEnabled: (_pid, id) => id === 'formatter.prettier',
    });
    assert.equal(yamlRes.formatted, true);
    assert.equal(yamlRes.edits[0]?.newText, 'name: ci\n');

    const gqlRes = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'schema.graphql',
      content: 'type Query{ok:Boolean}\n',
      isExtensionEnabled: (_pid, id) => id === 'formatter.prettier',
    });
    assert.equal(gqlRes.formatted, true);
    assert.equal(gqlRes.edits[0]?.newText, 'type Query { ok: Boolean }\n');

    const brokenRes = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'broken.json',
      content: '{bad json',
      isExtensionEnabled: (_pid, id) => id === 'formatter.prettier',
    });
    assert.equal(brokenRes.formatted, false);
    assert.equal(brokenRes.formatterId, 'formatter.prettier');
    assert.equal(brokenRes.edits.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument routes Python, Go, Rust, TOML, and Shell files to official CLI formatters', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-multilang-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-multilang-data-'));
  try {
    const cases = [
      {
        file: 'app.py',
        lang: 'python',
        formatterId: 'formatter.ruff',
        expectedArgPart: 'format',
        input: 'x=1\n',
        output: 'x = 1\n',
      },
      {
        file: 'main.go',
        lang: 'go',
        formatterId: 'formatter.gofmt',
        expectedArgPart: null,
        input: 'package main\nfunc f(){}\n',
        output: 'package main\n\nfunc f() {}\n',
      },
      {
        file: 'lib.rs',
        lang: 'rust',
        formatterId: 'formatter.rustfmt',
        expectedArgPart: '--emit',
        input: 'fn main(){}\n',
        output: 'fn main() {}\n',
      },
      {
        file: 'Cargo.toml',
        lang: 'toml',
        formatterId: 'formatter.taplo',
        expectedArgPart: 'fmt',
        input: 'name="demo"\n',
        output: 'name = "demo"\n',
      },
      {
        file: 'deploy.sh',
        lang: 'shell',
        formatterId: 'formatter.shfmt',
        expectedArgPart: '-filename',
        input: 'if [ -f a ];then echo 1;fi\n',
        output: 'if [ -f a ]; then echo 1; fi\n',
      },
    ] as const;

    for (const tc of cases) {
      assert.equal(inferFormatterLanguage(tc.file), tc.lang);
      await writeFile(join(root, tc.file), tc.input, 'utf8');
      let capturedArgs: readonly string[] = [];

      const res = await formatProjectDocument({
        projectId: 'p1',
        projectRoot: root,
        dataDir,
        relativePath: tc.file,
        content: tc.input,
        tabSize: 2,
        insertSpaces: true,
        isExtensionEnabled: () => true,
        resolveExecutable: async ({ spec }) => ({
          source: 'system-path',
          command: `/usr/bin/${spec.binName}`,
          args: [],
          entryPath: `/usr/bin/${spec.binName}`,
        }),
        runProcess: async (params) => {
          capturedArgs = params.args;
          return { ok: true, stdout: tc.output };
        },
      });

      assert.equal(res.formatted, true, `Expected formatted=true for ${tc.file}`);
      assert.equal(res.formatterId, tc.formatterId);
      assert.ok(res.edits.length >= 1);
      if (tc.expectedArgPart) {
        assert.ok(
          capturedArgs.includes(tc.expectedArgPart),
          `Expected args for ${tc.formatterId} to include ${tc.expectedArgPart}, got ${JSON.stringify(capturedArgs)}`,
        );
      }
    }

    const shfmtArgs = buildFormatterArgs(
      'formatter.shfmt',
      { source: 'system-path', command: '/usr/bin/shfmt', args: [], entryPath: '/usr/bin/shfmt' },
      '/tmp/test.sh',
      { insertSpaces: true, tabSize: 2 },
    );
    assert.deepEqual(shfmtArgs, ['-filename', '/tmp/test.sh', '-i', '2', '-']);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument retries shfmt without -filename when legacy shfmt v2 rejects -filename', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-shfmt-v2-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-shfmt-v2-data-'));
  try {
    const input = 'usage(  ) { echo hi; }\n';
    await writeFile(join(root, 'script.sh'), input, 'utf8');
    const invocations: (readonly string[])[] = [];

    const res = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'script.sh',
      content: input,
      tabSize: 2,
      insertSpaces: true,
      isExtensionEnabled: () => true,
      resolveExecutable: async () => ({
        source: 'system-path',
        command: '/usr/bin/shfmt',
        args: [],
        entryPath: '/usr/bin/shfmt',
      }),
      runProcess: async (params) => {
        invocations.push(params.args);
        if (params.args.includes('-filename')) {
          return {
            ok: false,
            stdout: '',
            stderr: 'flag provided but not defined: -filename\n',
          };
        }
        return { ok: true, stdout: 'usage() {\n  echo hi\n}\n' };
      },
    });

    assert.equal(res.formatted, true);
    assert.equal(res.formatterId, 'formatter.shfmt');
    assert.equal(invocations.length, 2);
    assert.ok(invocations[0]?.includes('-filename'));
    assert.deepEqual(invocations[1], ['-i', '2', '-']);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument falls back to next candidate formatter when primary candidate fails', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-fallback-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-fallback-data-'));
  try {
    await writeFile(join(root, 'biome.json'), '{}\n', 'utf8');
    await writeFile(join(root, 'index.ts'), 'const x=1\n', 'utf8');
    const attempted: string[] = [];

    const res = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'index.ts',
      content: 'const x=1\n',
      isExtensionEnabled: () => true,
      resolveExecutable: async ({ extensionId }) => ({
        source: 'system-path',
        command: extensionId,
        args: [],
        entryPath: extensionId,
      }),
      runProcess: async ({ command }) => {
        attempted.push(command);
        if (command === 'formatter.biome') {
          return { ok: false, stdout: '', stderr: 'biome failed' };
        }
        return { ok: true, stdout: 'const x = 1;\n' };
      },
    });

    assert.deepEqual(attempted, ['formatter.biome', 'formatter.oxfmt']);
    assert.equal(res.formatted, true);
    assert.equal(res.formatterId, 'formatter.oxfmt');
    assert.ok(res.edits.length >= 1);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument retries shfmt without -filename on unknown flag / invalid option stderr variants', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-shfmt-flag-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-shfmt-flag-data-'));
  try {
    const input = 'usage(  ) { echo hi; }\n';
    await writeFile(join(root, 'script.sh'), input, 'utf8');
    const invocations: (readonly string[])[] = [];

    const res = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'script.sh',
      content: input,
      tabSize: 2,
      insertSpaces: true,
      isExtensionEnabled: () => true,
      resolveExecutable: async () => ({
        source: 'system-path',
        command: '/usr/bin/shfmt',
        args: [],
        entryPath: '/usr/bin/shfmt',
      }),
      runProcess: async (params) => {
        invocations.push(params.args);
        if (params.args.includes('-filename')) {
          return {
            ok: false,
            stdout: '',
            stderr: 'shfmt: unknown flag: -filename\n',
          };
        }
        return { ok: true, stdout: 'usage() {\n  echo hi\n}\n' };
      },
    });

    assert.equal(res.formatted, true);
    assert.equal(res.formatterId, 'formatter.shfmt');
    assert.equal(invocations.length, 2);
    assert.ok(invocations[0]?.includes('-filename'));
    assert.deepEqual(invocations[1], ['-i', '2', '-']);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument surfaces sanitized first-line stderr error when formatter fails', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-shfmt-err-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-shfmt-err-data-'));
  try {
    const input = 'if [ 1 -eq 1 ]; then\n';
    await writeFile(join(root, 'broken.sh'), input, 'utf8');

    const res = await formatProjectDocument({
      projectId: 'p1',
      projectRoot: root,
      dataDir,
      relativePath: 'broken.sh',
      content: input,
      isExtensionEnabled: () => true,
      resolveExecutable: async () => ({
        source: 'system-path',
        command: '/usr/bin/shfmt',
        args: [],
        entryPath: '/usr/bin/shfmt',
      }),
      runProcess: async () => ({
        ok: false,
        stdout: '',
        stderr: 'broken.sh:1:1: reached EOF without matching "if" with "fi"\nextra detail\n',
      }),
    });

    assert.equal(res.formatted, false);
    assert.equal(res.formatterId, 'formatter.shfmt');
    assert.equal(res.edits.length, 0);
    assert.equal(res.error, 'broken.sh:1:1: reached EOF without matching "if" with "fi"');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

function applyLspEdits(
  text: string,
  edits: readonly {
    readonly range: {
      readonly line: number;
      readonly column: number;
      readonly endLine: number;
      readonly endColumn: number;
    };
    readonly newText: string;
  }[],
): string {
  const lineStarts: number[] = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') lineStarts.push(i + 1);
  }
  const offsetOf = (line: number, column: number) =>
    (lineStarts[Math.max(0, Math.min(line - 1, lineStarts.length - 1))] ?? 0) + (column - 1);
  const sorted = [...edits].sort((a, b) => {
    const da = offsetOf(b.range.line, b.range.column) - offsetOf(a.range.line, a.range.column);
    return da !== 0
      ? da
      : offsetOf(b.range.endLine, b.range.endColumn) - offsetOf(a.range.endLine, a.range.endColumn);
  });
  let out = text;
  for (const edit of sorted) {
    const start = offsetOf(edit.range.line, edit.range.column);
    const end = offsetOf(edit.range.endLine, edit.range.endColumn);
    out = out.slice(0, start) + edit.newText + out.slice(end);
  }
  return out;
}

test('formatProjectDocument uses pooled resident oxfmt --lsp and respects .oxfmtrc.json', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-oxfmt-lsp-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-oxfmt-lsp-data-'));
  const oxfmtBin = join(process.cwd(), 'node_modules', 'oxfmt', 'bin', 'oxfmt');
  try {
    await writeFile(join(root, '.oxfmtrc.json'), JSON.stringify({ singleQuote: true }), 'utf8');
    await writeFile(join(root, 'sample.ts'), 'const   msg:string="hello";\n', 'utf8');

    const resolveOxfmt = async () => ({
      source: 'managed' as const,
      command: process.execPath,
      args: [oxfmtBin],
      entryPath: oxfmtBin,
    });

    const first = await formatProjectDocument({
      projectId: 'p-oxfmt-lsp',
      projectRoot: root,
      dataDir,
      relativePath: 'sample.ts',
      content: 'const   msg:string="hello";\n',
      isExtensionEnabled: (_pid, id) => id === 'formatter.oxfmt',
      resolveExecutable: resolveOxfmt,
    });
    assert.equal(first.formatted, true);
    assert.equal(first.formatterId, 'formatter.oxfmt');
    assert.equal(
      applyLspEdits('const   msg:string="hello";\n', first.edits),
      "const msg: string = 'hello';\n",
    );

    // Second call reuses the warm resident oxfmt --lsp instance.
    const second = await formatProjectDocument({
      projectId: 'p-oxfmt-lsp',
      projectRoot: root,
      dataDir,
      relativePath: 'sample.ts',
      content: 'const   ok:boolean=true;\n',
      isExtensionEnabled: (_pid, id) => id === 'formatter.oxfmt',
      resolveExecutable: resolveOxfmt,
    });
    assert.equal(second.formatted, true);
    assert.equal(second.formatterId, 'formatter.oxfmt');
    assert.equal(
      applyLspEdits('const   ok:boolean=true;\n', second.edits),
      'const ok: boolean = true;\n',
    );
  } finally {
    await disposeOxfmtLspPool();
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument applies project-config-first routing across Oxfmt, Prettier, Biome, and Taplo', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-routing-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-routing-data-'));
  try {
    await writeFile(join(root, 'app.ts'), 'const x=1;\n', 'utf8');
    await writeFile(join(root, 'Cargo.toml'), 'name="demo"\n', 'utf8');

    const pickWinner = async (relativePath: string) => {
      const res = await formatProjectDocument({
        projectId: 'p-route',
        projectRoot: root,
        dataDir,
        relativePath,
        content: 'const x=1;\n',
        isExtensionEnabled: () => true,
        resolveExecutable: async ({ extensionId }) => ({
          source: 'workspace',
          command: extensionId,
          args: [],
          entryPath: extensionId,
        }),
        runProcess: async ({ command }) => ({ ok: true, stdout: `/* ${command} */\n` }),
      });
      return res.formatterId;
    };

    // 1. No config -> defaults to Oxfmt for TS and Taplo for TOML.
    assert.equal(await pickWinner('app.ts'), 'formatter.oxfmt');
    assert.equal(await pickWinner('Cargo.toml'), 'formatter.taplo');

    // 2. .prettierrc.json present (without .oxfmtrc) -> routes to Prettier.
    await writeFile(join(root, '.prettierrc.json'), '{"singleQuote":true}\n', 'utf8');
    assert.equal(await pickWinner('app.ts'), 'formatter.prettier');

    // 3. .oxfmtrc.json present -> takes precedence over .prettierrc.json.
    await writeFile(join(root, '.oxfmtrc.json'), '{"singleQuote":true}\n', 'utf8');
    assert.equal(await pickWinner('app.ts'), 'formatter.oxfmt');

    // 4. biome.json present -> Biome takes precedence.
    await writeFile(join(root, 'biome.json'), '{}\n', 'utf8');
    assert.equal(await pickWinner('app.ts'), 'formatter.biome');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formatProjectDocument evicts hung oxfmt --lsp on timeout and falls back cleanly to --stdin-filepath subprocess', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fmt-oxfmt-fallback-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fmt-oxfmt-fallback-data-'));
  try {
    await setupMockPackage(
      root,
      'oxfmt',
      'oxfmt',
      [
        "if (process.argv.includes('--lsp')) {",
        '  setInterval(() => {}, 10_000);',
        '} else {',
        "  let input = '';",
        "  process.stdin.setEncoding('utf8');",
        "  process.stdin.on('data', (chunk) => { input += chunk; });",
        "  process.stdin.on('end', () => {",
        "    process.stdout.write(input.replace('const   x=1;', 'const x = 1;'));",
        '  });',
        '}',
      ].join('\n'),
    );
    await writeFile(join(root, 'fallback.ts'), 'const   x=1;\n', 'utf8');

    const res = await formatProjectDocument({
      projectId: 'p-oxfmt-fallback',
      projectRoot: root,
      dataDir,
      relativePath: 'fallback.ts',
      content: 'const   x=1;\n',
      timeoutMs: 400,
      isExtensionEnabled: (_pid, id) => id === 'formatter.oxfmt',
    });

    assert.equal(res.formatted, true);
    assert.equal(res.formatterId, 'formatter.oxfmt');
    assert.equal(applyLspEdits('const   x=1;\n', res.edits), 'const x = 1;\n');
  } finally {
    await disposeOxfmtLspPool();
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
