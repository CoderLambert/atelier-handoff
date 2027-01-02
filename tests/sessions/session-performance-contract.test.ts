/**
 * @file 验证长会话分页、详情与增量的共享 wire 契约。
 * @implementation 验证视图游标、超限 UTF-8、完整增量实体、工具摘要白名单和断裂续读。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { transcriptJsonBytes, transcriptLimits } from '#shared/sessions/performance/bounds.js';
import {
  applyTranscriptTextChange,
  transcriptChangesQuerySchema,
  transcriptChangesSchema,
  type TranscriptChange,
  type TranscriptChanges,
} from '#shared/sessions/performance/change-feed.js';
import {
  transcriptErrorCodeSchema,
  transcriptErrorMessages,
} from '#shared/sessions/performance/errors.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import {
  transcriptEntrySchema,
  type TranscriptEntry,
  type TranscriptText,
} from '#shared/sessions/performance/projection.js';
import {
  isTranscriptContentContinuation,
  readTranscriptHistoryPosition,
  transcriptContentPageSchema,
  transcriptContentQuerySchema,
  transcriptPageQuerySchema,
  transcriptPageSchema,
  transcriptPermissionDecisionSchema,
  transcriptToolDetailQuerySchema,
  transcriptToolDetailSchema,
  transcriptToolMediaQuerySchema,
  type TranscriptContentPage,
  type TranscriptPage,
  type TranscriptToolDetail,
} from '#shared/sessions/performance/reads.js';
import {
  classifyTranscriptReplay,
  supportsSessionTranscript,
  transcriptRecoveryAction,
} from '#shared/sessions/performance/recovery.js';

const scope: TranscriptScope = {
  projectId: 'legacy-project',
  sessionId: 'legacy-session',
  instanceId: 'runtime-a',
  generation: 'g1',
};
const envelope = { version: 1, scope } as const;
const stamp = 'legacy timestamp';
const selected = { issued: 3, active: 3 };

function tool(position: number): TranscriptEntry {
  return {
    kind: 'tool',
    id: 'tool/' + position,
    toolCallId: String(position),
    position,
    revision: 0,
    runId: 'one-long-turn',
    name: 'Bash',
    status: 'failed',
    startedAt: stamp,
    endedAt: stamp,
    hasDetails: true,
    presentation: 'bash',
    bashPhase: 'stopped',
    exitCode: 1,
  };
}

test('a single legacy turn can fill multiple count-bounded pages and a deleted boundary still has a key', () => {
  const size = transcriptLimits.page.entries;
  const entries = Array.from({ length: size }, (_, index) => tool(index + 1000));
  const older = Array.from({ length: size }, (_, index) => tool(index + 900));
  const page: TranscriptPage = {
    ...envelope,
    watermark: 0,
    entries,
    nextBefore: 'position-1000',
    nextAfter: null,
  };
  assert.equal(transcriptPageSchema.parse(page).entries.length, size);
  assert.equal(
    transcriptPageSchema.parse({ ...page, entries: older, nextAfter: 'position-995' }).entries
      .length,
    size,
  );
  assert.equal(
    transcriptPageSchema.safeParse({ ...page, entries: [...entries, tool(2000)] }).success,
    false,
  );
  assert.equal(transcriptPageSchema.safeParse({ ...page, entries: [] }).success, false);
  assert.equal(
    transcriptPageSchema.safeParse({ ...page, entries: [tool(2), tool(1)] }).success,
    false,
  );
  assert.equal(
    transcriptPageSchema.safeParse({ ...page, entries: [tool(1), tool(1)] }).success,
    false,
  );
  assert.equal(
    transcriptPageSchema.safeParse({ ...page, entries: [{ ...tool(1), revision: 1 }] }).success,
    false,
  );
});

test('history supports an exact message anchor and either direction with exclusive cursor selectors', () => {
  assert.deepEqual(
    transcriptPageQuerySchema.parse({ projectId: scope.projectId, messageId: 'old-message' }),
    {
      projectId: scope.projectId,
      messageId: 'old-message',
    },
  );
  assert.ok(transcriptPageQuerySchema.safeParse({ after: 'newer', runId: 'old-run' }).success);
  assert.ok(transcriptPageQuerySchema.safeParse({ before: 'older', runId: 'old-run' }).success);
  assert.equal(transcriptPageQuerySchema.safeParse({ before: 'p', messageId: 'm' }).success, false);
  assert.equal(transcriptPageQuerySchema.safeParse({ before: 'p', after: 'q' }).success, false);
});

test('history positions bind the authorized scope, run and normalized view', () => {
  const cursor = { scope, runId: null, view: 'timeline', position: 1000 };
  assert.equal(readTranscriptHistoryPosition(cursor, scope, {}), 1000);
  assert.equal(readTranscriptHistoryPosition(cursor, scope, { view: 'timeline' }), 1000);
  assert.equal(readTranscriptHistoryPosition(cursor, scope, { view: 'controls' }), undefined);
  assert.equal(readTranscriptHistoryPosition(cursor, scope, { runId: 'r' }), undefined);

  const controlCursor = { ...cursor, runId: 'r', view: 'controls' };
  const selectors = transcriptPageQuerySchema.parse({
    after: 'opaque',
    view: 'controls',
    runId: 'r',
  });
  assert.equal(readTranscriptHistoryPosition(controlCursor, scope, selectors), 1000);
  assert.equal(readTranscriptHistoryPosition(controlCursor, scope, { runId: 'r' }), undefined);
  assert.equal(
    readTranscriptHistoryPosition(controlCursor, { ...scope, generation: 'g2' }, selectors),
    undefined,
  );
  assert.equal(readTranscriptHistoryPosition({ ...cursor, position: 0 }, scope, {}), undefined);
});

test('wire ceilings count UTF-8, JSON escaping and additive fields', () => {
  assert.equal(transcriptJsonBytes('中😀\n"'), 13);
  const entry = {
    id: 'message/legacy',
    messageId: 'legacy',
    kind: 'message',
    position: 1,
    runId: null,
    revision: 0,
    role: 'assistant',
    createdAt: stamp,
    text: { format: 'inline', text: '中'.repeat(6000) },
  };
  assert.equal(transcriptEntrySchema.safeParse(entry).success, false);
  const reference: TranscriptText = {
    format: 'reference',
    contentId: 'legacy-message/body',
    revision: 0,
    preview: '中😀',
    utf16Length: 6000,
  };
  const parsed = transcriptEntrySchema.parse({ ...entry, text: reference, future: true });
  assert.equal(parsed.future, true);
  const entries = Array.from({ length: 25 }, (_, index) => ({
    ...entry,
    id: 'message/' + index,
    position: index + 1,
    text: { format: 'inline', text: '"'.repeat(6000) },
  }));
  assert.ok(transcriptEntrySchema.safeParse(entries[0]).success);
  assert.equal(
    transcriptPageSchema.safeParse({
      ...envelope,
      watermark: 0,
      entries,
      nextBefore: null,
      nextAfter: null,
    }).success,
    false,
  );
});

test('tools accept typed presentation metadata and reject all undeclared fields in summaries', () => {
  assert.ok(transcriptEntrySchema.safeParse(tool(1)).success);
  for (const field of [
    'output',
    'inputSummary',
    'command',
    'bashExecution',
    'filePath',
    'nested',
  ]) {
    assert.equal(
      transcriptEntrySchema.safeParse({ ...tool(1), [field]: 'raw receipt' }).success,
      false,
    );
  }
  assert.deepEqual(transcriptToolDetailQuerySchema.parse({ projectId: scope.projectId }), {
    projectId: scope.projectId,
  });
  const detail: TranscriptToolDetail = {
    ...envelope,
    toolCallId: '1',
    revision: 9,
    sections: [
      { kind: 'output', content: { format: 'inline', text: 'checkout failed' } },
      {
        kind: 'permission-diff',
        content: {
          format: 'reference',
          contentId: 'permission/diff',
          preview: '',
          revision: 9,
          utf16Length: 100_000,
        },
      },
    ],
  };
  assert.equal(transcriptToolDetailSchema.parse(detail).sections.length, 2);
  assert.equal(
    transcriptToolDetailSchema.safeParse({
      ...detail,
      sections: [...detail.sections, ...detail.sections],
    }).success,
    false,
  );
  assert.equal(
    transcriptToolDetailSchema.safeParse({
      ...detail,
      sections: [{ kind: 'output', content: { format: 'inline', text: '中'.repeat(6000) } }],
    }).success,
    false,
  );
});

test('large content pages reject broken length, scope, revision and surrogate boundaries', () => {
  assert.equal(
    transcriptContentQuerySchema.parse({ ...scope, revision: '9', offset: '1' }).offset,
    1,
  );
  assert.equal(
    transcriptContentQuerySchema.safeParse({ ...scope, revision: '9', offset: ' 1' }).success,
    false,
  );
  const first: TranscriptContentPage = {
    ...envelope,
    contentId: 'tool/output',
    revision: 9,
    offset: 0,
    utf16Length: 5,
    text: '中😀',
    nextOffset: 3,
  };
  const last: TranscriptContentPage = { ...first, offset: 3, text: '文。', nextOffset: null };
  assert.ok(
    isTranscriptContentContinuation(
      transcriptContentPageSchema.parse(first),
      transcriptContentPageSchema.parse(last),
    ),
  );
  assert.equal(
    isTranscriptContentContinuation(first, { ...last, scope: { ...scope, projectId: null } }),
    false,
  );
  assert.equal(
    isTranscriptContentContinuation(first, {
      ...last,
      scope: { ...scope, instanceId: 'runtime-b' },
    }),
    false,
  );
  assert.equal(
    isTranscriptContentContinuation(first, { ...last, scope: { ...scope, generation: 'g2' } }),
    false,
  );
  assert.equal(isTranscriptContentContinuation(first, { ...last, revision: 10 }), false);
  assert.equal(isTranscriptContentContinuation(first, { ...last, offset: 4 }), false);
  assert.equal(transcriptContentPageSchema.safeParse({ ...last, text: '短' }).success, false);
  assert.equal(transcriptContentPageSchema.safeParse({ ...first, nextOffset: 4 }).success, false);
  assert.equal(
    transcriptContentPageSchema.safeParse({
      ...first,
      text: '中'.repeat(24_000),
      utf16Length: 24_000,
      nextOffset: null,
    }).success,
    false,
  );
  const split = transcriptContentPageSchema.parse({ ...first, text: '中\uD83D', nextOffset: 2 });
  const brokenEnd = transcriptContentPageSchema.parse({ ...last, offset: 2, text: '\uDE00文。' });
  assert.equal(isTranscriptContentContinuation(split, brokenEnd), false);
});

test('scoped replay distinguishes text operations, task upserts and deletes and requires a contiguous range', () => {
  assert.equal(transcriptChangesQuerySchema.parse({ ...scope, after: '40' }).after, 40);
  for (const after of ['-1', '2e4', '9007199254740992', '']) {
    assert.equal(transcriptChangesQuerySchema.safeParse({ ...scope, after }).success, false);
  }
  const changes: TranscriptChange[] = [
    {
      type: 'text.append',
      seq: 41,
      entryId: 'message/7',
      target: 'message',
      baseRevision: 37,
      start: 2,
      text: '😀',
    },
    {
      type: 'text.replace',
      seq: 42,
      entryId: 'thinking/7',
      target: 'thinking',
      text: { format: 'inline', text: '修订思考' },
    },
    {
      type: 'upsert',
      seq: 43,
      entry: {
        kind: 'task',
        id: 'task/7',
        taskId: '7',
        position: 7,
        runId: 'r',
        revision: 43,
        status: 'completed',
        content: { format: 'inline', text: '任务' },
      },
    },
    { type: 'remove', seq: 44, entryId: 'tool/1' },
  ];
  const page: TranscriptChanges = { ...envelope, after: 40, through: 44, hasMore: false, changes };
  assert.deepEqual(transcriptChangesSchema.parse(page).changes, changes);
  assert.equal(transcriptChangesSchema.safeParse({ ...page, after: 39 }).success, false);
  assert.equal(transcriptChangesSchema.safeParse({ ...page, through: 43 }).success, false);
  assert.equal(
    transcriptChangesSchema.safeParse({ ...page, changes: [...changes].reverse() }).success,
    false,
  );
  assert.equal(
    transcriptChangesSchema.safeParse({
      ...page,
      changes: [changes[0], changes[0], changes[2], changes[3]],
    }).success,
    false,
  );
  assert.equal(
    transcriptChangesSchema.safeParse({
      ...page,
      changes: [{ ...changes[0], baseRevision: 41 }, ...changes.slice(1)],
    }).success,
    false,
  );
  assert.equal(
    transcriptChangesSchema.safeParse({ ...page, changes: [], after: 44, hasMore: true }).success,
    false,
  );
  assert.ok(transcriptChangesSchema.safeParse({ ...page, changes: [], after: 44 }).success);
});

test('recovery codes have exhaustive bilingual UI semantics', () => {
  for (const code of transcriptErrorCodeSchema.options) {
    const { 'zh-CN': zh, en } = transcriptErrorMessages[code];
    assert.match(zh, /\p{Script=Han}/u);
    assert.match(en, /[a-z]/i);
  }
});

test('first read and reconnect continue from the applied watermark, and stale scope or replay pages cannot overwrite it', () => {
  const first = transcriptPageSchema.parse({
    ...envelope,
    watermark: 40,
    entries: [tool(1)],
    nextBefore: null,
    nextAfter: null,
  });
  const reply = (after: number, through: number, replyScope = scope) =>
    transcriptChangesSchema.parse({
      ...envelope,
      scope: replyScope,
      after,
      through,
      hasMore: false,
      changes: Array.from({ length: through - after }, (_, index) => ({
        type: 'remove',
        seq: after + index + 1,
        entryId: 'tool/' + (after + index + 1),
      })),
    });
  const writtenDuringFirstRead = reply(40, 42);
  assert.equal(
    classifyTranscriptReplay(scope, first.watermark, writtenDuringFirstRead, selected),
    'apply',
  );
  const applied = writtenDuringFirstRead.through;
  assert.equal(
    classifyTranscriptReplay(scope, applied, writtenDuringFirstRead, selected),
    'duplicate',
  );
  assert.equal(classifyTranscriptReplay(scope, applied, reply(43, 44), selected), 'catch-up');
  assert.equal(classifyTranscriptReplay(scope, applied, reply(41, 44), selected), 'catch-up');
  assert.equal(classifyTranscriptReplay(scope, applied, reply(42, 44), selected), 'apply');
  assert.equal(classifyTranscriptReplay(scope, applied, reply(42, 42), selected), 'current');
  assert.equal(
    classifyTranscriptReplay(
      scope,
      applied,
      reply(42, 44, { ...scope, sessionId: 'other' }),
      selected,
    ),
    'discard',
  );
  assert.equal(
    classifyTranscriptReplay(
      scope,
      applied,
      reply(42, 44, { ...scope, projectId: null }),
      selected,
    ),
    'discard',
  );
  assert.equal(
    classifyTranscriptReplay(
      scope,
      applied,
      reply(42, 44, { ...scope, instanceId: 'other' }),
      selected,
    ),
    'discard',
  );
  assert.equal(
    classifyTranscriptReplay(
      scope,
      applied,
      reply(42, 44, { ...scope, generation: 'g2' }),
      selected,
    ),
    'discard',
  );
});

test('one automatic rebuild is allowed per recovery cycle and authorized targets, scopes and old instances recover independently', () => {
  assert.equal(
    transcriptRecoveryAction('SESSION_TRANSCRIPT_CURSOR_EXPIRED', false, selected),
    'rebuild',
  );
  assert.equal(
    transcriptRecoveryAction('SESSION_TRANSCRIPT_CURSOR_EXPIRED', true, selected),
    'stop',
  );
  assert.equal(
    transcriptRecoveryAction('SESSION_TRANSCRIPT_UNAVAILABLE', true, selected),
    'clear-scope',
  );
  assert.equal(
    transcriptRecoveryAction('SESSION_TRANSCRIPT_TARGET_UNAVAILABLE', false, selected),
    'clear-target',
  );
  assert.equal(
    transcriptRecoveryAction('SESSION_TRANSCRIPT_CONTENT_CHANGED', true, selected),
    'clear-target',
  );
  assert.equal(transcriptRecoveryAction('SESSION_TRANSCRIPT_NOT_READY', false, selected), 'retry');
  assert.equal(supportsSessionTranscript({ cursor: 205 }), false);
  assert.equal(supportsSessionTranscript({ sessionTranscriptVersion: 2 }), false);
  assert.equal(supportsSessionTranscript({ sessionTranscriptVersion: '1' }), false);
  assert.equal(supportsSessionTranscript({ sessionTranscriptVersion: 1, cursor: 205 }), true);
  assert.ok(
    transcriptToolMediaQuerySchema.safeParse({ ...scope, revision: '9', view: 'image' }).success,
  );
  assert.equal(
    transcriptToolMediaQuerySchema.safeParse({ ...scope, revision: '9', view: 'raw' }).success,
    false,
  );
  assert.equal(
    transcriptToolMediaQuerySchema.safeParse({ revision: '9', view: 'bash-log' }).success,
    false,
  );
});

test('a maximum-size projection still fits the upsert envelope and the change page can make progress', () => {
  const content = { format: 'inline' as const, text: '' };
  const entry: TranscriptEntry = {
    kind: 'message',
    id: 'm'.repeat(1024),
    messageId: 'message',
    position: 1,
    runId: 'run',
    role: 'assistant',
    revision: 1,
    createdAt: stamp,
    text: content,
  };
  content.text = 'x'.repeat(transcriptLimits.entryBytes - transcriptJsonBytes(entry));
  assert.equal(transcriptJsonBytes(entry), transcriptLimits.entryBytes);
  assert.ok(transcriptEntrySchema.safeParse(entry).success);
  const first = {
    ...envelope,
    after: 0,
    through: 1,
    hasMore: true,
    changes: [{ type: 'upsert', seq: 1, entry }],
  };
  assert.ok(transcriptJsonBytes(first.changes[0]) > transcriptLimits.entryBytes);
  assert.ok(transcriptChangesSchema.safeParse(first).success);
  const next = {
    ...envelope,
    after: 1,
    through: 3,
    hasMore: false,
    changes: [
      {
        type: 'text.append',
        seq: 2,
        entryId: 'n'.repeat(1024),
        target: 'message',
        baseRevision: 0,
        start: 0,
        text: 'x',
      },
      { type: 'remove', seq: 3, entryId: entry.id },
    ],
  };
  assert.ok(transcriptChangesSchema.safeParse(next).success);
  for (const change of next.changes) {
    const changes = [{ ...change, seq: 4, entryId: 'x'.repeat(1025) }];
    assert.equal(
      transcriptChangesSchema.safeParse({ ...next, changes, after: 3, through: 4 }).success,
      false,
    );
  }
});

test('append and replace must converge to a valid full projection at the byte limit', () => {
  const oldText = '😀';
  const entry = transcriptEntrySchema.parse({
    kind: 'thinking',
    id: 'thinking/7',
    messageId: '7',
    position: 7,
    runId: 'r',
    revision: 41,
    at: stamp,
    text: { format: 'inline', text: oldText },
    additiveField: 'kept',
  });
  const tail = 'x'.repeat(transcriptLimits.entryBytes - transcriptJsonBytes(entry));
  const append = {
    type: 'text.append',
    seq: 42,
    entryId: entry.id,
    target: 'thinking',
    baseRevision: 41,
    start: oldText.length,
    text: tail,
  } as const;
  const replace = {
    type: 'text.replace',
    seq: 42,
    entryId: entry.id,
    target: 'thinking',
    text: { format: 'inline', text: oldText + tail },
  } as const;
  const page = { ...envelope, after: 41, through: 42, hasMore: false };
  const expected = { ...entry, revision: 42, text: replace.text };
  assert.equal(transcriptJsonBytes(expected), transcriptLimits.entryBytes);
  assert.ok(transcriptEntrySchema.safeParse(expected).success);
  for (const change of [append, replace]) {
    assert.ok(transcriptChangesSchema.safeParse({ ...page, changes: [change] }).success);
    assert.deepEqual(applyTranscriptTextChange(entry, change), {
      status: 'apply',
      entry: expected,
    });
    assert.deepEqual(applyTranscriptTextChange(expected, change), { status: 'stale' });
  }

  const oversize = {
    ...replace,
    text: { ...replace.text, text: replace.text.text + '"' },
  };
  assert.ok(transcriptChangesSchema.safeParse({ ...page, changes: [oversize] }).success);
  for (const change of [oversize, { ...append, text: tail + '"' }, { ...append, start: 1 }]) {
    assert.deepEqual(applyTranscriptTextChange(entry, change), { status: 'rebuild' });
  }
  assert.equal(
    transcriptChangesSchema.safeParse({
      ...page,
      changes: [{ ...replace, text: { format: 'inline', text: 'x'.repeat(17 * 1024) } }],
    }).success,
    false,
  );

  const reference = {
    ...replace,
    text: {
      format: 'reference',
      contentId: 'thinking/7/body',
      revision: 42,
      preview: oldText,
      utf16Length: oversize.text.text.length,
    },
  } as const;
  assert.ok(transcriptChangesSchema.safeParse({ ...page, changes: [reference] }).success);
  const projected = transcriptEntrySchema.parse({ ...expected, text: reference.text });
  assert.deepEqual(applyTranscriptTextChange(entry, reference), {
    status: 'apply',
    entry: projected,
  });
});

test('A/B/A rejects a previous selection epoch before applying a page or handling an expiry', () => {
  const oldRequest = { issued: 1, active: 3 };
  const currentScope = { ...scope, generation: 'g2' };
  const latePage = transcriptChangesSchema.parse({
    ...envelope,
    after: 40,
    through: 41,
    changes: [{ type: 'remove', seq: 41, entryId: 'tool/1' }],
    hasMore: false,
  });
  assert.equal(classifyTranscriptReplay(currentScope, 40, latePage, oldRequest), 'discard');
  assert.equal(classifyTranscriptReplay(scope, 40, latePage, oldRequest), 'discard');
  assert.equal(classifyTranscriptReplay(currentScope, 40, latePage, selected), 'discard');
  assert.equal(
    transcriptRecoveryAction('SESSION_TRANSCRIPT_CURSOR_EXPIRED', false, oldRequest),
    'discard',
  );
  assert.equal(
    transcriptRecoveryAction('SESSION_TRANSCRIPT_UNAVAILABLE', false, oldRequest),
    'discard',
  );
});

test('active controls keep permission decision identity and legacy plan revisions without embedding the run', () => {
  assert.ok(transcriptPageQuerySchema.safeParse({ view: 'controls' }).success);
  assert.equal(
    transcriptPageQuerySchema.safeParse({ view: 'controls', messageId: 'm' }).success,
    false,
  );
  const version = '757d14e7-fabd-498a-b67e-cc7f1541c602';
  assert.ok(transcriptPermissionDecisionSchema.safeParse({ version, decision: 'allow' }).success);
  assert.equal(transcriptPermissionDecisionSchema.safeParse({ decision: 'allow' }).success, false);
  const common = { position: 1, revision: 0, runId: 'r' };
  assert.ok(
    transcriptEntrySchema.safeParse({
      ...common,
      id: 'permission/p',
      kind: 'permission',
      permissionId: 'p',
      decisionVersion: version,
      permissionKind: 'edit',
      toolCallId: 't',
      status: 'pending',
      createdAt: stamp,
      expiresAt: stamp,
    }).success,
  );
  assert.ok(
    transcriptEntrySchema.safeParse({
      ...common,
      id: 'plan/p',
      kind: 'plan-review',
      planKind: 'proposal',
      planRevision: version,
      state: 'dismissed',
      title: { format: 'inline', text: 'legacy plan' },
      createdAt: stamp,
    }).success,
  );
  assert.ok(
    transcriptEntrySchema.safeParse({
      ...common,
      id: 'task/one/two',
      kind: 'task-dependency',
      taskId: 'one',
      blockedByTaskId: 'two',
    }).success,
  );
});
