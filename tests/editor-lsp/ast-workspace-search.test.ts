/**
 * @file 验证代码工作台 AST 结构化搜索与安全替换服务及 HTTP 路由。
 * @implementation 使用隔离临时工作区与内置 ast-grep 二进制覆盖组合语言扫描（ts-tsx/js-jsx）、真实元变量重写预览、单条乐观锁替换、脏文件跳过保护、宽泛模式拦截与 REST 路由校验。
 * @updated 2026-12-28T03:12:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { astReplaceResponseSchema, astSearchResponseSchema } from '../../shared/ast-rules/index.js';
import {
  expandAstSearchLanguages,
  isOverlyBroadAstPattern,
  replaceAstWorkspace,
  searchAstWorkspace,
} from '../../server/modules/ast-rules/index.js';
import { createAstRulesRoutes } from '../../server/http/ast-rules/routes.js';
import { AppError } from '../../shared/errors.js';
import { sendRequestError } from '../../server/http/response.js';

async function withTempWorkspace(work: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ast-search-test-'));
  try {
    await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('isOverlyBroadAstPattern blocks bare metavariables and empty input', () => {
  assert.equal(isOverlyBroadAstPattern(''), true);
  assert.equal(isOverlyBroadAstPattern('   '), true);
  assert.equal(isOverlyBroadAstPattern('$A'), true);
  assert.equal(isOverlyBroadAstPattern('$$$'), true);
  assert.equal(isOverlyBroadAstPattern('$$$ARGS'), true);
  assert.equal(isOverlyBroadAstPattern('$_'), true);
  assert.equal(isOverlyBroadAstPattern('($A)'), true);
  assert.equal(isOverlyBroadAstPattern('$A;'), true);
  assert.equal(isOverlyBroadAstPattern('($$$ARGS);'), true);
  assert.equal(isOverlyBroadAstPattern('console.debug($$$ARGS)'), false);
  assert.equal(isOverlyBroadAstPattern('JSON.parse($A)'), false);
  assert.equal(isOverlyBroadAstPattern('return $X'), false);
});

test('expandAstSearchLanguages expands composite language families', () => {
  assert.deepEqual(expandAstSearchLanguages('ts-tsx'), ['typescript', 'tsx']);
  assert.deepEqual(expandAstSearchLanguages('js-jsx'), ['javascript', 'jsx']);
  assert.deepEqual(expandAstSearchLanguages('typescript'), ['typescript']);
  assert.deepEqual(expandAstSearchLanguages('python'), ['python']);
});

test('searchAstWorkspace scans ts and tsx together with real metavariable rewrite previews', async () => {
  await withTempWorkspace(async (dir) => {
    await mkdir(join(dir, 'src'), { recursive: true });
    await writeFile(
      join(dir, 'src/a.ts'),
      [
        'export function run(id: string) {',
        '  console.debug("start", id);',
        '  console.debug("done", id);',
        '}',
      ].join('\n'),
      'utf8',
    );
    await writeFile(
      join(dir, 'src/b.tsx'),
      ['export function View() {', '  console.debug("render");', '  return <div />;', '}'].join(
        '\n',
      ),
      'utf8',
    );

    const res = await searchAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($$$ARGS)',
        rewrite: 'logger.debug($$$ARGS)',
        language: 'ts-tsx',
      },
    });

    const parsed = astSearchResponseSchema.parse(res);
    assert.equal(parsed.binaryUnavailable, false);
    assert.equal(parsed.truncated, false);
    assert.equal(parsed.matches.length, 3);
    assert.deepEqual(
      parsed.matches.map((m) => `${m.path}:${m.line}`),
      ['src/a.ts:2', 'src/a.ts:3', 'src/b.tsx:2'],
    );
    assert.equal(parsed.matches[0]?.matchText, 'console.debug("start", id)');
    assert.equal(parsed.matches[0]?.replacement, 'logger.debug("start", id)');
    assert.equal(parsed.matches[2]?.replacement, 'logger.debug("render")');
  });
});

test('searchAstWorkspace applies include/exclude globs and maxMatches truncation', async () => {
  await withTempWorkspace(async (dir) => {
    await mkdir(join(dir, 'src'), { recursive: true });
    await mkdir(join(dir, 'tests'), { recursive: true });
    await writeFile(
      join(dir, 'src/app.ts'),
      'console.debug(1);\nconsole.debug(2);\nconsole.debug(3);\n',
      'utf8',
    );
    await writeFile(join(dir, 'tests/app.test.ts'), 'console.debug(99);\n', 'utf8');

    const filtered = await searchAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($A)',
        language: 'typescript',
        include: 'src/**/*.ts',
        exclude: '**/*.test.ts',
        maxMatches: 2,
      },
    });

    assert.equal(filtered.matches.length, 2);
    assert.equal(filtered.truncated, true);
    assert.equal(filtered.truncatedReason, 'maxMatches');
    assert.ok(filtered.matches.every((m) => m.path === 'src/app.ts'));
  });
});

test('searchAstWorkspace returns binaryUnavailable gracefully when binary is absent', async () => {
  await withTempWorkspace(async (dir) => {
    const res = await searchAstWorkspace({
      projectRoot: dir,
      binaryPath: null,
      request: {
        pattern: 'console.debug($$$)',
        language: 'typescript',
      },
    });

    assert.equal(res.binaryUnavailable, true);
    assert.deepEqual(res.matches, []);
  });
});

test('replaceAstWorkspace supports singleMatch with optimistic concurrency check', async () => {
  await withTempWorkspace(async (dir) => {
    await mkdir(join(dir, 'src'), { recursive: true });
    const filePath = join(dir, 'src/a.ts');
    await writeFile(filePath, 'console.debug("first");\nconsole.debug("second");\n', 'utf8');

    const searchRes = await searchAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($$$ARGS)',
        rewrite: 'logger.debug($$$ARGS)',
        language: 'typescript',
      },
    });
    const first = searchRes.matches[0];
    assert.ok(first);

    // Replace only the first match.
    const replaced = await replaceAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($$$ARGS)',
        rewrite: 'logger.debug($$$ARGS)',
        language: 'typescript',
        singleMatch: {
          path: first.path,
          line: first.line,
          column: first.column,
          endLine: first.endLine,
          endColumn: first.endColumn,
          expectedText: first.matchText,
        },
      },
    });

    assert.equal(replaced.filesChanged, 1);
    assert.equal(replaced.replacements, 1);
    assert.equal(replaced.conflict, false);
    const afterFirst = await readFile(filePath, 'utf8');
    assert.equal(afterFirst, 'logger.debug("first");\nconsole.debug("second");\n');

    // Re-running with stale expectedText must report conflict without mutating disk.
    const stale = await replaceAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($$$ARGS)',
        rewrite: 'logger.debug($$$ARGS)',
        language: 'typescript',
        singleMatch: {
          path: first.path,
          line: first.line,
          column: first.column,
          endLine: first.endLine,
          endColumn: first.endColumn,
          expectedText: first.matchText,
        },
      },
    });
    assert.equal(stale.conflict, true);
    assert.equal(stale.filesChanged, 0);
    assert.equal(stale.replacements, 0);
  });
});

test('replaceAstWorkspace skips dirty skipPaths during batch replace and supports deletion', async () => {
  await withTempWorkspace(async (dir) => {
    await mkdir(join(dir, 'src'), { recursive: true });
    await writeFile(join(dir, 'src/clean.ts'), 'console.debug("a");\nconst x = 1;\n', 'utf8');
    await writeFile(join(dir, 'src/dirty.ts'), 'console.debug("b");\nconst y = 2;\n', 'utf8');

    const res = await replaceAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($$$ARGS);',
        rewrite: '',
        language: 'typescript',
        skipPaths: ['src/dirty.ts'],
      },
    });

    const parsed = astReplaceResponseSchema.parse(res);
    assert.equal(parsed.filesChanged, 1);
    assert.equal(parsed.replacements, 1);
    assert.deepEqual(parsed.changedPaths, ['src/clean.ts']);
    assert.deepEqual(parsed.skippedPaths, ['src/dirty.ts']);

    const cleanAfter = await readFile(join(dir, 'src/clean.ts'), 'utf8');
    const dirtyAfter = await readFile(join(dir, 'src/dirty.ts'), 'utf8');
    assert.ok(!cleanAfter.includes('console.debug'));
    assert.ok(dirtyAfter.includes('console.debug("b")'));
  });
});

test('HTTP routes POST /api/projects/:id/ast-rules/search and /replace validate and execute', async () => {
  await withTempWorkspace(async (dir) => {
    await writeFile(join(dir, 'demo.ts'), 'const v = JSON.parse(raw);\n', 'utf8');
    let shuttingDown = false;
    const handler = createAstRulesRoutes({
      resolveProjectRoot: (id) => (id === 'proj-1' ? dir : null),
      isShuttingDown: () => shuttingDown,
    });

    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/').filter(Boolean);
        const handled = await handler({
          req,
          res,
          url,
          parts,
          method: req.method || 'GET',
        });
        if (!handled) {
          res.statusCode = 404;
          res.end();
        }
      } catch (err) {
        sendRequestError(res, err);
      }
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Search succeeds
      const searchRes = await fetch(`${base}/api/projects/proj-1/ast-rules/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pattern: 'JSON.parse($A)',
          rewrite: 'safeParse($A)',
          language: 'typescript',
        }),
      });
      assert.equal(searchRes.status, 200);
      const searchBody = astSearchResponseSchema.parse(await searchRes.json());
      assert.equal(searchBody.matches.length, 1);
      assert.equal(searchBody.matches[0]?.replacement, 'safeParse(raw)');

      // 2. Overly broad pattern rejected with 400
      const broadRes = await fetch(`${base}/api/projects/proj-1/ast-rules/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pattern: '$A', language: 'typescript' }),
      });
      assert.equal(broadRes.status, 400);

      // 3. Replace executes
      const repRes = await fetch(`${base}/api/projects/proj-1/ast-rules/replace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pattern: 'JSON.parse($A)',
          rewrite: 'safeParse($A)',
          language: 'typescript',
        }),
      });
      assert.equal(repRes.status, 200);
      const repBody = astReplaceResponseSchema.parse(await repRes.json());
      assert.equal(repBody.replacements, 1);
      assert.equal(await readFile(join(dir, 'demo.ts'), 'utf8'), 'const v = safeParse(raw);\n');

      // 4. Shutting down returns 503
      shuttingDown = true;
      const shutRes = await fetch(`${base}/api/projects/proj-1/ast-rules/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pattern: 'JSON.parse($A)', language: 'typescript' }),
      });
      assert.equal(shutRes.status, 503);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

test('searchAstWorkspace catches missing bundled runtime gracefully and supports leading-dash patterns', async () => {
  await withTempWorkspace(async (dir) => {
    await writeFile(join(dir, 'math.ts'), 'const x = -value;\n', 'utf8');

    // Leading-dash pattern must not be parsed as a CLI flag
    const dashRes = await searchAstWorkspace({
      projectRoot: dir,
      request: { pattern: '-$A', rewrite: 'negate($A)', language: 'typescript' },
    });
    assert.equal(dashRes.matches.length, 1);
    assert.equal(dashRes.matches[0]?.replacement, 'negate(value)');

    // Resolver throwing AST_RULES_BINARY_UNAVAILABLE must return binaryUnavailable: true cleanly
    const missingRes = await searchAstWorkspace({
      projectRoot: dir,
      resolveBinary: () => {
        throw new AppError('AST_RULES_BINARY_UNAVAILABLE', 'missing binary', 503);
      },
      request: { pattern: '-$A', language: 'typescript' },
    });
    assert.equal(missingRes.binaryUnavailable, true);
    assert.deepEqual(missingRes.matches, []);
  });
});

test('replaceAstWorkspace singleMatch handles filenames containing commas', async () => {
  await withTempWorkspace(async (dir) => {
    await mkdir(join(dir, 'src'), { recursive: true });
    const commaPath = join(dir, 'src/a,b.ts');
    await writeFile(commaPath, 'console.debug("comma");\n', 'utf8');

    const searchRes = await searchAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($A)',
        rewrite: 'logger.debug($A)',
        language: 'typescript',
      },
    });
    assert.equal(searchRes.matches.length, 1);
    const hit = searchRes.matches[0];
    assert.ok(hit);

    const rep = await replaceAstWorkspace({
      projectRoot: dir,
      request: {
        pattern: 'console.debug($A)',
        rewrite: 'logger.debug($A)',
        language: 'typescript',
        singleMatch: {
          path: hit.path,
          line: hit.line,
          column: hit.column,
          endLine: hit.endLine,
          endColumn: hit.endColumn,
          expectedText: hit.matchText,
        },
      },
    });
    assert.equal(rep.conflict, false);
    assert.equal(rep.replacements, 1);
    assert.equal(await readFile(commaPath, 'utf8'), 'logger.debug("comma");\n');
  });
});

test('searchAstWorkspace preserves slashless case-insensitive glob matching and rejects disallowed targetPaths', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'atelier-ast-search-outside-'));
  try {
    await withTempWorkspace(async (dir) => {
      await mkdir(join(dir, 'src/nested'), { recursive: true });
      await writeFile(
        join(dir, 'src/nested/Widget.tsx'),
        'export const W = () => { console.debug(1); return <div />; };\n',
        'utf8',
      );
      await writeFile(join(dir, 'src/nested/helper.ts'), 'console.debug(2);\n', 'utf8');
      await writeFile(join(dir, 'src/.__atelier_ast_dryrun_tmp.ts'), 'console.debug(3);\n', 'utf8');
      await writeFile(join(dir, '.env'), 'console.debug(4);\n', 'utf8');
      const outsideFile = join(outside, 'leak.ts');
      await writeFile(outsideFile, 'console.debug(5);\n', 'utf8');
      await symlink(outsideFile, join(dir, 'src/leak-link.ts'));

      // Slashless *.TSX must still match nested src/nested/Widget.tsx case-insensitively
      const globRes = await searchAstWorkspace({
        projectRoot: dir,
        request: {
          pattern: 'console.debug($A)',
          language: 'ts-tsx',
          include: '*.TSX',
        },
      });
      assert.equal(globRes.matches.length, 1);
      assert.equal(globRes.matches[0]?.path, 'src/nested/Widget.tsx');

      // Disallowed targetPaths (absolute, traversal, symlink, sensitive, reserved dryrun, missing) must reject
      for (const badTarget of [
        resolve(dir, 'src/nested/helper.ts'),
        '../outside.ts',
        'src/leak-link.ts',
        '.env',
        'src/.__atelier_ast_dryrun_tmp.ts',
        'src/missing.ts',
      ]) {
        await assert.rejects(
          () =>
            searchAstWorkspace({
              projectRoot: dir,
              targetPaths: [badTarget],
              request: {
                pattern: 'console.debug($A)',
                language: 'typescript',
              },
            }),
          (error: unknown) =>
            error instanceof AppError && error.code === 'INVALID_INPUT' && error.status === 400,
          `expected INVALID_INPUT for targetPath ${badTarget}`,
        );
      }
    });
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
