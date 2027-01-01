/**
 * @file 验证回执请求的作用域、审批版本与撤权清理。
 * @implementation 控制请求取消和迟到响应，覆盖受约束的读取和 204 裁决。
 * @updated 2027-01-01T14:00:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import type { Permission, ToolCall } from '@shared/types';
import {
  bindTranscriptPermission,
  bindTranscriptTool,
  clearTranscriptReceipts,
  fetchTranscriptContentPage,
  transcriptPermissionBinding,
  transcriptToolBinding,
} from '../transcript-receipt';
import { receiptEpoch, receiptQueryKey } from '../transcript-receipt-cache';
import { fetchTranscriptReceipt } from '../use-transcript-receipt-detail';
import { decideTranscriptPermission } from '../use-transcript-permission-decision';

const scope = {
  sessionId: 'session',
  projectId: 'project',
  instanceId: 'server',
  generation: 'g1',
};
const version = '1f330697-e8ff-4d93-9742-eb545c6e8f23';
const signal = new AbortController().signal;
const toolFields = {
  id: 'tool',
  sessionId: scope.sessionId,
  runId: 'run',
  status: 'awaiting_permission',
  startedAt: '',
  endedAt: null,
  name: 'Write',
  inputSummary: '',
  output: '',
} satisfies ToolCall;

function toolBinding() {
  const tool = bindTranscriptTool({ ...toolFields }, scope, {
    ...toolFields,
    kind: 'tool',
    position: 7,
    revision: 7,
    toolCallId: toolFields.id,
    hasDetails: true,
  });
  const binding = transcriptToolBinding(tool);
  assert(binding);
  return binding;
}

function permissionBinding() {
  const permission = {
    id: 'permission',
    sessionId: scope.sessionId,
    runId: 'run',
    toolCallId: toolFields.id,
    version,
    status: 'pending',
    kind: 'write',
    reason: '',
    createdAt: '',
    expiresAt: '',
    path: null,
    before: null,
    after: null,
    diff: '',
    command: null,
    baseFingerprint: null,
  } satisfies Permission;
  bindTranscriptPermission(permission, scope, {
    id: permission.id,
    position: 8,
    revision: 8,
    status: permission.status,
    kind: 'permission',
    runId: permission.runId,
    toolCallId: permission.toolCallId,
    permissionId: permission.id,
    permissionKind: permission.kind,
    decisionVersion: version,
    createdAt: permission.createdAt,
    expiresAt: permission.expiresAt,
  });
  const binding = transcriptPermissionBinding(permission);
  assert(binding);
  return binding;
}

test('detail reads validate current scope, tool revision and scoped approval identity', async (t) => {
  const response = {
    version: 1,
    scope,
    toolCallId: toolFields.id,
    revision: 7,
    sections: [{ kind: 'input', content: { format: 'inline', text: 'evidence' } }],
  };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  assert.deepEqual(await fetchTranscriptReceipt(toolBinding(), signal), response);
  assert.equal(
    fetch.mock.calls[0]?.arguments[0],
    '/api/sessions/session/transcript/tool-calls/tool?projectId=project',
  );
  await assert.rejects(fetchTranscriptReceipt(permissionBinding(), signal), {
    code: 'SESSION_TRANSCRIPT_CONTENT_CHANGED',
  });
  fetch.mock.mockImplementation(async () =>
    Response.json({
      ...response,
      permission: { id: 'permission', decisionVersion: version },
    }),
  );
  assert.equal(
    (await fetchTranscriptReceipt(permissionBinding(), signal)).permission?.decisionVersion,
    version,
  );
  assert.equal(
    fetch.mock.calls[2]?.arguments[0],
    '/api/sessions/session/transcript/tool-calls/tool?permissionId=permission&projectId=project',
  );
  fetch.mock.mockImplementation(async () =>
    Response.json({ ...response, scope: { ...scope, generation: 'old' } }),
  );
  await assert.rejects(fetchTranscriptReceipt(toolBinding(), signal), {
    code: 'SESSION_TRANSCRIPT_CURSOR_EXPIRED',
  });
});

test('switching scope cancels a pending request and drops a late receipt', async (t) => {
  let resolve: (value: Response) => void = () => {};
  const body = new Promise<Response>((done) => {
    resolve = done;
  });
  let aborted = false;
  t.mock.method(globalThis, 'fetch', async (_path: string, options: RequestInit) => {
    options.signal?.addEventListener('abort', () => {
      aborted = true;
    });
    return body;
  });
  const client = new QueryClient();
  const binding = toolBinding();
  const key = receiptQueryKey(scope, toolFields.id, binding.epoch);
  const pending = client.fetchQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchTranscriptReceipt(binding, signal),
  });
  const check = assert.rejects(pending, { name: 'Error' });
  clearTranscriptReceipts(client, scope);
  assert(aborted);
  assert(receiptEpoch(scope, toolFields.id) > binding.epoch);
  resolve(
    Response.json({ version: 1, scope, toolCallId: toolFields.id, revision: 7, sections: [] }),
  );
  await check;
  assert.equal(client.getQueryData(key), undefined);
  assert.equal(toolBinding().epoch, receiptEpoch(scope, toolFields.id));
});

test('content offset is verified and scoped approval submits its original version', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_path: string, _options?: RequestInit) =>
    Response.json({
      version: 1,
      scope,
      revision: 3,
      contentId: 'field',
      offset: 2,
      utf16Length: 4,
      text: 'cd',
      nextOffset: null,
    }),
  );
  await assert.rejects(
    fetchTranscriptContentPage(
      scope,
      {
        format: 'reference',
        revision: 3,
        contentId: 'field',
        utf16Length: 4,
        preview: 'a',
      },
      0,
      signal,
    ),
    { code: 'SESSION_TRANSCRIPT_CONTENT_CHANGED' },
  );
  fetch.mock.mockImplementation(async (path: string) =>
    path === '/api/bootstrap'
      ? Response.json({ csrfToken: 'csrf' })
      : new Response(null, { status: 204 }),
  );
  await decideTranscriptPermission(permissionBinding(), 'allow', signal);
  const call = fetch.mock.calls.at(-1);
  assert.equal(
    call?.arguments[0],
    '/api/sessions/session/transcript/tool-calls/tool/permissions/permission/decision?projectId=project',
  );
  assert.equal(call?.arguments[1]?.body, JSON.stringify({ decision: 'allow', version }));
});
