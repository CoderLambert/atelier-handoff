/**
 * @file 针对 SSRF 安全校验与 worker/http/response-codec.ts 纯函数的单元测试。
 * @implementation 覆盖 IP/URL/WebSocket SSRF 防御、二进制类型识别、Content-Disposition 解析、流式截断读取、响应 Schema 匹配与跨源敏感头剥离。
 * @updated 2026-12-27T04:36:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isBlockedIpAddress,
  validateRequestUrlSafety,
  validateWebSocketUrlSafety,
} from '../shared/ssrf.js';
import type { ApiEndpoint } from '../shared/types.js';
import {
  getManualCookieHeaderKey,
  isBinaryContentType,
  parseContentDispositionFileName,
  readBodyCapped,
  resolveTargetResponseSchema,
  stripSensitiveHeadersForCrossOrigin,
} from './http/response-codec.js';

function makeEndpoint(overrides: Partial<ApiEndpoint> = {}): ApiEndpoint {
  return {
    id: 'ep-1',
    name: 'Test',
    method: 'GET',
    url: 'https://api.example.com/data',
    params: [],
    pathParams: [],
    headers: [],
    body: { mode: 'none', content: '' },
    auth: { type: 'none' },
    extractions: [],
    assertions: [],
    updatedAt: '2026-12-27T00:00:00.000Z',
    ...overrides,
  };
}

test('SSRF guards block cloud metadata IPs and invalid schemes while allowing normal HTTP/WS URLs', () => {
  assert.equal(isBlockedIpAddress('169.254.169.254'), true);
  assert.equal(isBlockedIpAddress('169.254.170.2'), true);
  assert.equal(isBlockedIpAddress('93.184.216.34'), false);

  assert.equal(
    validateRequestUrlSafety('http://169.254.169.254/latest/meta-data/', {
      blockCloudMetadata: true,
    }).allowed,
    false,
  );
  assert.equal(
    validateRequestUrlSafety('file:///etc/passwd', { blockCloudMetadata: true }).allowed,
    false,
  );
  assert.equal(
    validateRequestUrlSafety('https://api.example.com/v1/users', { blockCloudMetadata: true })
      .allowed,
    true,
  );

  assert.equal(
    validateWebSocketUrlSafety('ws://169.254.169.254/ws', { blockCloudMetadata: true }).allowed,
    false,
  );
  assert.equal(
    validateWebSocketUrlSafety('http://api.example.com/ws', { blockCloudMetadata: true }).allowed,
    false,
  );
  assert.equal(
    validateWebSocketUrlSafety('wss://api.example.com/ws', { blockCloudMetadata: true }).allowed,
    true,
  );
});

test('isBinaryContentType identifies binary MIME types while keeping SVG and text non-binary', () => {
  assert.equal(isBinaryContentType('application/pdf'), true);
  assert.equal(isBinaryContentType('image/png'), true);
  assert.equal(isBinaryContentType('application/octet-stream'), true);
  assert.equal(isBinaryContentType('image/svg+xml'), false);
  assert.equal(isBinaryContentType('application/json; charset=utf-8'), false);
  assert.equal(isBinaryContentType('application/custom', 'attachment; filename="a.bin"'), true);
  assert.equal(isBinaryContentType('text/csv', 'attachment; filename="a.csv"'), false);
});

test('parseContentDispositionFileName handles RFC 5987 UTF-8, quoted, and plain filenames', () => {
  assert.equal(
    parseContentDispositionFileName("attachment; filename*=UTF-8''report%202026.pdf"),
    'report 2026.pdf',
  );
  assert.equal(
    parseContentDispositionFileName('attachment; filename="../secret.txt"'),
    '.._secret.txt',
  );
  assert.equal(parseContentDispositionFileName('attachment; filename=data.csv'), 'data.csv');
  assert.equal(parseContentDispositionFileName(''), undefined);
});

test('readBodyCapped truncates oversized streamed responses accurately', async () => {
  const payload = '0123456789ABCDEF';
  const res = new Response(payload, { status: 200 });
  const capped = await readBodyCapped(res, 6, false);
  assert.equal(capped.text, '012345');
  assert.equal(capped.bytes.length, 6);
  assert.equal(capped.truncated, true);
  assert.ok(capped.sizeBytes >= 6);

  const small = await readBodyCapped(new Response('ok', { status: 200 }), 100, false);
  assert.equal(small.text, 'ok');
  assert.equal(small.truncated, false);
  assert.equal(small.sizeBytes, 2);
});

test('resolveTargetResponseSchema prefers expected status, then actual status, then default', () => {
  const s200 = { type: 'object', properties: { ok: { type: 'boolean' } } };
  const s404 = { type: 'object', properties: { error: { type: 'string' } } };
  const sDef = { type: 'object', properties: { msg: { type: 'string' } } };

  const ep = makeEndpoint({
    expectedResponseStatus: '200',
    docMeta: {
      responses: [
        { statusCode: '200', description: 'OK', contentType: 'application/json', schema: s200 },
        {
          statusCode: '404',
          description: 'Not Found',
          contentType: 'application/json',
          schema: s404,
        },
        {
          statusCode: 'default',
          description: 'Default',
          contentType: 'application/json',
          schema: sDef,
        },
      ],
    },
  });

  assert.equal(resolveTargetResponseSchema(ep, 404)?.statusCode, '200');
  const autoEp = { ...ep, expectedResponseStatus: 'auto' };
  assert.equal(resolveTargetResponseSchema(autoEp, 404)?.statusCode, '404');
  assert.equal(resolveTargetResponseSchema(autoEp, 503)?.statusCode, 'default');
});

test('stripSensitiveHeadersForCrossOrigin removes auth/cookie/custom API key headers', () => {
  const stripped = stripSensitiveHeadersForCrossOrigin(
    {
      Authorization: 'Bearer secret',
      Cookie: 'sid=1',
      'X-My-Key': 'k-val',
      Accept: 'application/json',
    },
    'x-my-key',
  );
  assert.deepEqual(stripped, { Accept: 'application/json' });
  assert.equal(getManualCookieHeaderKey({ 'Content-Type': 'text/plain', cookie: 'a=1' }), 'cookie');
});
