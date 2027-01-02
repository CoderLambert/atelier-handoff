/**
 * @file 验证 SQLite 迁移 0034、AST 规则本地偏好仓储、Before/After 造规则预览（含 Blast Radius 预警）与 REST 路由。
 * @implementation 使用隔离临时目录、内存/文件 SQLite 与内置 ast-grep 二进制覆盖幂等迁移、CRUD 隔离、无副作用预览与参数校验。
 * @updated 2026-12-28T03:12:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import {
  AST_RULE_BLAST_RADIUS_WARNING_THRESHOLD,
  astRulePreferencesResponseSchema,
  astRulePreferenceSchema,
  astRulePreviewResponseSchema,
} from '../../shared/ast-rules/index.js';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '../../server/db/connection.js';
import { applyAstRulePreferences } from '../../server/db/migrations/apply-ast-rule-preferences.js';
import { Store } from '../../server/store.js';
import {
  buildAstRuleYamlFromBeforeAfter,
  parseAstRuleYamlDocuments,
  previewAstRule,
} from '../../server/modules/ast-rules/index.js';
import { createAstRulesRoutes, withAbortSignal } from '../../server/http/ast-rules/routes.js';
import { sendRequestError } from '../../server/http/response.js';

async function withTempDir(work: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ast-prefs-test-'));
  try {
    await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('migration 0034 sets fresh DB schema version to 34 and applies idempotently', async () => {
  await withTempDir(async (dir) => {
    assert.ok(LATEST_SCHEMA_VERSION >= 34);
    const store = new Store(dir);
    try {
      const readVersion = () => {
        const row = store.db.prepare('PRAGMA user_version').get() as
          | { user_version?: number }
          | undefined;
        return Number(row?.user_version ?? 0);
      };
      assert.equal(readVersion(), LATEST_SCHEMA_VERSION);

      // Applying the SQL migration again must remain completely idempotent.
      applyAstRulePreferences(store.db.exec.bind(store.db));
      assert.equal(readVersion(), 34);
    } finally {
      store.db.close();
    }
  });
});

test('astRulePreferencesRepository supports CRUD, boolean conversion, and project isolation', async () => {
  await withTempDir(async (dir) => {
    const conn = openWorkbenchDatabase(join(dir, 'test.sqlite'));
    try {
      for (const migration of conn.migrations) migration.apply();
      const insertProject = conn.db.prepare('INSERT INTO projects (id, data) VALUES (?, ?)');
      insertProject.run('proj-a', JSON.stringify({ id: 'proj-a', path: join(dir, 'a') }));
      insertProject.run('proj-b', JSON.stringify({ id: 'proj-b', path: join(dir, 'b') }));
      const repo = conn.repos.astRulePreferences;

      assert.deepEqual(repo.listByProject('proj-a'), []);
      assert.equal(repo.get('proj-a', 'no-console-log'), null);

      const created = repo.upsert('proj-a', 'no-console-log', {
        enabled: false,
        localNote: 'Local scratch debugging allowed',
      });
      assert.equal(created.projectId, 'proj-a');
      assert.equal(created.ruleId, 'no-console-log');
      assert.equal(created.enabled, false);
      assert.equal(created.localNote, 'Local scratch debugging allowed');

      const rawRow = conn.db
        .prepare('SELECT enabled FROM ast_rule_preferences WHERE project_id = ? AND rule_id = ?')
        .get('proj-a', 'no-console-log') as { enabled: number } | undefined;
      assert.equal(rawRow?.enabled, 0);

      // Update existing entry
      const updated = repo.upsert('proj-a', 'no-console-log', {
        enabled: true,
        localNote: 'Re-enabled',
      });
      assert.equal(updated.enabled, true);
      assert.equal(updated.localNote, 'Re-enabled');

      const rawUpdated = conn.db
        .prepare('SELECT enabled FROM ast_rule_preferences WHERE project_id = ? AND rule_id = ?')
        .get('proj-a', 'no-console-log') as { enabled: number } | undefined;
      assert.equal(rawUpdated?.enabled, 1);

      // Different project is isolated
      repo.upsert('proj-b', 'no-console-log', { enabled: false, localNote: 'proj-b only' });
      assert.equal(repo.listByProject('proj-a').length, 1);
      assert.equal(repo.listByProject('proj-b').length, 1);
      assert.equal(repo.get('proj-b', 'no-console-log')?.localNote, 'proj-b only');

      // Remove
      assert.equal(repo.remove('proj-a', 'no-console-log'), true);
      assert.equal(repo.remove('proj-a', 'no-console-log'), false);
      assert.equal(repo.get('proj-a', 'no-console-log'), null);
      assert.equal(repo.get('proj-b', 'no-console-log')?.enabled, false);

      // Deleting parent project cascades to ast_rule_preferences
      conn.db.prepare('DELETE FROM projects WHERE id = ?').run('proj-b');
      assert.deepEqual(repo.listByProject('proj-b'), []);
    } finally {
      conn.db.close();
    }
  });
});

test('buildAstRuleYamlFromBeforeAfter emits deterministic and ai-assisted YAML and validates override', () => {
  const detYaml = buildAstRuleYamlFromBeforeAfter({
    id: 'no-foo',
    language: 'typescript',
    severity: 'warning',
    message: 'Avoid foo($X)',
    beforeCode: 'foo($X)',
    afterCode: 'bar($X)',
    validExamples: [],
    invalidExamples: [],
  });
  const detParsed = parse(detYaml) as Record<string, unknown>;
  assert.equal(detParsed.id, 'no-foo');
  assert.equal(detParsed.fix, 'bar($X)');
  assert.deepEqual(detParsed.metadata, { fixStrategy: 'deterministic' });

  const aiYaml = buildAstRuleYamlFromBeforeAfter({
    id: 'no-baz',
    language: 'typescript',
    severity: 'error',
    message: 'Avoid baz()',
    beforeCode: 'baz()',
    validExamples: [],
    invalidExamples: [],
  });
  const aiParsed = parse(aiYaml) as Record<string, unknown>;
  assert.equal(aiParsed.fix, undefined);
  assert.deepEqual(aiParsed.metadata, { fixStrategy: 'ai-assisted' });

  const overrideYaml = 'id: custom-rule\nlanguage: typescript\nrule:\n  pattern: oldFn()\n';
  assert.equal(
    buildAstRuleYamlFromBeforeAfter({
      id: 'custom-rule',
      language: 'typescript',
      severity: 'warning',
      message: 'msg',
      beforeCode: 'foo()',
      validExamples: [],
      invalidExamples: [],
      yamlOverride: overrideYaml,
    }),
    overrideYaml.trim(),
  );

  // Mismatched id in yamlOverride must be rejected
  assert.throws(() =>
    buildAstRuleYamlFromBeforeAfter({
      id: 'different-id',
      language: 'typescript',
      severity: 'warning',
      message: 'msg',
      beforeCode: 'foo()',
      validExamples: [],
      invalidExamples: [],
      yamlOverride: overrideYaml,
    }),
  );

  // Multi-document YAML override must be rejected
  assert.throws(() =>
    buildAstRuleYamlFromBeforeAfter({
      id: 'custom-rule',
      language: 'typescript',
      severity: 'warning',
      message: 'msg',
      beforeCode: 'foo()',
      validExamples: [],
      invalidExamples: [],
      yamlOverride: `${overrideYaml}---\nid: second-rule\n`,
    }),
  );

  assert.throws(() =>
    buildAstRuleYamlFromBeforeAfter({
      id: 'bad-override',
      language: 'typescript',
      severity: 'warning',
      message: 'msg',
      beforeCode: 'foo()',
      validExamples: [],
      invalidExamples: [],
      yamlOverride: 'id: [unterminated',
    }),
  );
});

test('previewAstRule runs bundled ast-grep test & blast radius scan without mutating projectRoot', async () => {
  await withTempDir(async (projectRoot) => {
    const lineCount = AST_RULE_BLAST_RADIUS_WARNING_THRESHOLD + 5;
    const lines = Array.from({ length: lineCount }, (_, idx) => `console.log(${idx});`).join('\n');
    await writeFile(join(projectRoot, 'sample.ts'), `${lines}\n`, 'utf8');

    const preview = await previewAstRule({
      projectRoot,
      request: {
        id: 'no-console-log',
        language: 'typescript',
        severity: 'warning',
        message: 'Disallow console.log',
        beforeCode: 'console.log($ARG)',
        afterCode: 'logger.info($ARG)',
        validExamples: ['logger.info("ok");'],
        invalidExamples: ['console.log("bad");'],
      },
    });

    const parsed = astRulePreviewResponseSchema.parse(preview);
    assert.equal(parsed.testPassed, true);
    assert.equal(parsed.blastRadiusCount, lineCount);
    assert.equal(parsed.blastRadiusWarning, true);
    assert.equal(parsed.sampleMatches.length, 10);
    assert.equal(parsed.sampleMatches[0]?.filePath, 'sample.ts');
    assert.equal(parsed.sampleMatches[0]?.line, 1);
    assert.equal(parsed.exampleResults.length, 1);
    assert.equal(parsed.exampleResults[0]?.matched, true);
    assert.equal(parsed.exampleResults[0]?.changed, true);
    assert.equal(parsed.exampleResults[0]?.after, 'logger.info("bad");');

    // Deletion rule (removeMatch: true -> fix: '') previews removed code
    const delPreview = await previewAstRule({
      projectRoot,
      request: {
        id: 'no-debugger',
        language: 'tsx',
        severity: 'error',
        message: 'Remove debugger statement',
        beforeCode: 'debugger;',
        removeMatch: true,
        validExamples: ['const ok = 1;'],
        invalidExamples: ['debugger;', 'function check() { debugger; return true; }'],
      },
    });
    const delParsed = astRulePreviewResponseSchema.parse(delPreview);
    assert.equal(delParsed.testPassed, true);
    assert.equal(delParsed.exampleResults.length, 2);
    assert.equal(delParsed.exampleResults[0]?.matched, true);
    assert.equal(delParsed.exampleResults[0]?.changed, true);
    assert.equal(delParsed.exampleResults[0]?.after, '');
    assert.equal(delParsed.exampleResults[1]?.matched, true);
    assert.equal(delParsed.exampleResults[1]?.changed, true);
    assert.equal(delParsed.exampleResults[1]?.after?.includes('debugger'), false);
    assert.equal(delParsed.exampleResults[1]?.after?.includes('return true;'), true);

    // removeMatch takes precedence over retained afterCode
    const removePrecedenceYaml = buildAstRuleYamlFromBeforeAfter({
      id: 'no-debugger',
      language: 'tsx',
      severity: 'error',
      message: 'Remove debugger',
      beforeCode: 'debugger;',
      afterCode: 'retained()',
      removeMatch: true,
      validExamples: [],
      invalidExamples: [],
    });
    assert.equal((parse(removePrecedenceYaml) as Record<string, unknown>).fix, '');

    // Object-form FixConfig in YAML does not break rule catalog loading
    const objFixDocs = parseAstRuleYamlDocuments(
      'id: obj-fix-rule\nlanguage: typescript\nseverity: warning\nmessage: Rewrite\nrule:\n  pattern: foo($A)\nfix:\n  template: bar($A)\n',
      'rules/obj-fix.yml',
    );
    assert.equal(objFixDocs.length, 1);
    assert.equal(objFixDocs[0]?.summary.ruleFix, undefined);

    // No-fix rule returns matched: true, after: null; unmatched example returns matched: false
    const noFixPreview = await previewAstRule({
      projectRoot,
      request: {
        id: 'flag-eval',
        language: 'typescript',
        severity: 'error',
        message: 'Disallow eval',
        beforeCode: 'eval($A)',
        validExamples: ['safe(1);'],
        invalidExamples: ['eval(x);', 'notEval(x);'],
      },
    });
    const noFixParsed = astRulePreviewResponseSchema.parse(noFixPreview);
    assert.equal(noFixParsed.exampleResults.length, 2);
    assert.equal(noFixParsed.exampleResults[0]?.matched, true);
    assert.equal(noFixParsed.exampleResults[0]?.after, null);
    assert.equal(noFixParsed.exampleResults[1]?.matched, false);
    assert.equal(noFixParsed.exampleResults[1]?.changed, false);

    // Strictly verify projectRoot was NOT mutated
    assert.equal(existsSync(join(projectRoot, '.atelier')), false);
  });
});

test('AST rules HTTP routes handle preferences CRUD, invalid ruleId 400, and preview-rule', async () => {
  await withTempDir(async (dir) => {
    const projectRoot = join(dir, 'repo');
    const dbDir = join(dir, 'db');
    await writeFile(join(dir, 'placeholder.ts'), 'const x = 1;\n', 'utf8');
    const store = new Store(dbDir);
    store.db
      .prepare('INSERT INTO projects (id, data) VALUES (?, ?)')
      .run('proj-1', JSON.stringify({ id: 'proj-1', path: dir }));
    const handler = createAstRulesRoutes({
      resolveProjectRoot: (id) => (id === 'proj-1' ? dir : null),
      isShuttingDown: () => false,
      preferences: store.repos.astRulePreferences,
    });

    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/').filter(Boolean);
        const handled = await handler({
          req,
          res,
          url,
          parts,
          method: req.method ?? 'GET',
        });
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      } catch (error) {
        sendRequestError(res, error);
      }
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // GET initial preferences
      const getInit = await fetch(`${baseUrl}/api/projects/proj-1/ast-rules/preferences`);
      assert.equal(getInit.status, 200);
      const initPayload = astRulePreferencesResponseSchema.parse(await getInit.json());
      assert.equal(initPayload.projectId, 'proj-1');
      assert.deepEqual(initPayload.preferences, []);

      // PUT invalid ruleId -> 400
      const putBad = await fetch(`${baseUrl}/api/projects/proj-1/ast-rules/preferences/BAD_ID!`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false, localNote: 'nope' }),
      });
      assert.equal(putBad.status, 400);

      // PUT valid preference
      const putOk = await fetch(
        `${baseUrl}/api/projects/proj-1/ast-rules/preferences/no-console-log`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false, localNote: 'muted locally' }),
        },
      );
      assert.equal(putOk.status, 200);
      const putPayload = astRulePreferenceSchema.parse(await putOk.json());
      assert.equal(putPayload.enabled, false);
      assert.equal(putPayload.localNote, 'muted locally');

      // DELETE preference
      const delOk = await fetch(
        `${baseUrl}/api/projects/proj-1/ast-rules/preferences/no-console-log`,
        { method: 'DELETE' },
      );
      assert.equal(delOk.status, 200);
      assert.deepEqual(await delOk.json(), { deleted: true });

      // POST preview-rule
      const previewRes = await fetch(`${baseUrl}/api/projects/proj-1/ast-rules/preview-rule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'avoid-const-x',
          language: 'typescript',
          severity: 'warning',
          message: 'Avoid const x',
          beforeCode: 'const x = $VAL',
          validExamples: ['const y = 1;'],
          invalidExamples: ['const x = 1;'],
        }),
      });
      assert.equal(previewRes.status, 200);
      const previewPayload = astRulePreviewResponseSchema.parse(await previewRes.json());
      assert.equal(previewPayload.testPassed, true);
      assert.equal(previewPayload.blastRadiusCount, 1);
      assert.equal(previewPayload.blastRadiusWarning, false);
      assert.equal(existsSync(join(projectRoot, '.atelier')), false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.db.close();
    }
  });
});

test('withAbortSignal aborts on premature client close and always cleans up close listener', async () => {
  class FakeResponse extends EventEmitter {
    writableEnded = false;
    destroyed = false;
  }

  // 1. Normal completion removes close listener without aborting
  const okRes = new FakeResponse();
  let observedSignal: AbortSignal | undefined;
  const val = await withAbortSignal(okRes, async (signal) => {
    observedSignal = signal;
    assert.equal(okRes.listenerCount('close'), 1);
    assert.equal(signal.aborted, false);
    return 'done';
  });
  assert.equal(val, 'done');
  assert.equal(observedSignal?.aborted, false);
  assert.equal(okRes.listenerCount('close'), 0);

  // 2. Thrown error still cleans up close listener
  const errRes = new FakeResponse();
  await assert.rejects(
    () =>
      withAbortSignal(errRes, async () => {
        assert.equal(errRes.listenerCount('close'), 1);
        throw new Error('boom');
      }),
    /boom/u,
  );
  assert.equal(errRes.listenerCount('close'), 0);

  // 3. Premature close (writableEnded === false) aborts signal and cleans up listener
  const abortRes = new FakeResponse();
  let abortedDuringRun = false;
  await withAbortSignal(abortRes, async (signal) => {
    abortRes.emit('close');
    abortedDuringRun = signal.aborted;
  });
  assert.equal(abortedDuringRun, true);
  assert.equal(abortRes.listenerCount('close'), 0);

  // 4. Close after writableEnded === true does NOT abort signal
  const endedRes = new FakeResponse();
  let abortedAfterEnd = false;
  await withAbortSignal(endedRes, async (signal) => {
    endedRes.writableEnded = true;
    endedRes.emit('close');
    abortedAfterEnd = signal.aborted;
  });
  assert.equal(abortedAfterEnd, false);
  assert.equal(endedRes.listenerCount('close'), 0);

  // 5. Already-destroyed response before entry immediately aborts and attaches no listener
  const destroyedRes = new FakeResponse();
  destroyedRes.destroyed = true;
  let abortedImmediately = false;
  await withAbortSignal(destroyedRes, async (signal) => {
    abortedImmediately = signal.aborted;
    assert.equal(destroyedRes.listenerCount('close'), 0);
  });
  assert.equal(abortedImmediately, true);
  assert.equal(destroyedRes.listenerCount('close'), 0);
});
