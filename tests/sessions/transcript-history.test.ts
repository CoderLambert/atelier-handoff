/**
 * @file 验证真实 SQLite 会话历史分页、消息定位与旧库历史升级。
 * @implementation 使用隔离数据根和生产 Store，以 v40 列集构造旧子任务，覆盖大档、投影顺序、页预算和索引执行计划。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openWorkbenchDatabase } from '#server/db/connection.js';
import { getTranscriptGeneration } from '#server/modules/sessions/transcript/changes.js';
import { readTranscriptPage } from '#server/modules/sessions/transcript/history.js';
import { Store } from '#server/store.js';
import { transcriptJsonBytes, transcriptLimits } from '#shared/sessions/performance/bounds.js';
import {
  transcriptPageQuerySchema,
  transcriptPageSchema,
} from '#shared/sessions/performance/reads.js';
import { emptyDraft, type Run, type Session } from '#shared/types.js';

const at = '2027-01-01T00:00:00.000Z';
const sessionId = 'history-main';
const projectId = 'history-project';
const threadRunId = 'round-41';

function fixtureSession(id: string): Session {
  return {
    id,
    projectId,
    title: 'History fixture',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: emptyDraft(),
    inheritedMessages: [
      { id: 'inherited', role: 'user', text: 'Inherited context', createdAt: at },
    ],
  };
}

function fixtureRun(id: string, currentSessionId = sessionId): Run {
  return {
    id,
    sessionId: currentSessionId,
    projectId,
    prompt: 'History fixture',
    status: 'completed',
    mode: 'readonly',
    createdAt: at,
    startedAt: at,
    endedAt: at,
    error: null,
    reason: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'fixture', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
}

function queryPage(store: Store, query: unknown = {}, requestedSession = sessionId) {
  const { generation = 'unmaterialized' } =
    store.repos.transcriptChanges.getState(requestedSession) ?? {};
  return transcriptPageSchema.parse(
    readTranscriptPage(
      store,
      { sessionId: requestedSession, projectId, instanceId: 'fixture', generation },
      transcriptPageQuerySchema.parse(query),
    ),
  );
}

function explain(
  store: Store,
  plan: { toSQL(): { sql: string; params: unknown[] } },
  index: string,
) {
  const statement = plan.toSQL();
  const bindings = statement.params.map((param) => {
    assert(param === null || typeof param === 'string' || typeof param === 'number');
    return param;
  });
  const result = store.db.prepare('EXPLAIN QUERY PLAN ' + statement.sql).all(...bindings);
  const details = result.map(({ detail }) => String(detail));
  assert(
    details.some((detail) => detail.includes('SEARCH') && detail.includes(index)),
    details.join('\n'),
  );
  assert(
    details.every((detail) => !/SCAN |TEMP B-TREE/.test(detail)),
    details.join('\n'),
  );
  return details.join('; ');
}

test('history keeps 42 runs and a 3,072-message run bounded in both directions', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'atelier-history-page-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = new Store(directory);
  t.after(() => store.close());
  store.put('sessions', fixtureSession(sessionId));
  store.put('sessions', fixtureSession('another-session'));
  store.transaction(() => {
    for (let index = 0; index < 42; index++) {
      const run = store.put('runs', fixtureRun(`round-${index}`));
      store.put('messages', {
        id: `question-${index}`,
        sessionId,
        runId: run.id,
        role: 'user',
        text: 'How does the test fixture work?',
        createdAt: at,
      });
    }
  });

  const messageCount = 3072;
  for (let offset = 0; offset < messageCount; offset += 128) {
    store.transaction(() => {
      for (let index = offset; index < offset + 128; index++) {
        store.put('messages', {
          id: `detail-${index}`,
          sessionId,
          runId: threadRunId,
          role: 'assistant',
          text: '汉\\\u0001😀'.repeat(520),
          createdAt: at,
        });
      }
    });
  }

  const started = performance.now();
  const tail = queryPage(store, { runId: threadRunId });
  const elapsed = performance.now() - started;
  assert(tail.nextBefore);
  assert.equal(tail.nextAfter, null);
  assert(tail.entries.length < transcriptLimits.page.entries);
  assert(transcriptJsonBytes(tail) > 230 * 1024, 'encoded byte budget was the limiting factor');
  t.diagnostic(
    `First page ${tail.entries.length} rows / ${transcriptJsonBytes(tail)} UTF-8 bytes / ${elapsed.toFixed(2)} ms`,
  );

  const anchor = queryPage(store, { runId: threadRunId, messageId: 'detail-1010' });
  assert(
    anchor.entries.some((entry) => entry.kind === 'message' && entry.messageId === 'detail-1010'),
  );
  assert(anchor.nextBefore);
  assert(anchor.nextAfter);
  const before = queryPage(store, { runId: threadRunId, before: anchor.nextBefore });
  const after = queryPage(store, { runId: threadRunId, after: anchor.nextAfter });
  assert((before.entries.at(-1)?.position ?? Infinity) < (anchor.entries[0]?.position ?? 0));
  assert((after.entries[0]?.position ?? 0) > (anchor.entries.at(-1)?.position ?? Infinity));

  assert.throws(() => queryPage(store, { runId: 'round-40', before: tail.nextBefore }), {
    status: 410,
  });
  assert.throws(
    () => queryPage(store, { runId: threadRunId, view: 'controls', before: tail.nextBefore }),
    { status: 410 },
  );
  assert.throws(
    () => queryPage(store, { runId: threadRunId, before: tail.nextBefore }, 'another-session'),
    { status: 410 },
  );
  assert.throws(() => queryPage(store, { runId: threadRunId, messageId: 'question-40' }), {
    status: 404,
  });

  const deletedBoundary = tail.entries[0];
  assert(deletedBoundary?.kind === 'message');
  store.delete('messages', deletedBoundary.messageId);
  const previousPages = [];
  let cursor: string | null = tail.nextBefore;
  while (cursor) {
    const page = queryPage(store, { runId: threadRunId, before: cursor });
    previousPages.push(...page.entries.map(({ position }) => position));
    cursor = page.nextBefore;
  }
  assert(previousPages.every((position) => position < deletedBoundary.position));
  assert.equal(new Set(previousPages).size, previousPages.length);
  assert.equal(previousPages.length + tail.entries.length, messageCount + 2);
  assert.throws(() => queryPage(store, { messageId: deletedBoundary.messageId }), { status: 404 });
  const inherited = queryPage(store, { messageId: 'inherited' });
  assert(
    inherited.entries.some(
      (entry) =>
        entry.kind === 'message' && entry.runId === null && entry.messageId === 'inherited',
    ),
  );

  const history = store.repos.transcriptHistory;
  const filter = { sessionId, runId: undefined, view: 'timeline' } as const;
  for (const [label, statement, index] of [
    ['tail', history.selectPage(filter, 'before', undefined, 96), 'transcript_entry_position'],
    [
      'run',
      history.selectPage({ ...filter, runId: threadRunId }, 'after', 128, 96),
      'transcript_entry_run',
    ],
    [
      'controls',
      history.selectPage({ ...filter, view: 'controls' }, 'before', 128, 96),
      'transcript_entry_control',
    ],
    [
      'run-controls',
      history.selectPage({ ...filter, runId: threadRunId, view: 'controls' }, 'after', 128, 96),
      'transcript_entry_run_control',
    ],
    ['anchor', history.selectAnchor(filter, 'question-0'), 'transcript_entry_message'],
  ] as const) {
    t.diagnostic(`${label}: ${explain(store, statement, index)}`);
  }
});

test('v40 upgrade backfills safe history, inherited messages, controls and independently ordered fragments', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'atelier-history-upgrade-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const legacy = openWorkbenchDatabase(join(directory, 'atelier.sqlite'));
  const firstRevision = '3fba190b-8a91-4a67-a981-5e77ccb63e77';
  const secondRevision = 'cbe39ad1-e305-4856-a55b-d7c01256fe8e';
  const hidden = 'PRIVATE SOURCE TEXT';
  const runId = 'live';
  const scope = { runId, sessionId };
  const attachmentSessionId = 'same-time-attachments';
  const incompleteSessionId = 'incomplete-v40';
  try {
    legacy.configurePragmas();
    for (const migration of legacy.migrations) {
      if (migration.version <= 40) legacy.writeTransaction(migration.apply);
    }
    const documents = legacy.repos.documents;
    documents.put('sessions', fixtureSession(sessionId));
    documents.put('sessions', fixtureSession(incompleteSessionId));
    legacy.db.prepare('INSERT INTO messages (id, data) VALUES (?, ?)').run(
      'incomplete-v40-message',
      JSON.stringify({
        id: 'incomplete-v40-message',
        sessionId: incompleteSessionId,
        runId,
        text: 'Preserve legacy source',
      }),
    );
    documents.put('sessions', { ...fixtureSession(attachmentSessionId), creatingFork: true });
    documents.put('runs', fixtureRun('attachment-run', attachmentSessionId));
    for (let index = 0; index < 110; index++) {
      documents.put('attachments', {
        sessionId: attachmentSessionId,
        id: `same-time-${index}`,
        name: `File ${index}`,
        mime: 'image/png',
        status: 'ready',
        size: 17,
        createdAt: at,
      });
    }
    documents.put('messages', {
      id: 'latest-message',
      sessionId: attachmentSessionId,
      runId: 'attachment-run',
      role: 'assistant',
      text: 'Latest message',
      createdAt: at,
    });
    documents.put('runs', fixtureRun('older'));
    documents.put('runs', {
      ...fixtureRun(runId),
      status: 'awaiting_permission',
      endedAt: null,
      purpose: 'plan-proposal',
      proposal: { text: 'Legacy title', revision: firstRevision, state: 'cancelled' },
      livePlan: {
        phase: 'planning',
        revisions: [
          { revision: secondRevision, title: 'Live review', state: 'review', createdAt: at },
        ],
      },
      plan: [
        { id: 'a', content: 'Step A', status: 'completed' },
        {
          id: 'b',
          content: 'Step B',
          owner: 'worker',
          blockedBy: ['a', '3', 'a'],
          status: 'in_progress',
        },
        { content: 'Unnumbered', status: 'pending' },
        { id: 'a', content: 'Latest Step A', status: 'completed' },
      ],
      transcript: {
        version: 1,
        notices: [
          {
            kind: 'tool_preparing',
            toolCallId: 'tool',
            toolName: 'Bash',
            inputPreview: hidden,
            order: 8,
            at,
          },
        ],
      },
    });
    documents.put('messages', {
      ...scope,
      id: 'earlier-inserted',
      role: 'user',
      text: 'Earlier',
      createdAt: at,
    });
    documents.put('messages', {
      ...scope,
      id: 'later-inserted',
      role: 'assistant',
      text: 'A😀BC',
      createdAt: at,
      transcriptParts: [
        { id: 'p1', kind: 'text', order: 2, at, start: 0, end: 3 },
        { id: 'p2', kind: 'thinking', order: 3, at, start: 3, end: 3, thinking: 'Thought' },
        { id: 'p3', order: 9, at, start: 3, end: 5 },
      ],
    });
    documents.put('tools', {
      ...scope,
      id: 'tool',
      name: 'Bash',
      status: 'awaiting_permission',
      permissionId: 'permission',
      inputSummary: hidden,
      command: hidden,
      output: hidden,
      startedAt: at,
      endedAt: null,
    });
    documents.put('permissions', {
      ...scope,
      id: 'permission',
      toolCallId: 'tool',
      kind: 'command',
      status: 'pending',
      command: hidden,
      diff: hidden,
      path: null,
      before: hidden,
      after: hidden,
      reason: hidden,
      baseFingerprint: null,
      version: firstRevision,
      createdAt: at,
      expiresAt: at,
    });
    documents.put('artifacts', {
      ...scope,
      projectId,
      id: 'artifact',
      name: 'Visible artifact',
      mime: 'text/plain',
      size: 23,
      fingerprint: hidden,
      availability: 'available',
      createdAt: at,
    });
    for (const status of ['used', 'ready'] as const) {
      documents.put('attachments', {
        sessionId,
        id: status,
        name: status,
        mime: 'image/png',
        status,
        size: 17,
        removed: true,
        createdAt: at,
      });
    }
    // Seed only v40 columns. The current repository also writes v43 identity snapshots.
    legacy.db
      .prepare(`INSERT INTO subagents (id, run_id, session_id, kind, title, status, summary, started_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('worker', runId, sessionId, 'worker', 'Worker', 'running', hidden, at);
    assert.equal(legacy.readUserVersion(), 40);
  } finally {
    legacy.db.close();
  }

  const store = new Store(directory);
  try {
    assert.throws(() => getTranscriptGeneration(store, incompleteSessionId, projectId), {
      status: 404,
    });
    assert.equal(
      store.db.prepare('SELECT id FROM messages WHERE id = ?').get('incomplete-v40-message')?.id,
      'incomplete-v40-message',
    );
    const page = queryPage(store);
    assert.equal(page.watermark, 0);
    const sameTimeTail = queryPage(store, {}, attachmentSessionId);
    assert.equal(sameTimeTail.entries.at(-1)?.kind, 'message');
    assert(
      sameTimeTail.entries.some(
        (entry) => entry.kind === 'run' && entry.runId === 'attachment-run',
      ),
    );
    const history = store.repos.transcriptHistory;
    assert.deepEqual(history.scopeSession(attachmentSessionId), {
      id: attachmentSessionId,
      projectId,
      creatingFork: true,
    });
    assert.equal(history.scopeSession('missing'), undefined);
    store.repos.sessionDeletion.create(
      {
        id: 'delete-history',
        rootSessionId: attachmentSessionId,
        requestParentSessionId: null,
        version: firstRevision,
        requestedAt: at,
        retryAt: at,
        attempts: 0,
        lastError: null,
        completedAt: null,
      },
      [{ sessionId: attachmentSessionId, parentSessionId: null }],
    );
    assert.equal(history.scopeSession(attachmentSessionId), undefined);
    const tasks = page.entries.filter((entry) => entry.kind === 'task');
    const stepA = tasks.filter((entry) => entry.taskId === 'a');
    assert.equal(stepA.length, 1);
    assert.deepEqual(stepA[0]?.content, { format: 'inline', text: 'Latest Step A' });
    const unnumbered = tasks.find(({ taskId }) => taskId.startsWith('legacy:'));
    assert(unnumbered);
    assert(
      page.entries.some(
        (entry) =>
          entry.kind === 'task-dependency' &&
          entry.taskId === 'b' &&
          entry.blockedByTaskId === unnumbered.taskId,
      ),
    );
    assert.equal(page.entries[0]?.kind, 'message');
    assert.deepEqual(
      new Set(page.entries.map(({ kind }) => kind)),
      new Set([
        'run',
        'message',
        'thinking',
        'text-part',
        'notice',
        'tool',
        'permission',
        'attachment',
        'artifact',
        'task',
        'task-dependency',
        'plan-review',
        'subagent',
      ]),
    );
    assert(!JSON.stringify(page).includes(hidden));
    const messages = page.entries.filter((entry) => entry.kind === 'message');
    assert.deepEqual(
      messages.map(({ messageId }) => messageId),
      ['inherited', 'earlier-inserted', 'later-inserted'],
    );
    assert.equal(messages[1]?.transcriptOrder, undefined);
    assert.deepEqual(
      page.entries
        .filter(({ kind }) => kind === 'text-part')
        .map(({ start, end, transcriptOrder }) => [start, end, transcriptOrder]),
      [
        [0, 3, 2],
        [3, 5, 9],
      ],
    );
    assert.deepEqual(
      page.entries
        .filter(({ kind }) => kind === 'attachment')
        .map(({ attachmentId }) => attachmentId),
      ['used'],
    );
    assert.deepEqual(
      page.entries.filter(({ kind }) => kind === 'plan-review').map(({ state }) => state),
      ['review', 'dismissed'],
    );
    assert.deepEqual(
      queryPage(store, { view: 'controls' }).entries.map(({ kind }) => kind),
      ['run', 'plan-review', 'permission'],
    );
    assert.deepEqual(queryPage(store, { view: 'controls', runId: 'older' }).entries, []);
    const oldTool = page.entries.find(({ kind }) => kind === 'tool');
    assert(oldTool);
    store.update('tools', 'tool', { transcriptOrder: 7 });
    const newTool = queryPage(store).entries.find(({ kind }) => kind === 'tool');
    assert(newTool);
    assert.equal(newTool.position, oldTool.position);
    assert.equal(newTool.transcriptOrder, 7);
    assert(newTool.revision > oldTool.revision);
    store.update('permissions', 'permission', { status: 'allowed' });
    assert.deepEqual(
      queryPage(store, { view: 'controls' }).entries.map(({ kind }) => kind),
      ['run', 'plan-review'],
    );
    store.assertForeignKeyIntegrity();
  } finally {
    store.close();
  }
});

test(
  'opt-in: v40 migration and keyset queries for one run with 50,000 tool records',
  {
    skip: process.env.ATELIER_VERIFY_LARGE_TRANSCRIPT !== '1',
  },
  (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'atelier-history-50000-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const legacy = openWorkbenchDatabase(join(directory, 'atelier.sqlite'));
    const runId = 'large-tool-run';
    const toolCount = 50_000;
    const sourceOutput = 'Source log must never appear on history pages. '.repeat(24);
    try {
      legacy.configurePragmas();
      for (const migration of legacy.migrations) {
        if (migration.version <= 40) legacy.writeTransaction(migration.apply);
      }
      legacy.writeTransaction(() => {
        legacy.repos.documents.put('sessions', fixtureSession(sessionId));
        legacy.repos.documents.put('runs', fixtureRun(runId));
        for (let index = 0; index < toolCount; index++) {
          legacy.repos.documents.put('tools', {
            sessionId,
            runId,
            id: `tool-${index}`,
            name: 'Bash',
            status: 'succeeded',
            inputSummary: 'Sensitive input',
            command: 'Sensitive command',
            output: sourceOutput,
            startedAt: at,
            endedAt: at,
          });
        }
      });
      assert.equal(legacy.readUserVersion(), 40);
    } finally {
      legacy.db.close();
    }

    const migrationStarted = performance.now();
    const store = new Store(directory);
    const migrationElapsed = performance.now() - migrationStarted;
    try {
      const queryStarted = performance.now();
      const tail = queryPage(store, { runId });
      const queryElapsed = performance.now() - queryStarted;
      assert.equal(tail.watermark, 0);
      assert.equal(tail.entries.length, transcriptLimits.page.entries);
      assert.equal(tail.nextAfter, null);
      assert(tail.nextBefore);
      const position = tail.entries.at(-1)?.position;
      assert.equal(position, toolCount + 2);
      assert(!JSON.stringify(tail).includes('Sensitive'));
      assert(!JSON.stringify(tail).includes('Source log'));
      const state = store.repos.transcriptChanges.getState(sessionId);
      assert.equal(state?.nextPosition, toolCount + 3);

      const deepReadStarted = performance.now();
      const history = store.repos.transcriptHistory;
      const filter = { sessionId, runId, view: 'timeline' } as const;
      const deep = history.read(filter, 'after', toolCount / 2, transcriptLimits.page.entries);
      const deepElapsed = performance.now() - deepReadStarted;
      assert.equal(deep.length, transcriptLimits.page.entries);
      assert.equal(deep[0]?.position, toolCount / 2 + 1);
      assert.equal(
        queryPage(store, { runId, before: tail.nextBefore }).entries.at(-1)?.position,
        position - tail.entries.length,
      );
      assert.equal(queryPage(store, { runId, view: 'controls' }).entries.length, 0);
      t.diagnostic(
        `v40 migration ${migrationElapsed.toFixed(2)} ms; tail ${queryElapsed.toFixed(2)} ms for ${tail.entries.length} rows / ${transcriptJsonBytes(tail)} UTF-8 bytes; deep raw page ${deepElapsed.toFixed(2)} ms`,
      );
      t.diagnostic(
        explain(
          store,
          history.selectPage(filter, 'after', toolCount / 2, 96),
          'transcript_entry_run',
        ),
      );
      t.diagnostic(
        explain(
          store,
          history.selectPage({ ...filter, view: 'controls' }, 'before', position, 96),
          'transcript_entry_run_control',
        ),
      );
    } finally {
      store.close();
    }
  },
);
