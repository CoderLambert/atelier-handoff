/**
 * @file 验证会话工具详情、正文分片、审批证据及媒体。
 * @implementation 用隔离 SQLite 和实际归档验证原生预览隔离、字节预算、版本、授权与取消。
 * @updated 2027-01-01T20:18:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import { createTranscriptService } from '#server/modules/sessions/transcript/service.js';
import { Store } from '#server/store.js';
import { emptyDraft, now, type Run, type ToolCall } from '#shared/types.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import type { TranscriptText } from '#shared/sessions/performance/projection.js';
import {
  isTranscriptContentContinuation,
  transcriptContentPageSchema,
  transcriptContentQuerySchema,
  transcriptToolMediaQuerySchema,
  type TranscriptContentPage,
} from '#shared/sessions/performance/reads.js';

const targetUnavailable = { code: 'SESSION_TRANSCRIPT_TARGET_UNAVAILABLE' };
const scopeUnavailable = { code: 'SESSION_TRANSCRIPT_UNAVAILABLE' };
const contentChanged = { code: 'SESSION_TRANSCRIPT_CONTENT_CHANGED' };
const signal = new AbortController().signal;
const largeText = '数据😺\u0000\r\n\\\"'.repeat(30_000);

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'atelier-receipts-'));
  const store = new Store(directory);
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const files = new FileRecords(store);
  const project = (id: string) =>
    store.put('projects', {
      id,
      name: id,
      path: join(directory, id),
      branch: 'main',
      available: true,
      createdAt: now(),
    });
  function createRun(projectId: string | null = null): Run {
    const session = store.put('sessions', {
      id: randomUUID(),
      projectId,
      title: 'fixture',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    if (projectId) store.projectSessionRefs.attach(projectId, session.id, now());
    return store.put('runs', {
      id: randomUUID(),
      sessionId: session.id,
      projectId,
      prompt: 'fixture',
      mode: 'edit',
      status: 'running',
      createdAt: now(),
      startedAt: now(),
      endedAt: null,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: store.config(),
    });
  }
  function tool(run: Run, fields: Partial<ToolCall> = {}) {
    return store.put('tools', {
      id: randomUUID(),
      runId: run.id,
      sessionId: run.sessionId,
      name: 'Bash',
      inputSummary: 'private input',
      command: 'private command',
      status: 'succeeded',
      output: 'private output',
      startedAt: now(),
      endedAt: now(),
      ...fields,
    });
  }
  const permissions = {
    decide: async (id: string, decision: 'allow' | 'deny', version: string) => {
      assert.equal(store.get('permissions', id).version, version);
      return store.update('permissions', id, {
        status: decision === 'allow' ? 'allowed' : 'denied',
      });
    },
  };
  const service = createTranscriptService(store, files, permissions);
  return { directory, store, files, project, createRun, tool, service, permissions };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function reference(text: TranscriptText | undefined) {
  assert.equal(text?.format, 'reference');
  return text;
}

function contentQuery(scope: TranscriptScope, revision: number, offset?: number) {
  return transcriptContentQuerySchema.parse({
    ...scope,
    projectId: scope.projectId ?? undefined,
    revision: String(revision),
    offset: offset?.toString(),
  });
}

function mediaQuery(scope: TranscriptScope, revision: number, view: 'bash-log' | 'image') {
  return transcriptToolMediaQuerySchema.parse({
    ...scope,
    projectId: scope.projectId ?? undefined,
    revision: String(revision),
    view,
  });
}

test('tool summary omits details, and large archive and message pages preserve JSON budgets and UTF-16', async (t) => {
  const { store, files, createRun, tool, service } = fixture(t);
  const run = createRun();
  const recorded = tool(run, {
    output: largeText.slice(0, 32000),
    outputTruncated: true,
    outputLength: largeText.length,
  });
  files.saveOutput(recorded.id, largeText);
  const message = store.put('messages', {
    id: randomUUID(),
    runId: run.id,
    sessionId: run.sessionId,
    role: 'assistant',
    text: largeText,
    createdAt: now(),
    transcriptParts: [
      {
        id: 'thought-2',
        kind: 'thinking',
        order: 2,
        at: now(),
        start: 0,
        end: 0,
        thinking: largeText,
      },
    ],
  });
  const inherited = { id: randomUUID(), role: 'user' as const, text: largeText, createdAt: now() };
  store.update('sessions', run.sessionId, { inheritedMessages: [inherited] });
  const proposedTitle = 'Long proposal title 😀'.repeat(450);
  store.update('runs', run.id, {
    plan: [{ content: largeText, status: 'pending' }],
    proposal: {
      text: `# ${proposedTitle}\n\nPrivate plan body`,
      revision: randomUUID(),
      state: 'review',
    },
  });
  const scope = service.scope(run.sessionId, null);
  const timeline = service.page(scope, {});
  const summary = timeline.entries.find(
    (entry) => entry.kind === 'tool' && entry.toolCallId === recorded.id,
  );
  assert.equal(summary?.hasDetails, true);
  assert.doesNotMatch(
    JSON.stringify(summary),
    /private input|private command|private output|outputLength/,
  );

  const index = await service.detail(scope, recorded.id, {}, signal);
  const output = reference(index.sections.find(({ kind }) => kind === 'output')?.content);
  assert.equal(output.utf16Length, largeText.length);
  let offset: number | null = 0;
  let previous: TranscriptContentPage | undefined;
  const slices: string[] = [];
  while (offset !== null) {
    const next = transcriptContentPageSchema.parse(
      await service.content(
        scope,
        output.contentId,
        contentQuery(scope, output.revision, offset),
        signal,
      ),
    );
    if (previous) assert.ok(isTranscriptContentContinuation(previous, next));
    slices.push(next.text);
    offset = next.nextOffset;
    previous = next;
  }
  assert.ok(slices.length > 1);
  assert.equal(slices.join(''), largeText);
  await assert.rejects(
    service.content(scope, output.contentId, contentQuery(scope, output.revision, 3), signal),
    { code: 'INVALID_INPUT' },
  );

  const documents = timeline.entries.flatMap((entry) => {
    if (entry.kind === 'message' || entry.kind === 'thinking')
      return [{ reference: entry.text, expected: largeText }];
    if (entry.kind === 'task') return [{ reference: entry.content, expected: largeText }];
    if (entry.kind === 'plan-review') return [{ reference: entry.title, expected: proposedTitle }];
    return [];
  });
  assert.equal(documents.length, 5);
  for (const document of documents) {
    const ref = reference(document.reference);
    const page = await service.content(
      scope,
      ref.contentId,
      contentQuery(scope, ref.revision),
      signal,
    );
    assert.equal(page.text, document.expected.slice(0, page.text.length));
    assert.equal(page.utf16Length, document.expected.length);
  }
  const oldMessage = timeline.entries.find(
    (entry) => entry.kind === 'message' && entry.messageId === message.id,
  );
  assert.equal(oldMessage?.kind, 'message');
  const old = reference(oldMessage.text);
  store.update('messages', message.id, { text: largeText.slice(0, -1) + '!' });
  const rewritten = service
    .page(scope, { messageId: message.id })
    .entries.find((entry) => entry.kind === 'message' && entry.messageId === message.id);
  assert.equal(rewritten?.kind, 'message');
  const newReference = reference(rewritten.text);
  assert.equal(newReference.preview, old.preview);
  assert.equal(newReference.utf16Length, old.utf16Length);
  assert(newReference.revision > old.revision);
  await assert.rejects(
    service.content(scope, old.contentId, contentQuery(scope, old.revision), signal),
    contentChanged,
  );

  store.update('tools', recorded.id, {
    output: 'updated result',
    outputTruncated: false,
    outputLength: 14,
  });
  await assert.rejects(
    service.content(scope, output.contentId, contentQuery(scope, output.revision), signal),
    contentChanged,
  );
});

test('approval evidence and decisions are bound to the current project, session, tool and version', async (t) => {
  const { store, project, createRun, tool, service } = fixture(t);
  const p1 = project('p1');
  const p2 = project('p2');
  const run = createRun(p1.id);
  const otherRun = createRun(p2.id);
  const approvedTool = tool(run, { name: 'Write', status: 'awaiting_permission' });
  const sameRunTool = tool(run);
  const otherTool = tool(otherRun);
  const permission = store.put('permissions', {
    id: randomUUID(),
    runId: run.id,
    sessionId: run.sessionId,
    toolCallId: approvedTool.id,
    kind: 'write',
    status: 'pending',
    version: randomUUID(),
    path: 'fixture.txt',
    before: 'old text',
    after: largeText,
    diff: 'fixture diff',
    baseFingerprint: null,
    command: null,
    reason: 'requires edit',
    createdAt: now(),
    expiresAt: now(),
  });
  store.update('tools', approvedTool.id, { permissionId: permission.id });
  const scope = service.scope(run.sessionId, p1.id);
  const summary = service.page(scope, {}).entries.find((entry) => entry.kind === 'permission');
  assert.equal(summary?.decisionVersion, permission.version);
  assert.equal(summary?.permissionKind, permission.kind);
  assert.doesNotMatch(JSON.stringify(summary), /fixture.txt|fixture diff|requires edit/);
  const plain = await service.detail(scope, approvedTool.id, {}, signal);
  assert.equal(plain.permission, undefined);
  assert.equal(
    plain.sections.some(({ kind }) => kind.startsWith('permission-')),
    false,
  );
  const detail = await service.detail(
    scope,
    approvedTool.id,
    { permissionId: permission.id },
    signal,
  );
  assert.deepEqual(detail.permission, {
    id: permission.id,
    decisionVersion: permission.version,
    path: permission.path,
  });
  const evidence = reference(
    detail.sections.find(({ kind }) => kind === 'permission-after')?.content,
  );
  assert.ok(
    (
      await service.content(
        scope,
        evidence.contentId,
        contentQuery(scope, evidence.revision),
        signal,
      )
    ).text,
  );

  await assert.rejects(
    service.detail(scope, sameRunTool.id, { permissionId: permission.id }, signal),
    targetUnavailable,
  );
  await assert.rejects(service.detail(scope, otherTool.id, {}, signal), targetUnavailable);
  const foreign = service.scope(otherRun.sessionId, p2.id);
  await assert.rejects(
    service.content(foreign, evidence.contentId, contentQuery(foreign, evidence.revision), signal),
    targetUnavailable,
  );
  store.projectSessionRefs.attach(p2.id, run.sessionId, now());
  assert.throws(() => service.scope(run.sessionId, p2.id), scopeUnavailable);

  await assert.rejects(
    service.decide(scope, approvedTool.id, permission.id, 'allow', randomUUID()),
    contentChanged,
  );
  await assert.rejects(
    service.decide(scope, sameRunTool.id, permission.id, 'allow', permission.version),
    targetUnavailable,
  );
  await service.decide(scope, approvedTool.id, permission.id, 'allow', permission.version);
  assert.equal(store.get('permissions', permission.id).status, 'allowed');
  await assert.rejects(
    service.content(scope, evidence.contentId, contentQuery(scope, evidence.revision), signal),
    contentChanged,
  );
});

test('media reads trusted Read images and managed Bash logs only after opening and discards canceled or revoked reads', async (t) => {
  const { store, files, createRun, project, tool, service, permissions, directory } = fixture(t);
  const p = project('p');
  const run = createRun(p.id);
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const image = tool(run, {
    name: 'Read',
    output: JSON.stringify({
      type: 'image',
      file: { type: 'image/png', base64: png.toString('base64') },
    }),
  });
  const logText = 'actual saved log';
  const bash = tool(run, {
    output: 'receipt',
    bashLog: { status: 'complete', bytes: Buffer.byteLength(logText) },
  });
  files.saveOutput(bash.id, bash.output);
  writeFileSync(join(directory, 'tool-output', fingerprint(bash.id) + '.log'), logText, {
    mode: 0o600,
  });

  const scope = service.scope(run.sessionId, p.id);
  const index = await service.detail(scope, image.id, {}, signal);
  assert.equal(
    index.sections.some(({ kind }) => kind === 'output'),
    false,
  );
  const imageQuery = mediaQuery(scope, index.revision, 'image');
  assert.deepEqual(await service.media(scope, image.id, imageQuery, signal), {
    bytes: png,
    type: 'image/png',
  });
  const logIndex = await service.detail(scope, bash.id, {}, signal);
  const logQuery = mediaQuery(scope, logIndex.revision, 'bash-log');
  assert.equal((await service.media(scope, bash.id, logQuery, signal)).bytes.toString(), logText);
  await assert.rejects(
    service.media(scope, image.id, mediaQuery(scope, index.revision, 'bash-log'), signal),
    targetUnavailable,
  );

  const pending = deferred<string>();
  const started = deferred<AbortSignal | undefined>();
  const intercepted = createTranscriptService(
    store,
    {
      toolOutput(_id, _display, abortSignal) {
        started.resolve(abortSignal);
        return pending.promise;
      },
    },
    permissions,
  );
  const selected = intercepted.scope(run.sessionId, p.id);
  const controller = new AbortController();
  const canceled = intercepted.media(
    selected,
    image.id,
    mediaQuery(selected, index.revision, 'image'),
    controller.signal,
  );
  assert.equal(await started.promise, controller.signal);
  controller.abort();
  pending.resolve(image.output);
  await assert.rejects(canceled, { name: 'AbortError' });

  const disk = deferred<string>();
  const revocable = createTranscriptService(store, { toolOutput: () => disk.promise }, permissions);
  const authorized = revocable.scope(run.sessionId, p.id);
  const latest = revocable.media(
    authorized,
    image.id,
    mediaQuery(authorized, index.revision, 'image'),
    signal,
  );
  store.projectSessionRefs.detach(p.id, run.sessionId);
  disk.resolve(image.output);
  await assert.rejects(latest, scopeUnavailable);
});

test('native transcript labels exclude commands, output and forged markers', (t) => {
  const { createRun, tool, service } = fixture(t);
  const run = createRun();
  const inputSummary = JSON.stringify({ native: 'codex', summary: 'private command' });
  const item = tool(run, { name: 'commandExecution', inputSummary });
  tool(run, { name: 'Bash', inputSummary });
  tool(run, { name: 'fileChange', inputSummary: '{"native":"codex","wrong":1}' });
  const rows = service
    .page(service.scope(run.sessionId, null), {})
    .entries.filter((entry) => entry.kind === 'tool');
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.equal(
      row.label,
      row.toolCallId === item.id ? JSON.stringify({ native: 'codex', summary: '' }) : undefined,
    );
    assert.doesNotMatch(JSON.stringify(row), /private command|private output/);
  }
});
