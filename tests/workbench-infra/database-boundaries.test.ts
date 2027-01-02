/**
 * @file 验证数据库规则的静态检查。
 * @implementation 用小型源码片段验证仓储导入、原生查询、SQL 模板与遗留调用次数，并对词法快筛与全仓 AST 解析执行零漏报等价校验。
 * @updated 2026-12-28T03:20:00+08:00
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import {
  databaseSites,
  databaseSitesFromTree,
  mightContainDatabaseSite,
  unexpectedSites,
} from '../../scripts/checks/database-boundaries.mjs';

const service = 'server/modules/sessions/get-session.ts';
const repo = 'server/db/repositories/sessions.ts';

test('ORM queries are accepted in repositories and rejected in use cases', () => {
  const query =
    "import {eq} from 'drizzle-orm'; const rows = db.select().from(t).where(eq(t.id,id)).all();";
  assert.equal(databaseSites(repo, query).length, 0);
  assert.equal(databaseSites(service, query).length, 1);
  assert.equal(
    databaseSites(service, "import { sessions } from '../../db/schema/sessions.js';").length,
    1,
  );
  assert.equal(databaseSites(repo, "import Database from 'better-sqlite3';").length, 1);
  assert.equal(databaseSites('server/store.ts', "import './db/connection.js';").length, 0);
  assert.equal(
    databaseSites('server/store.ts', "import './db/repositories/session-snapshot.js';").length,
    1,
  );
});

test('raw expressions and dynamic driver access need individual review', () => {
  for (const query of [
    "store.db.prepare('SELECT 1')",
    'db.exec(statement)',
    'db.$client',
    "import { sql as fragment } from 'drizzle-orm'; fragment`count(*)`",
    'sql.raw(value)',
  ])
    assert.ok(databaseSites(repo, query).length, query);
});

test('an existing SQL statement cannot be duplicated, modified, or transferred between modules', () => {
  const text = "store.db.prepare('SELECT id FROM messages WHERE session_id=?');";
  const sites = databaseSites(service, text);
  assert.equal(sites.length, 1);
  const budget = sites.map((site) => site.key);
  assert.deepEqual(unexpectedSites(sites, budget), []);
  assert.equal(unexpectedSites(databaseSites(service, text + text), budget).length, 1);
  assert.equal(
    unexpectedSites(databaseSites(service, text.replace('session_id=?', 'id=?')), budget).length,
    1,
  );
  assert.equal(unexpectedSites(databaseSites(repo, text), []).length, 1);
});

test('a Git commit literal is distinct from a SQL transaction command', () => {
  assert.deepEqual(databaseSites(service, "const target = { kind: 'commit' };"), []);
  assert.equal(databaseSites(service, "db.exec('commit')").length, 1);
  assert.equal(databaseSites(service, "db.exec('COMMIT TRANSACTION')").length, 1);
});

test('mightContainDatabaseSite covers every database-site pattern without false negatives', () => {
  const positiveCases: ReadonlyArray<readonly [string, string]> = [
    [service, "import Database from 'better-sqlite3';"],
    [service, "import { DatabaseSync } from 'node:sqlite';"],
    [service, "import { eq } from 'drizzle-orm';"],
    [service, "import { x } from '../../db/schema/sessions.js';"],
    ['server/db/rogue.ts', "import { x } from './other.js';"],
    [repo, 'const q = sql`SELECT 1`;'],
    [repo, 'const q = sql.raw(expr);'],
    [repo, 'const c = db.$client;'],
    [repo, 'db.exec(stmt);'],
    [repo, 'store.db.prepare(stmt);'],
    [service, "const q = 'select id\\nfrom users';"],
    [service, "const q = 'INSERT OR REPLACE INTO items VALUES (1)';"],
    [service, 'const q = `UPDATE items SET name = ?`;'],
    [service, "const q = 'DELETE FROM sessions';"],
    [service, "const q = 'CREATE UNIQUE INDEX idx ON t(a)';"],
    [service, "const q = 'PRAGMA journal_mode = WAL';"],
    [service, "const q = 'BEGIN IMMEDIATE';"],
    [service, "const q = 'ROLLBACK WORK';"],
    // 7 adversarial edge cases verified against AST parity:
    [service, 'const q = "UPDATE users\\nSET name = ?";'],
    [service, 'const q = "UPDATE \\"users\\" SET name = ?";'],
    [repo, 'const q = sql<number>`count(*)`;'],
    [repo, 'const q = sql /* c */ .raw(expr);'],
    [repo, 'db.prepare<Row>(stmt);'],
    [repo, 'db.exec /* c */ (stmt);'],
    ['shared/foo.ts', "import { x } from '../server/db/connection.js';"],
    ['server/store.ts', "import { x } from './db\\/repositories/x.js';"],
    [service, "const q = 'DEL\\\nETE FROM sessions';"],
  ];
  for (const [file, source] of positiveCases) {
    assert.equal(
      mightContainDatabaseSite(file, source),
      true,
      `fast-path must not skip ${file}: ${source}`,
    );
    assert.ok(
      databaseSites(file, source).length > 0,
      `databaseSites must detect ${file}: ${source}`,
    );
  }

  assert.equal(
    mightContainDatabaseSite(
      'frontend/src/features/demo/view.tsx',
      'export const View = () => <button type="button">Commit changes</button>;',
    ),
    false,
  );
});

test('databaseSites lexical fast-path is 100% equivalent to full AST parsing across the entire repository', async () => {
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
  let checkedFiles = 0;
  let skippedByFastPath = 0;

  for (const directory of [
    'server',
    'shared',
    'desktop',
    'frontend/src',
    'packages/markdown/src',
  ]) {
    const entries = await readdir(join(repoRoot, directory), {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (
        !entry.isFile() ||
        !/\.[mc]?tsx?$/.test(entry.name) ||
        /\.test\.[mc]?tsx?$/.test(entry.name)
      ) {
        continue;
      }
      const absPath = join(entry.parentPath, entry.name);
      const relFile = relative(repoRoot, absPath).replaceAll('\\', '/');
      const text = await readFile(absPath, 'utf8');
      checkedFiles += 1;
      if (!mightContainDatabaseSite(relFile, text)) {
        skippedByFastPath += 1;
      }
      const tree = parse(text, {
        sourceType: 'unambiguous',
        createImportExpressions: true,
        plugins: relFile.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
      });
      const expected = databaseSitesFromTree(relFile, text, tree);
      const actual = databaseSites(relFile, text);
      assert.deepEqual(
        actual,
        expected,
        `fast-path mismatch on ${relFile}: actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`,
      );
    }
  }
  assert.ok(checkedFiles > 1000, `expected >1000 source files scanned, got ${checkedFiles}`);
  assert.ok(
    skippedByFastPath > checkedFiles * 0.7,
    `expected fast-path to skip >70% of files, skipped ${skippedByFastPath}/${checkedFiles}`,
  );
});
