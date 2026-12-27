/**
 * @file 针对 shared/redaction.ts 脱敏与 cURL 安全导出逻辑的单元测试。
 * @implementation 使用 Node 内置 test/assert 验证敏感头/查询参数/环境变量/请求体脱敏、URL 凭据清洗与 shell 安全引用。
 * @updated 2026-12-27T04:36:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REDACTED_VALUE,
  buildRedactedCurl,
  isSensitiveBodyKey,
  isSensitiveEnvKey,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  parseOutboundCookieHeader,
  redactBodyContent,
  redactHeadersRecord,
  redactKeyValueRows,
  redactSecretsInString,
  redactUrl,
  shellQuote,
} from './redaction.js';
import type { ApiEndpoint } from './types.js';

function makeEndpoint(overrides: Partial<ApiEndpoint> = {}): ApiEndpoint {
  return {
    id: 'ep-1',
    name: 'Test Endpoint',
    method: 'POST',
    url: 'https://api.example.com/v1/items?api_key=super-secret-123&page=2',
    params: [],
    pathParams: [],
    headers: [
      { id: 'h-1', key: 'Authorization', value: 'Bearer my-token-xyz', enabled: true },
      { id: 'h-2', key: 'Accept', value: 'application/json', enabled: true },
    ],
    body: {
      mode: 'json',
      content: JSON.stringify({
        username: 'alice',
        password: 'pw-value',
        nested: { token: 'abc' },
      }),
    },
    auth: { type: 'none' },
    extractions: [],
    assertions: [],
    updatedAt: '2026-12-27T00:00:00.000Z',
    ...overrides,
  };
}

test('shellQuote wraps strings safely and escapes embedded single quotes', () => {
  assert.equal(shellQuote('hello'), "'hello'");
  assert.equal(shellQuote("it's"), "'it'\\''s'");
  assert.equal(shellQuote('a$(rm -rf /)'), "'a$(rm -rf /)'");
});

test('sensitive name matchers classify headers, query keys, env keys, and body keys', () => {
  assert.equal(isSensitiveHeaderName('Authorization'), true);
  assert.equal(isSensitiveHeaderName('X-API-Key'), true);
  assert.equal(isSensitiveHeaderName('Cookie'), true);
  assert.equal(isSensitiveHeaderName('Content-Type'), false);

  assert.equal(isSensitiveQueryKey('api_key'), true);
  assert.equal(isSensitiveQueryKey('access_token'), true);
  assert.equal(isSensitiveQueryKey('page'), false);

  assert.equal(isSensitiveEnvKey('OPENAI_API_KEY'), true);
  assert.equal(isSensitiveEnvKey('AUTH_TOKEN'), true);
  assert.equal(isSensitiveEnvKey('BASE_URL'), false);

  assert.equal(isSensitiveBodyKey('password'), true);
  assert.equal(isSensitiveBodyKey('client_secret'), true);
  assert.equal(isSensitiveBodyKey('title'), false);
});

test('redactSecretsInString replaces longest secret values first and skips short values', () => {
  const out = redactSecretsInString('tok=abcd123456&short=abcd&tiny=xyz', [
    'xyz',
    'abcd',
    'abcd123456',
  ]);
  assert.equal(out, `tok=${REDACTED_VALUE}&short=${REDACTED_VALUE}&tiny=xyz`);
  assert.equal(redactSecretsInString('safe-text', ['']), 'safe-text');
});

test('redactUrl scrubs userinfo credentials, sensitive query params, and known secrets', () => {
  const raw = 'https://admin:s3cr3t@api.example.com/v1/data?api_key=k1&page=1&note=my-secret-val';
  const redacted = redactUrl(raw, ['my-secret-val']);
  assert.equal(redacted.includes('s3cr3t'), false);
  assert.equal(redacted.includes('k1'), false);
  assert.equal(redacted.includes('my-secret-val'), false);
  assert.equal(redacted.includes('page=1'), true);
  assert.equal(redacted.includes(REDACTED_VALUE), true);
});

test('redactHeadersRecord and redactKeyValueRows mask sensitive entries while preserving safe ones', () => {
  const headers = redactHeadersRecord(
    {
      Authorization: 'Bearer secret-jwt',
      'X-Custom-Note': 'contains-known-secret',
      Accept: 'application/json',
    },
    ['known-secret'],
  );
  assert.equal(headers.Authorization, REDACTED_VALUE);
  assert.equal(headers['X-Custom-Note'], `contains-${REDACTED_VALUE}`);
  assert.equal(headers.Accept, 'application/json');

  const rows = redactKeyValueRows(
    [
      { id: '1', key: 'token', value: 't-val', enabled: true },
      { id: '2', key: 'limit', value: '20', enabled: true },
    ],
    'query',
    [],
  );
  assert.equal(rows[0]?.value, REDACTED_VALUE);
  assert.equal(rows[1]?.value, '20');
});

test('redactBodyContent masks nested JSON secrets and leaves non-sensitive keys intact', () => {
  const body = JSON.stringify({
    name: 'alice',
    password: 'secret-password',
    nested: { accessToken: 'nested-tok', role: 'admin' },
  });
  const redacted = JSON.parse(redactBodyContent(body, 'application/json', [])) as {
    name: string;
    password: string;
    nested: { accessToken: string; role: string };
  };
  assert.equal(redacted.name, 'alice');
  assert.equal(redacted.password, REDACTED_VALUE);
  assert.equal(redacted.nested.accessToken, REDACTED_VALUE);
  assert.equal(redacted.nested.role, 'admin');
});

test('buildRedactedCurl omits raw secrets from URL, headers, and JSON body', () => {
  const ep = makeEndpoint();
  const curl = buildRedactedCurl(ep, ep.url, ['my-token-xyz', 'super-secret-123', 'pw-value']);
  assert.equal(curl.startsWith('curl '), true);
  assert.equal(curl.includes('my-token-xyz'), false);
  assert.equal(curl.includes('super-secret-123'), false);
  assert.equal(curl.includes('pw-value'), false);
  assert.equal(curl.includes('application/json'), true);
  assert.equal(curl.includes(REDACTED_VALUE), true);
});

test('parseOutboundCookieHeader parses cookie pairs and masks all cookie values', () => {
  const cookies = parseOutboundCookieHeader('session_id=abc123; theme=dark');
  assert.equal(cookies.length, 2);
  assert.equal(cookies[0]?.name, 'session_id');
  assert.equal(cookies[0]?.value, REDACTED_VALUE);
  assert.equal(cookies[1]?.name, 'theme');
  assert.equal(cookies[1]?.value, REDACTED_VALUE);
  assert.deepEqual(parseOutboundCookieHeader(undefined), []);
});
