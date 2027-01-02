/**
 * @file API Studio HTTP/GraphQL/gRPC/WebSocket/SSE 协议执行器与集合运行器单测。
 * @implementation 从原 api-studio-core.test.ts 按协议与执行器领域拆分，保持用例全量覆盖。
 * @updated 2026-12-26T01:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCaseFromEndpoint,
  deleteEndpointCase,
  expandRunTargetsWithCases,
  materializeEndpointForCase,
  upsertEndpointCase,
} from '../../examples/plugins/api-studio/src/shared/cases.js';
import {
  createSseParser,
  extractLlmStreamDelta,
  redactSseText,
} from '../../examples/plugins/api-studio/src/shared/sse.js';
import {
  evaluateJsonPath,
  runAssertions,
  runExtractions,
} from '../../examples/plugins/api-studio/src/shared/jsonpath.js';
import {
  extractTemplateTokens,
  resolveTemplateString,
} from '../../examples/plugins/api-studio/src/shared/template.js';
import {
  REDACTED_VALUE,
  createEmptyEndpoint,
} from '../../examples/plugins/api-studio/src/shared/types.js';

test('Template substitution supports builtins, nested vars, cycle protection, and masked previews', () => {
  const resolved = resolveTemplateString('{{baseUrl}}/items/{{$timestamp}}/{{$uuid}}', {
    variables: { baseUrl: 'http://{{host}}:3000', host: '127.0.0.1' },
    nowMs: () => 1_700_000_000_000,
    uuid: () => '00000000-0000-4000-8000-000000000001',
  });
  assert.equal(
    resolved,
    'http://127.0.0.1:3000/items/1700000000/00000000-0000-4000-8000-000000000001',
  );

  // Cycle protection: a -> b -> a must not hang or throw
  const cyclic = resolveTemplateString('{{a}}', {
    variables: { a: '{{b}}', b: '{{a}}' },
  });
  assert.equal(cyclic, '{{a}}');

  // Secret token preview must be masked
  const tokens = extractTemplateTokens('{{baseUrl}}?token={{apiSecret}}', {
    variables: { baseUrl: 'http://localhost:8080' },
    secretKeys: new Set(['apiSecret']),
  });
  assert.equal(tokens.length, 2);
  assert.equal(tokens[1]?.isSecret, true);
  assert.ok(tokens[1]?.preview.includes('•••'));
});

test('JSONPath evaluation, post-response extraction, and assertions work accurately', () => {
  const payload = {
    code: 0,
    data: {
      token: 'tok_live_987654',
      users: [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ],
    },
  };

  assert.equal(evaluateJsonPath(payload, '$.data.token').value, 'tok_live_987654');
  assert.equal(evaluateJsonPath(payload, '$.data.users[1].name').value, 'Bob');
  assert.equal(evaluateJsonPath(payload, '$.data.users.length').value, 2);
  assert.deepEqual(evaluateJsonPath(payload, '$.data.users[*].name').value, ['Alice', 'Bob']);

  const extracted = runExtractions(
    [
      {
        id: 'ex1',
        enabled: true,
        source: 'jsonpath',
        expression: '$.data.token',
        targetVar: 'authToken',
        secret: true,
      },
      {
        id: 'ex2',
        enabled: true,
        source: 'header',
        expression: 'X-Request-Id',
        targetVar: 'reqId',
        secret: false,
      },
    ],
    {
      status: 200,
      headers: { 'x-request-id': 'req-42' },
      parsedJson: payload,
      hasJson: true,
    },
  );
  assert.equal(extracted[0]?.rawValue, 'tok_live_987654');
  assert.equal(extracted[0]?.result.valuePreview, REDACTED_VALUE);
  assert.equal(extracted[1]?.rawValue, 'req-42');

  const assertions = runAssertions(
    [
      { id: 'a1', enabled: true, type: 'status', expected: '200' },
      {
        id: 'a2',
        enabled: true,
        type: 'jsonpath-exists',
        expression: '$.data.token',
        expected: '',
      },
      { id: 'a3', enabled: true, type: 'jsonpath-equals', expression: '$.code', expected: '0' },
      {
        id: 'a4',
        enabled: true,
        type: 'jsonpath-contains',
        expression: '$.data.users[0].name',
        expected: 'Ali',
      },
      { id: 'a5', enabled: true, type: 'latency-lt', expected: '500' },
      { id: 'a6', enabled: true, type: 'jsonpath-equals', expression: '$.code', expected: '999' },
    ],
    { status: 200, durationMs: 120, parsedJson: payload, hasJson: true },
  );
  assert.equal(assertions.filter((a) => a.passed).length, 5);
  assert.equal(assertions[5]?.passed, false);
});

test('SSE incremental parser handles BOM, CRLF chunk boundaries, multiline data, comments, and LLM delta extraction', () => {
  const parser = createSseParser(64);
  const evs1 = parser.feed('\uFEFF: keepalive comment\r');
  assert.equal(evs1.length, 0);
  const evs2 = parser.feed('\nevent: token\nid: 42\nretry: 1500\ndata: line1\ndata: line2\n\n');
  assert.equal(evs2.length, 1);
  assert.equal(evs2[0]!.event, 'token');
  assert.equal(evs2[0]!.eventId, '42');
  assert.equal(evs2[0]!.retryMs, 1500);
  assert.equal(evs2[0]!.data, 'line1\nline2');

  // Trailing event without final blank line flushed on EOF
  const evs3 = parser.feed('data: trailing-chunk');
  assert.equal(evs3.length, 0);
  const flushed = parser.flush();
  assert.equal(flushed.length, 1);
  assert.equal(flushed[0]!.event, 'message');
  assert.equal(flushed[0]!.data, 'trailing-chunk');

  // Per-event cap truncation
  const capParser = createSseParser(16);
  const big = capParser.feed('data: 0123456789abcdef0123456789abcdef\n\n');
  assert.equal(big.length, 1);
  assert.equal(big[0]!.truncated, true);
  assert.ok(big[0]!.data.includes('[truncated]'));

  // LLM delta extractors: OpenAI Chat, OpenAI Responses, Anthropic, Gemini, [DONE]
  assert.deepEqual(
    extractLlmStreamDelta('{"choices":[{"delta":{"content":"Hi ","reasoning_content":"think"}}]}'),
    { text: 'Hi ', reasoning: 'think' },
  );
  assert.deepEqual(extractLlmStreamDelta('{"type":"response.output_text.delta","delta":"world"}'), {
    text: 'world',
  });
  assert.deepEqual(
    extractLlmStreamDelta(
      '{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"step1"}}',
    ),
    { reasoning: 'step1' },
  );
  assert.deepEqual(
    extractLlmStreamDelta(
      '{"type":"content_block_delta","delta":{"type":"text_delta","text":"!"}}',
    ),
    { text: '!' },
  );
  assert.deepEqual(
    extractLlmStreamDelta('{"candidates":[{"content":{"parts":[{"text":"gem"}]}}]}'),
    { text: 'gem' },
  );
  assert.deepEqual(extractLlmStreamDelta('[DONE]'), { done: true });

  // Secret scrubbing on SSE payloads (including unclosed JSON string)
  const scrubbed = redactSseText('{"token":"raw_sse_tok_999', ['env_secret_abc123']);
  assert.ok(!scrubbed.includes('raw_sse_tok_999'));
  assert.ok(scrubbed.includes('***REDACTED***'));
});

test('Sprint 3 (P3-02): Multi-case CRUD, deep-clone isolation, materialization & Collection Runner expansion', () => {
  const baseEp = createEmptyEndpoint({
    id: 'ep-orders',
    name: 'Create Order',
    method: 'POST',
    url: 'https://shop.test/v1/orders/{orgId}',
    pathParams: [{ id: 'p1', key: 'orgId', value: 'org-1', enabled: true }],
    params: [{ id: 'q1', key: 'dryRun', value: 'false', enabled: true }],
    body: { mode: 'json', content: '{"item":"book"}' },
    assertions: [{ id: 'a1', enabled: true, type: 'status', expected: '201' }],
  });

  const okCase = createCaseFromEndpoint(baseEp, '正常下单', { id: 'case-ok' });
  const badEpDraft = {
    ...baseEp,
    body: { mode: 'json' as const, content: '{}' },
    assertions: [{ id: 'a2', enabled: true, type: 'status' as const, expected: '400' }],
    expectedResponseStatus: '400',
  };
  const badCase = createCaseFromEndpoint(badEpDraft, '缺少必填参数', { id: 'case-bad' });

  // Deep clone isolation
  okCase.params[0]!.value = 'mutated';
  assert.equal(baseEp.params[0]!.value, 'false', 'mutating case must not mutate base endpoint');

  // Upsert & delete
  let cases = upsertEndpointCase(baseEp.cases, okCase);
  cases = upsertEndpointCase(cases, badCase);
  assert.equal(cases.length, 2);
  const updatedOk = { ...okCase, name: '正常下单 v2' };
  cases = upsertEndpointCase(cases, updatedOk);
  assert.equal(cases.length, 2);
  assert.equal(cases[0]?.name, '正常下单 v2');

  // Materialization preserves base url/method/id while applying case overrides
  const materialized = materializeEndpointForCase({ ...baseEp, cases }, badCase);
  assert.equal(materialized.id, 'ep-orders');
  assert.equal(materialized.body.content, '{}');
  assert.equal(materialized.expectedResponseStatus, '400');

  // Collection runner expansion
  const plainEp = createEmptyEndpoint({
    id: 'ep-health',
    name: 'Health',
    method: 'GET',
    url: 'https://shop.test/health',
  });
  const targets = expandRunTargetsWithCases([{ ...baseEp, cases }, plainEp], true);
  assert.equal(targets.length, 3, '2 cases + 1 plain endpoint = 3 run targets');
  assert.equal(targets[0]?.caseId, 'case-ok');
  assert.equal(targets[1]?.caseId, 'case-bad');
  assert.equal(targets[2]?.caseId, undefined);

  // Delete case
  const afterDel = deleteEndpointCase(cases, 'case-ok');
  assert.equal(afterDel.length, 1);
  assert.equal(afterDel[0]?.id, 'case-bad');
});
