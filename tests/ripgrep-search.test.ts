/**
 * @file 验证宿主 Ripgrep（`rg --json`）搜索引擎的参数安全、UTF-8 列号换算、截断终止与缺失降级。
 * @implementation 使用纯函数断言与受控 mock 可执行脚本覆盖真实子进程 NDJSON 解析、CJK 字节偏移换算、flag 注入防护、`maxMatches` 截断及 `ENOENT` 回退。
 * @updated 2026-12-26T07:25:00-06:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildRipgrepArgs,
  parseRipgrepJsonLine,
  runRipgrepSearch,
  utf8ByteOffsetToCharIndex,
} from '#server/infra/search/ripgrep-search.js';

test('buildRipgrepArgs isolates flag-like queries after -- and formats globs safely', () => {
  const args = buildRipgrepArgs({
    query: '--dangerous-flag',
    caseSensitive: true,
    regex: false,
    wholeWord: true,
    include: 'src/**/*.ts, {a,b}/*.tsx, !src/generated/**',
    exclude: 'dist/**, *.min.js',
  });

  const sepIdx = args.indexOf('--');
  assert.ok(sepIdx > 0);
  assert.equal(args[sepIdx + 1], '--dangerous-flag');
  assert.equal(args[sepIdx + 2], '.');
  assert.ok(args.includes('--case-sensitive'));
  assert.ok(args.includes('--fixed-strings'));
  assert.ok(args.includes('--word-regexp'));
  assert.ok(args.includes('--glob=src/**/*.ts'));
  assert.ok(args.includes('--glob={a,b}/*.tsx'));
  assert.ok(args.includes('--glob=!dist/**'));
  assert.ok(args.includes('--glob=!*.min.js'));
  assert.ok(args.includes('--glob=!src/generated/**'));
  assert.ok(args.includes('--glob=!.git/**'));
  assert.ok(args.includes('--glob=!**/node_modules/**'));
  // Default exclusions must come AFTER user includes so include:'**/*' cannot override them.
  assert.ok(args.indexOf('--glob=!.git/**') > args.indexOf('--glob=src/**/*.ts'));
  assert.ok(args.indexOf('--glob=!node_modules/**') > args.indexOf('--glob=src/**/*.ts'));
});

test('parseRipgrepJsonLine converts UTF-8 byte offsets to UTF-16 columns and enforces path filters', () => {
  const root = '/tmp/project-root';
  const lineText = 'const 中文 = "hello";\n';
  const helloByteStart = Buffer.byteLength('const 中文 = "', 'utf8');
  const helloByteEnd = helloByteStart + Buffer.byteLength('hello', 'utf8');
  assert.equal(utf8ByteOffsetToCharIndex(lineText, helloByteStart), 'const 中文 = "'.length);

  const jsonLine = JSON.stringify({
    type: 'match',
    data: {
      path: { text: './src/app.ts' },
      lines: { text: lineText },
      line_number: 12,
      submatches: [{ match: { text: 'hello' }, start: helloByteStart, end: helloByteEnd }],
    },
  });

  const parsed = parseRipgrepJsonLine(jsonLine, root);
  assert.ok(parsed);
  assert.equal(parsed.path, 'src/app.ts');
  assert.equal(parsed.matches.length, 1);
  assert.equal(parsed.matches[0]?.line, 12);
  assert.equal(parsed.matches[0]?.column, 'const 中文 = "'.length + 1);
  assert.equal(parsed.matches[0]?.matchLength, 5);

  // Path traversal and disallowed sensitive paths are dropped.
  const escapeLine = JSON.stringify({
    type: 'match',
    data: {
      path: { text: '../outside.ts' },
      lines: { text: 'secret\n' },
      line_number: 1,
      submatches: [{ match: { text: 'secret' }, start: 0, end: 6 }],
    },
  });
  assert.equal(parseRipgrepJsonLine(escapeLine, root), null);
  assert.equal(
    parseRipgrepJsonLine(jsonLine, root, (rel) => rel !== 'src/app.ts'),
    null,
  );
});

test('runRipgrepSearch streams mock rg NDJSON, enforces maxMatches truncation, and returns null on ENOENT', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-rg-'));
  try {
    const mockRgPath = join(root, 'mock-rg.mjs');
    const script = [
      `#!${process.execPath}`,
      `for (let i = 1; i <= 5; i += 1) {`,
      `  process.stdout.write(JSON.stringify({`,
      `    type: 'match',`,
      `    data: {`,
      `      path: { text: 'src/file' + i + '.ts' },`,
      `      lines: { text: 'const needle = ' + i + ';\\n' },`,
      `      line_number: i,`,
      `      submatches: [{ match: { text: 'needle' }, start: 6, end: 12 }],`,
      `    },`,
      `  }) + '\\n');`,
      `}`,
    ].join('\n');
    await writeFile(mockRgPath, script, 'utf8');
    await chmod(mockRgPath, 0o755);

    const res = await runRipgrepSearch({
      projectRoot: root,
      query: 'needle',
      maxMatches: 2,
      rgCommand: mockRgPath,
    });
    assert.ok(res);
    assert.equal(res.engine, 'ripgrep');
    assert.equal(res.matches.length, 2);
    assert.equal(res.truncated, true);
    assert.equal(res.truncatedReason, 'maxMatches');
    assert.equal(res.matches[0]?.path, 'src/file1.ts');
    assert.equal(res.matches[0]?.column, 7);

    // Non-existent rg binary returns null cleanly so callers can fall back to JS walker.
    const missing = await runRipgrepSearch({
      projectRoot: root,
      query: 'needle',
      rgCommand: join(root, 'definitely-missing-rg-bin'),
    });
    assert.equal(missing, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runRipgrepSearch decodes chunk-split UTF-8 CJK safely, reads summary.stats.searches, and returns null on exit code 2', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-rg-utf8-'));
  try {
    const mockSplitPath = join(root, 'mock-rg-split.mjs');
    const lineText = 'const 中文变量 = "target";\n';
    const startByte = Buffer.byteLength('const 中文变量 = "', 'utf8');
    const endByte = startByte + Buffer.byteLength('target', 'utf8');
    const payload =
      JSON.stringify({
        type: 'match',
        data: {
          path: { text: 'src/cn.ts' },
          lines: { text: lineText },
          line_number: 3,
          submatches: [{ match: { text: 'target' }, start: startByte, end: endByte }],
        },
      }) +
      '\n' +
      JSON.stringify({ type: 'summary', data: { stats: { searches: 42 } } }) +
      '\n';

    const script = [
      `#!${process.execPath}`,
      `const buf = Buffer.from(${JSON.stringify(payload)}, 'utf8');`,
      `// Split intentionally in the middle of a 3-byte Chinese UTF-8 character`,
      `const splitAt = buf.indexOf(Buffer.from('中', 'utf8')) + 1;`,
      `process.stdout.write(buf.subarray(0, splitAt));`,
      `setTimeout(() => { process.stdout.write(buf.subarray(splitAt)); }, 10);`,
    ].join('\n');
    await writeFile(mockSplitPath, script, 'utf8');
    await chmod(mockSplitPath, 0o755);

    const res = await runRipgrepSearch({
      projectRoot: root,
      query: 'target',
      rgCommand: mockSplitPath,
    });
    assert.ok(res);
    assert.equal(res.matches.length, 1);
    assert.equal(res.matches[0]?.preview, 'const 中文变量 = "target";');
    assert.equal(res.matches[0]?.column, 'const 中文变量 = "'.length + 1);
    assert.equal(res.scannedFiles, 42);

    // Exit code 2 (e.g. invalid regex / IO error) returns null cleanly.
    const mockErrPath = join(root, 'mock-rg-err.mjs');
    await writeFile(mockErrPath, `#!${process.execPath}\nprocess.exit(2);\n`, 'utf8');
    await chmod(mockErrPath, 0o755);
    const errRes = await runRipgrepSearch({
      projectRoot: root,
      query: '[unclosed',
      regex: true,
      rgCommand: mockErrPath,
    });
    assert.equal(errRes, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
