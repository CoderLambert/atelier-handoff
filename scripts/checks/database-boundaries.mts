/**
 * @file 检查运行时代码中的 SQL 和 ORM 导入边界。
 * @implementation 用真超集词法快筛与共享只读 Babel AST 定位数据库访问；对 server/db/migrations/*.ts 实行目录级白名单（仍校验原生引擎绑定、Skill 账本等每个迁移文件存在对应测试），对其余非迁移例外按 database-exceptions.json 的路径、指纹和次数核对决策与测试文件，并报告失效条目与单文件语法错误。
 * @updated 2027-01-01T19:53:00-08:00
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';
import { SourceParseError, createSourceSnapshot, type SourceSnapshot } from './shared-snapshot.mjs';

const rawStatement =
  /^\s*(?:select\s+[\s\S]+?\sfrom\s|insert\s+(?:or\s+\w+\s+)?into\s|update\s+[\w$"`[.]+\s+set\s|delete\s+from\s|(?:create|alter|drop)\s+(?:unique\s+)?(?:table|index|trigger|view)\s|pragma\s|begin\s+(?:immediate|exclusive|deferred)\b|(?:rollback|commit)\s+(?:transaction|work)\b)/i;
// Strict superset lexical pre-screen covering every AST branch of databaseSitesFromTree (including TS generics, comments, escaped whitespace/quotes/slashes, line continuations, and cross-dir server/db/ imports).
const FAST_SQL_RAW_RE =
  /(?:select(?:\s|\\[nrtfv])+[\s\S]+?(?:\s|\\[nrtfv])+from(?:\s|\\[nrtfv])|insert(?:\s|\\[nrtfv])+(?:or(?:\s|\\[nrtfv])+\w+(?:\s|\\[nrtfv])+)?into(?:\s|\\[nrtfv])|update(?:\s|\\[nrtfv])+[\w$"`[.\\]+(?:\s|\\[nrtfv])+set(?:\s|\\[nrtfv])|delete(?:\s|\\[nrtfv])+from(?:\s|\\[nrtfv])|(?:create|alter|drop)(?:\s|\\[nrtfv])+(?:unique(?:\s|\\[nrtfv])+)?(?:table|index|trigger|view)(?:\s|\\[nrtfv])|pragma(?:\s|\\[nrtfv])|begin(?:\s|\\[nrtfv])+(?:immediate|exclusive|deferred)\b|(?:rollback|commit)(?:\s|\\[nrtfv])+(?:transaction|work)\b)/i;
const FAST_DB_TOKEN_RE = /(?:sqlite|drizzle-orm|\$client|\bsql\b|\b(?:exec|prepare)\b)/i;
const FAST_RELATIVE_DB_IMPORT_RE = /['"`]\.[^'"`]*\bdb(?:\/|\\\/)/;
const FAST_ESCAPED_CHAR_RE = /\\(?:x[0-9a-f]{2}|u[0-9a-f]{4}|u\{[0-9a-f]+\}|\r?\n|\/)/i;
const transactionStatement = /^\s*(?:begin|commit|rollback)\s*;?\s*$/i;
const drivers = /^(?:node:sqlite|better-sqlite3)(?:\/|$)/;
const orm = /^drizzle-orm(?:\/|$)/;
const migrationFilePattern = /^server\/db\/migrations\/[\w-]+\.ts$/;

const MIGRATION_TESTS: Readonly<Record<string, string>> = {
  'server/db/migrations/apply-ast-rule-preferences.ts':
    'tests/editor-lsp/ast-rule-preferences.test.ts',
  'server/db/migrations/apply-bootstrap-v1-v5.ts':
    'tests/workbench-infra/server-layer-and-migrations.test.ts',
  'server/db/migrations/apply-branch-orchestration-v22.ts':
    'tests/git-branch/branch-orchestration-v22-coordination.test.ts',
  'server/db/migrations/apply-branch-orchestration.ts':
    'tests/git-branch/branch-orchestration-core.test.ts',
  'server/db/migrations/apply-channels.ts': 'tests/desktop-channels/channels-batch1.test.ts',
  'server/db/migrations/apply-git-commit-operation-lifecycle.ts':
    'tests/git-branch/git-commit-operations.test.ts',
  'server/db/migrations/apply-git-commit-operations.ts':
    'tests/git-branch/git-commit-operations.test.ts',
  'server/db/migrations/apply-git-worktree-directory-name.ts':
    'tests/git-branch/git-worktree-remove.test.ts',
  'server/db/migrations/apply-git-worktrees.ts': 'tests/git-branch/git-worktree-remove.test.ts',
  'server/db/migrations/apply-personal-memory.ts': 'tests/agent/personal-memory-store.test.ts',
  'server/db/migrations/apply-memory-learning.ts': 'tests/agent/memory-learning-storage.test.ts',
  'server/db/migrations/apply-memory-experience.ts':
    'tests/agent/memory-experience-storage.test.ts',
  'server/db/migrations/apply-memory-skills.ts': 'tests/agent/memory-skills-storage.test.ts',
  'server/db/migrations/apply-interop.ts': 'tests/interop/binding.test.ts',
  'server/db/migrations/apply-live-plan-reviews.ts':
    'tests/workbench-infra/server-layer-and-migrations.test.ts',
  'server/db/migrations/apply-project-session-refs.ts':
    'tests/sessions/project-session-refs.test.ts',
  'server/db/migrations/apply-project-tickets.ts':
    'tests/workbench-infra/tickets-repository.test.ts',
  'server/db/migrations/apply-runtime-hotpath-indexes.ts':
    'tests/workbench-infra/runtime-orm-queries.test.ts',
  'server/db/migrations/apply-schedule-execution-preference.ts':
    'tests/workbench-infra/schedules.test.ts',
  'server/db/migrations/apply-schedule-model-effort.ts': 'tests/workbench-infra/schedules.test.ts',
  'server/db/migrations/apply-schedule-script-executor.ts':
    'tests/workbench-infra/schedule-script-executor.test.ts',
  'server/db/migrations/apply-schedule-telegram-chat.ts': 'tests/workbench-infra/schedules.test.ts',
  'server/db/migrations/apply-schedule-triggers.ts': 'tests/workbench-infra/schedules.test.ts',
  'server/db/migrations/apply-scheduled-tasks.ts': 'tests/workbench-infra/schedules.test.ts',
  'server/db/migrations/apply-session-consumer-cutover.ts':
    'tests/sessions/session-consumer-cutover-migration.test.ts',
  'server/db/migrations/apply-session-deletion.ts': 'tests/sessions/session-deletion.test.ts',
  'server/db/migrations/apply-side-chats.ts': 'tests/sessions/side-chat-lifecycle.test.ts',
  'server/db/migrations/apply-snapshot-indexes.ts': 'tests/sessions/session-snapshot-orm.test.ts',
  'server/db/migrations/apply-git-commit-reviews.ts': 'tests/git-branch/git-commit-reviews.test.ts',
  'server/db/migrations/apply-subagent-identity.ts': 'tests/agent/subagent-identity.test.ts',
  'server/db/migrations/apply-subagents.ts': 'tests/sessions/session-snapshot-orm.test.ts',
  'server/db/migrations/apply-telegram-lifecycle.ts':
    'tests/desktop-channels/telegram-lifecycle-db.test.ts',
  'server/db/migrations/apply-telegram-text-batches.ts':
    'tests/desktop-channels/telegram-text-batch.test.ts',
  'server/db/migrations/apply-transcript-authorization.ts':
    'tests/sessions/transcript-authorization.test.ts',
  'server/db/migrations/apply-transcript-journal.ts': 'tests/sessions/transcript-changes.test.ts',
  'server/db/migrations/apply-trusted-host-plugins.ts':
    'tests/plugins/workbench-plugins-m4.test.ts',
  'server/db/migrations/apply-workbench-plugins.ts': 'tests/plugins/workbench-plugins-m1.test.ts',
};

const ALLOWED_MAINTENANCE_IMPORTS: Readonly<Record<string, string>> = {
  'server/store.ts': 'server/db/connection.js',
  'server/data-owner.ts': 'server/db/maintenance/data-owner-lease.js',
  'server/data-migration.ts': 'server/db/maintenance/workspace-backup.js',
};

export type DatabaseSite = { key: string; line: number };

export function mightContainDatabaseSite(file: string, text: string): boolean {
  if (file.startsWith('server/db/')) return true;
  if (FAST_DB_TOKEN_RE.test(text)) return true;
  if (FAST_RELATIVE_DB_IMPORT_RE.test(text)) return true;
  if (FAST_SQL_RAW_RE.test(text)) return true;
  // Conservative fallback if hex/unicode escapes, escaped slashes, or JS line continuations could obscure a string literal.
  if (FAST_ESCAPED_CHAR_RE.test(text)) return true;
  return false;
}

export function databaseSitesFromTree(file: string, text: string, tree: t.File): DatabaseSite[] {
  const sites: DatabaseSite[] = [];
  const sqlNames = new Set(['sql']);
  const allowedOrm =
    /^server\/db\/(?:connection\.ts$|unit-of-work\.ts$|(?:schema|repositories|mappers|maintenance|migrations)\/)/.test(
      file,
    );
  const driverOwner =
    file === 'server/db/connection.ts' || file.startsWith('server/db/maintenance/');
  const add = (
    node: t.Node,
    kind: string,
    identity = text.slice(node.start ?? 0, node.end ?? 0),
  ) => {
    const hash = createHash('sha256').update(identity).digest('hex').slice(0, 16);
    sites.push({ key: `${kind}:${hash}`, line: node.loc?.start.line ?? 1 });
  };
  for (const decl of tree.program.body) {
    if (!t.isImportDeclaration(decl) || !orm.test(decl.source.value)) continue;
    for (const spec of decl.specifiers) {
      if (t.isImportSpecifier(spec) && t.isIdentifier(spec.imported, { name: 'sql' }))
        sqlNames.add(spec.local.name);
    }
  }
  t.traverseFast(tree, (node) => {
    if (t.isStringLiteral(node)) {
      if (drivers.test(node.value) && !driverOwner) add(node, 'driver', node.value);
      if (orm.test(node.value) && !allowedOrm) add(node, 'orm-import', node.value);
      if (
        node.value.startsWith('.') &&
        !allowedOrm &&
        !['server/main.ts', 'server/app.ts'].includes(file)
      ) {
        const target = posix.normalize(posix.join(posix.dirname(file), node.value));
        const allowedTarget = ALLOWED_MAINTENANCE_IMPORTS[file];
        if (target.startsWith('server/db/') && target !== allowedTarget)
          add(node, 'persistence-import', node.value);
      }
    }
    const value = t.isStringLiteral(node)
      ? node.value
      : t.isTemplateLiteral(node)
        ? node.quasis[0]?.value.raw
        : undefined;
    if (value && rawStatement.test(value)) add(node, 'sql');
    if (t.isTaggedTemplateExpression(node)) {
      const tag = node.tag;
      if (
        t.isIdentifier(tag)
          ? sqlNames.has(tag.name)
          : t.isMemberExpression(tag) && t.isIdentifier(tag.property, { name: 'sql' })
      )
        add(node, 'sql-template');
    }
    if (
      t.isMemberExpression(node) &&
      t.isIdentifier(node.property, { name: '$client' }) &&
      !driverOwner
    )
      add(node, 'driver-client');
    if (t.isCallExpression(node) && t.isMemberExpression(node.callee)) {
      const access = node.callee;
      if (
        t.isIdentifier(access.property, { name: 'raw' }) &&
        t.isIdentifier(access.object) &&
        sqlNames.has(access.object.name)
      )
        add(node, 'sql-raw');
      const target = access.object;
      const driverCall =
        (t.isIdentifier(target) && /^(?:db|sqlite|driver|lease|client)$/i.test(target.name)) ||
        (t.isMemberExpression(target) && t.isIdentifier(target.property, { name: 'db' }));
      if (
        driverCall &&
        t.isIdentifier(access.property) &&
        ['exec', 'prepare'].includes(access.property.name)
      ) {
        const arg = node.arguments[0];
        const literal = t.isStringLiteral(arg)
          ? arg.value
          : t.isTemplateLiteral(arg)
            ? arg.quasis[0]?.value.raw
            : undefined;
        if (literal && transactionStatement.test(literal) && arg) add(arg, 'sql');
        else if (!literal || !rawStatement.test(literal)) add(node, 'driver-call');
      }
    }
  });
  return sites;
}

export function databaseSites(file: string, text: string): DatabaseSite[] {
  if (!mightContainDatabaseSite(file, text)) return [];
  const tree = parse(text, {
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
  return databaseSitesFromTree(file, text, tree);
}

export function unexpectedSites(
  sites: DatabaseSite[],
  baseline: readonly string[],
): DatabaseSite[] {
  const remaining = [...baseline];
  return sites.filter((site) => {
    const match = remaining.indexOf(site.key);
    if (match < 0) return true;
    remaining.splice(match, 1);
    return false;
  });
}

async function resolveMigrationTest(root: string, file: string): Promise<string | undefined> {
  const mapped = MIGRATION_TESTS[file];
  if (mapped) {
    try {
      await readFile(join(root, mapped));
      return mapped;
    } catch {
      return undefined;
    }
  }
  const stem = posix.basename(file, '.ts').replace(/^apply-/, '');
  const candidate = `tests/${stem}.test.ts`;
  try {
    await readFile(join(root, candidate));
    return candidate;
  } catch {
    return undefined;
  }
}

export async function checkDatabaseBoundaries(
  root: string,
  snapshotOverride?: SourceSnapshot,
): Promise<string[]> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(root);
  const allowedByFile: Record<string, string[]> = {};
  const exceptions = z
    .array(
      z.strictObject({
        file: z.string().regex(/^server\/db\/(?:repositories|maintenance)\/[\w/-]+\.ts$/),
        key: z.string().regex(/^(?:sql|sql-template|driver-call):[0-9a-f]{16}$/),
        decision: z.string().regex(/^docs\/decisions\/[\w-]+\.md$/),
        test: z.string().regex(/^tests\/[\w/-]+\.test\.ts$/),
      }),
    )
    .parse(
      JSON.parse(await snapshot.readText(join(root, 'scripts/checks/database-exceptions.json'))),
    );
  for (const item of exceptions) {
    await Promise.all([readFile(join(root, item.decision)), readFile(join(root, item.test))]);
    (allowedByFile[item.file] ??= []).push(item.key);
  }
  const visited = new Set<string>();
  const errors: string[] = [];
  const sourceFiles = await snapshot.listFiles(
    ['server', 'shared', 'desktop', 'frontend/src', 'packages/markdown/src'],
    (_rel, name) => /\.[mc]?tsx?$/.test(name) && !/\.test\.[mc]?tsx?$/.test(name),
  );
  for (const entry of sourceFiles) {
    const file = entry.relPath;
    visited.add(file);
    if (migrationFilePattern.test(file)) {
      const testFile = await resolveMigrationTest(root, file);
      if (!testFile) {
        errors.push(
          `${file} — 迁移文件缺少对应测试文件，请在 MIGRATION_TESTS 登记或新增 tests/ 测试。`,
        );
      }
      continue;
    }
    let sites: DatabaseSite[] = [];
    if (mightContainDatabaseSite(file, entry.content)) {
      try {
        const tree = snapshot.parseAst(file, entry.content);
        sites = databaseSitesFromTree(file, entry.content, tree);
      } catch (error) {
        if (error instanceof SourceParseError) {
          errors.push(error.message);
          continue;
        }
        throw error;
      }
    }
    for (const site of unexpectedSites(sites, allowedByFile[file] ?? []))
      errors.push(
        `${file}:${site.line} ${site.key} — 请使用类型化仓储，SQLite 特例按 database.md 单独审查。`,
      );
    // Removing an approved exception query must also retire its allowance.
    if (
      unexpectedSites(
        (allowedByFile[file] ?? []).map((key) => ({ key, line: 0 })),
        sites.map((site) => site.key),
      ).length
    )
      errors.push(`${file} — 删除已迁移的数据库调用例外指纹。`);
  }
  for (const file of Object.keys(allowedByFile)) {
    if (!visited.has(file)) errors.push(`${file} — 请移除已删除文件的数据库调用指纹。`);
  }
  for (const file of Object.keys(MIGRATION_TESTS)) {
    if (!visited.has(file)) errors.push(`${file} — 请移除已删除迁移文件的测试映射。`);
  }
  return errors;
}
