/**
 * @file 验证 Code Explorer IDE Batch P0-2 的全局搜索增强（wholeWord/glob 过滤）与安全替换（单条/单文件/多文件、CRLF 保留、二进制/脏标签跳过与静态护栏）。
 * @implementation 覆盖 search-utils.mjs 纯函数单测、真实 worker IPC search.grep/search.replace 集成单测，以及 WorkspaceSearchSurface CSS/RPC/零原生弹窗静态契约。
 * @updated 2026-12-26T03:42:00-06:00
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  buildSearchRegex,
  compileGlobPattern,
  createPathFilter,
  findAllLineMatches,
  findFirstLineMatch,
  parseGlobPatterns,
  replaceInContent,
} from '../../examples/plugins/code-explorer-ide/src/worker/search-utils.js';

const PLUGIN_ROOT = resolve(process.cwd(), 'examples/plugins/code-explorer-ide');

test('search-utils glob parser and path filter support braces, wildcards, directories, and include/exclude precedence', () => {
  assert.deepEqual(parseGlobPatterns('*.{ts,tsx}, src/components/**,  docs/ '), [
    '*.{ts,tsx}',
    'src/components/**',
    'docs/',
  ]);

  const tsMatcher = compileGlobPattern('*.{ts,tsx}');
  assert.equal(tsMatcher('src/app.ts'), true);
  assert.equal(tsMatcher('src/View.tsx'), true);
  assert.equal(tsMatcher('src/app.js'), false);

  const nestedBrace = compileGlobPattern('*.{ts,{js,mjs}}');
  assert.equal(nestedBrace('a.ts'), true);
  assert.equal(nestedBrace('a.mjs'), true);
  assert.equal(nestedBrace('a.css'), false);

  const dirMatcher = compileGlobPattern('src/utils/');
  assert.equal(dirMatcher('src/utils/math.ts'), true);
  assert.equal(dirMatcher('src/utils/deep/a.ts'), true);
  assert.equal(dirMatcher('src/other/math.ts'), false);

  const filter = createPathFilter('src/**/*.{ts,tsx}', '**/*.test.ts, src/generated/**');
  assert.equal(filter.matchesPath('src/index.ts'), true);
  assert.equal(filter.matchesPath('src/ui/Button.tsx'), true);
  assert.equal(filter.matchesPath('src/index.test.ts'), false);
  assert.equal(filter.matchesPath('src/generated/schema.ts'), false);
  assert.equal(filter.matchesPath('README.md'), false);
});

test('search-utils wholeWord matching and CRLF/LF-preserving replacement handle literal, regex, and singleMatch modes safely', () => {
  const wholeRe = buildSearchRegex({ query: 'foo', wholeWord: true, caseSensitive: true });
  assert.equal(findFirstLineMatch('const foobar = 1;', wholeRe), null);
  assert.equal(findFirstLineMatch('const my_foo = 1;', wholeRe), null);
  const hit = findFirstLineMatch('const x = foo + Foo;', wholeRe);
  assert.deepEqual(hit, { column: 11, matchText: 'foo', matchLength: 3 });

  assert.throws(
    () => buildSearchRegex({ query: '[unclosed', regex: true }),
    /Invalid regex pattern/i,
  );

  // Preserve CRLF (\r\n) line endings and avoid $& expansion in literal mode
  const crlfSource = 'const foo = 1;\r\nconst foobar = foo;\r\nconst end = 2;\r\n';
  const crlfRes = replaceInContent(crlfSource, {
    query: 'foo',
    replacement: '$&bar',
    wholeWord: true,
    caseSensitive: true,
    regex: false,
  });
  assert.equal(crlfRes.changed, true);
  assert.equal(crlfRes.replacements, 2);
  assert.equal(crlfRes.content, 'const $&bar = 1;\r\nconst foobar = $&bar;\r\nconst end = 2;\r\n');

  // Regex capture group replacement
  const regexRes = replaceInContent('fn(a, b)\nfn(c, d)\n', {
    query: 'fn\\((\\w+), (\\w+)\\)',
    replacement: 'call($2, $1)',
    regex: true,
  });
  assert.equal(regexRes.replacements, 2);
  assert.equal(regexRes.content, 'call(b, a)\ncall(d, c)\n');

  // findAllLineMatches returns every occurrence on the same line
  const multiHits = findAllLineMatches('foo and foo + foo', wholeRe);
  assert.deepEqual(
    multiHits.map((h) => h.column),
    [1, 9, 15],
  );

  // Single-match replacement targets only the requested line & column
  const singleRes = replaceInContent('foo and foo\nfoo again\n', {
    query: 'foo',
    replacement: 'baz',
    singleMatch: { line: 1, column: 9, expectedText: 'foo' },
  });
  assert.equal(singleRes.replacements, 1);
  assert.equal(singleRes.content, 'foo and baz\nfoo again\n');

  // Mismatched expectedText prevents stale replacement
  const staleRes = replaceInContent('bar and bar\n', {
    query: 'bar',
    replacement: 'baz',
    singleMatch: { line: 1, column: 1, expectedText: 'foo' },
  });
  assert.equal(staleRes.changed, false);
  assert.equal(staleRes.replacements, 0);
});

test('code-explorer-ide worker handles search.grep (wholeWord/glob/truncation) and search.replace (single/file/multi, CRLF, binary & dirty skip)', async () => {
  const workerPath = join(PLUGIN_ROOT, 'worker/index.mjs');
  const child = fork(workerPath, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });

  type FsNode = { kind: 'file'; content: string; mtimeMs: number } | { kind: 'dir' };
  let clock = 1_700_000_000_000;
  const mockFs = new Map<string, FsNode>([
    ['src', { kind: 'dir' }],
    [
      'src/app.ts',
      { kind: 'file', content: 'const foo = 1;\r\nconst foobar = foo;\r\n', mtimeMs: ++clock },
    ],
    ['src/dirty.ts', { kind: 'file', content: 'export const foo = "dirty";\n', mtimeMs: ++clock }],
    ['src/app.test.ts', { kind: 'file', content: 'expect(foo).toBe(1);\n', mtimeMs: ++clock }],
    ['src/bin.dat', { kind: 'file', content: 'foo\u0000binary', mtimeMs: ++clock }],
    ['assets', { kind: 'dir' }],
    ['assets/logo.png', { kind: 'file', content: 'foo png bytes', mtimeMs: ++clock }],
  ]);

  const pendingCalls = new Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();

  child.on('message', (raw: unknown) => {
    const msg = raw as Record<string, unknown>;
    if (msg.kind === 'host-call') {
      const id = String(msg.id);
      const method = String(msg.method);
      const params = (msg.params || {}) as Record<string, unknown>;
      const replyOk = (result: unknown) =>
        child.send({ kind: 'host-result', id, ok: true, result });
      const replyErr = (code: string, message: string) =>
        child.send({ kind: 'host-result', id, ok: false, error: { code, message } });

      if (method === 'readdir') {
        const dir = String(params.path || '').replace(/^\/+|\/+$/gu, '');
        const prefix = dir ? `${dir}/` : '';
        const entries: { name: string; isDirectory: boolean }[] = [];
        for (const [k, node] of mockFs.entries()) {
          if (!k.startsWith(prefix)) continue;
          const rest = k.slice(prefix.length);
          if (!rest || rest.includes('/')) continue;
          entries.push({ name: rest, isDirectory: node.kind === 'dir' });
        }
        return replyOk(entries);
      }
      if (method === 'stat') {
        const p = String(params.path || '');
        const entry = mockFs.get(p);
        if (!entry) return replyErr('FILE_UNAVAILABLE', 'Not found');
        return replyOk({
          path: p,
          isFile: entry.kind === 'file',
          isDirectory: entry.kind === 'dir',
          size: entry.kind === 'file' ? Buffer.byteLength(entry.content, 'utf8') : 0,
          mtimeMs: entry.kind === 'file' ? entry.mtimeMs : 0,
        });
      }
      if (method === 'readFile') {
        const p = String(params.path || '');
        const entry = mockFs.get(p);
        if (!entry || entry.kind !== 'file') return replyErr('FILE_UNAVAILABLE', 'Not found');
        return replyOk(entry.content);
      }
      if (method === 'writeFile') {
        const p = String(params.path || '');
        const content = String(params.content ?? '');
        mockFs.set(p, { kind: 'file', content, mtimeMs: ++clock });
        return replyOk({ bytesWritten: Buffer.byteLength(content, 'utf8') });
      }
      return replyErr('UNSUPPORTED', `Unexpected mock method ${method}`);
    }

    if (typeof msg.id === 'string' && typeof msg.ok === 'boolean') {
      const entry = pendingCalls.get(msg.id);
      if (!entry) return;
      pendingCalls.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(String((msg.error as { message?: string })?.message || 'error')));
    }
  });

  let seq = 0;
  const callWorker = (method: string, params: Record<string, unknown>) =>
    new Promise<unknown>((resolvePromise, rejectPromise) => {
      const id = `req-${++seq}`;
      pendingCalls.set(id, { resolve: resolvePromise, reject: rejectPromise });
      child.send({ id, method, params });
    });

  try {
    // 1. search.grep respects wholeWord, include, exclude, and skips binary files
    const grepRes = (await callWorker('search.grep', {
      query: 'foo',
      wholeWord: true,
      include: 'src/**/*.ts',
      exclude: '**/*.test.ts',
    })) as {
      matches: { path: string; line: number; column: number; matchText?: string }[];
      truncated: boolean;
      truncatedReason: string | null;
    };
    assert.equal(grepRes.truncated, false);
    assert.deepEqual(
      grepRes.matches.map((m) => `${m.path}:${m.line}:${m.column}:${m.matchText}`),
      ['src/app.ts:1:7:foo', 'src/app.ts:2:16:foo', 'src/dirty.ts:1:14:foo'],
    );

    // 2. search.grep reports truncation reason when maxMatches cap is hit
    const capped = (await callWorker('search.grep', {
      query: 'foo',
      wholeWord: true,
      maxMatches: 1,
    })) as { matches: unknown[]; truncated: boolean; truncatedReason: string | null };
    assert.equal(capped.matches.length, 1);
    assert.equal(capped.truncated, true);
    assert.equal(capped.truncatedReason, 'maxMatches');

    // 3. search.replace skips dirty-tab and binary files, preserves CRLF in replaced file
    const replaceRes = (await callWorker('search.replace', {
      query: 'foo',
      replacement: 'bar',
      wholeWord: true,
      paths: ['src/app.ts', 'src/dirty.ts', 'src/bin.dat', 'assets/logo.png'],
      skipPaths: ['src/dirty.ts'],
    })) as {
      replacedFiles: { path: string; replacements: number; content: string; mtimeMs?: number }[];
      totalReplacements: number;
      skippedFiles: { path: string; reason: string }[];
    };
    assert.equal(replaceRes.totalReplacements, 2);
    assert.equal(replaceRes.replacedFiles.length, 1);
    assert.equal(replaceRes.replacedFiles[0]?.path, 'src/app.ts');
    assert.equal(replaceRes.replacedFiles[0]?.content, 'const bar = 1;\r\nconst foobar = bar;\r\n');
    assert.ok((replaceRes.replacedFiles[0]?.mtimeMs ?? 0) > 0);
    assert.deepEqual(replaceRes.skippedFiles, [
      { path: 'src/dirty.ts', reason: 'dirty-tab' },
      { path: 'src/bin.dat', reason: 'binary' },
      { path: 'assets/logo.png', reason: 'binary' },
    ]);
    assert.equal(
      (mockFs.get('src/dirty.ts') as { content: string }).content,
      'export const foo = "dirty";\n',
    );

    // 4. Single-match replace updates only the targeted match
    const singleRes = (await callWorker('search.replace', {
      query: 'bar',
      replacement: 'qux',
      wholeWord: true,
      paths: ['src/app.ts'],
      singleMatch: { line: 1, column: 7, expectedText: 'bar' },
    })) as { replacedFiles: { content: string }[]; totalReplacements: number };
    assert.equal(singleRes.totalReplacements, 1);
    assert.equal(singleRes.replacedFiles[0]?.content, 'const qux = 1;\r\nconst foobar = bar;\r\n');

    // 5. Failure paths: path traversal, invalid regex, and singleMatch without single path
    await assert.rejects(
      () =>
        callWorker('search.replace', { query: 'bar', replacement: 'x', paths: ['../escape.ts'] }),
      /Invalid relative path/i,
    );
    await assert.rejects(
      () =>
        callWorker('search.replace', {
          query: '[bad',
          replacement: 'x',
          regex: true,
          paths: ['src/app.ts'],
        }),
      /Invalid regex pattern/i,
    );
    await assert.rejects(
      () =>
        callWorker('search.replace', {
          query: 'bar',
          replacement: 'x',
          singleMatch: { line: 1, column: 1 },
        }),
      /singleMatch replacement requires exactly one target path/i,
    );
  } finally {
    child.kill('SIGTERM');
  }
});

test('Batch P0-2 static contracts: WorkspaceSearchSurface RPC, CSS classes, and zero native dialogs', () => {
  const clientDir = join(PLUGIN_ROOT, 'src/client');
  const workerSrc = readFileSync(join(PLUGIN_ROOT, 'worker/index.mjs'), 'utf8');
  const cssSrc = readdirSync(join(clientDir, 'styles'))
    .filter((f) => f.endsWith('.css'))
    .sort()
    .map((f) => readFileSync(join(clientDir, 'styles', f), 'utf8'))
    .join('\n');
  const searchSrc = readFileSync(join(clientDir, 'WorkspaceSearchSurface.tsx'), 'utf8');

  // 1. Zero native dialogs
  assert.equal(
    /\b(?:window\.)?(?:prompt|confirm|alert)\s*\(/u.test(searchSrc),
    false,
    'WorkspaceSearchSurface.tsx must not use native prompt/confirm/alert',
  );

  // 2. Every sdk.worker.call in WorkspaceSearchSurface exists in worker/index.mjs
  for (const match of searchSrc.matchAll(/sdk\.worker\.call(?:<[^>]+>)?\(\s*['"]([^'"]+)['"]/gu)) {
    const method = match[1];
    assert.ok(method);
    assert.ok(
      workerSrc.includes(`'${method}'`) || workerSrc.includes(`"${method}"`),
      `Worker method "${method}" called by WorkspaceSearchSurface is missing in worker/index.mjs`,
    );
  }

  // 3. Every static ce-* class referenced in WorkspaceSearchSurface.tsx exists in styles.css
  const classes = new Set<string>();
  for (const match of searchSrc.matchAll(/\bce-[a-z0-9-]+/gu)) {
    const cls = match[0];
    if (!cls.endsWith('-')) classes.add(cls);
  }
  for (const cls of classes) {
    assert.ok(
      new RegExp(`\\.${cls}(?![a-z0-9-])`).test(cssSrc),
      `CSS class .${cls} used in WorkspaceSearchSurface.tsx is missing in styles.css`,
    );
  }

  // 4. Regression guard: .ce-search-group inside flex-column .ce-search-results must never shrink/squash
  assert.match(
    cssSrc,
    /\.ce-search-group\s*\{[^}]*flex-shrink:\s*0;/u,
    '.ce-search-group must declare flex-shrink: 0 to prevent vertical squashing in .ce-search-results',
  );

  // 5. Every var(--ce-*) referenced in styles.css must be defined in styles.css
  const definedTokens = new Set<string>();
  for (const m of cssSrc.matchAll(/(--ce-[a-z0-9-]+)\s*:/gu)) {
    if (m[1]) definedTokens.add(m[1]);
  }
  for (const m of cssSrc.matchAll(/var\((--ce-[a-z0-9-]+)/gu)) {
    const token = m[1];
    assert.ok(
      token && definedTokens.has(token),
      `Undefined CSS custom property ${token} in styles.css`,
    );
  }
});
