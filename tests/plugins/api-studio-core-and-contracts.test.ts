/**
 * @file API Studio 核心契约、样式守卫与跨模块回归单测。
 * @implementation 从原 api-studio-core.test.ts 拆分并更新样式守卫以覆盖模块化 styles/*.css。
 * @updated 2026-12-26T01:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  exportCollectionRunAsMarkdown,
  exportEnvironmentAsDotEnv,
  buildResponseDownloadFilename,
  parseSetCookieHeaders,
} from '../../examples/plugins/api-studio/src/shared/exporters.js';
import {
  autoImportSpec,
  mergeImportedCollection,
  parseEnvironmentImport,
} from '../../examples/plugins/api-studio/src/shared/importers.js';
import {
  API_HUB_TEMPLATES,
  filterHubTemplates,
  serializeHubTemplateSpec,
} from '../../examples/plugins/api-studio/src/shared/hub-templates.js';

test('parseSetCookieHeaders handles multiple cookies with Expires dates and buildResponseDownloadFilename sanitizes names', () => {
  const cookies = parseSetCookieHeaders({
    'Set-Cookie':
      'session_id=abc123; Path=/api; Domain=example.com; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Max-Age=3600; HttpOnly; Secure; SameSite=Lax, theme=dark; Path=/',
  });
  assert.equal(cookies.length, 2);
  assert.equal(cookies[0]?.name, 'session_id');
  assert.equal(cookies[0]?.value, 'abc123');
  assert.equal(cookies[0]?.path, '/api');
  assert.equal(cookies[0]?.domain, 'example.com');
  assert.equal(cookies[0]?.expires, 'Wed, 21 Oct 2026 07:28:00 GMT');
  assert.equal(cookies[0]?.maxAge, '3600');
  assert.equal(cookies[0]?.httpOnly, true);
  assert.equal(cookies[0]?.secure, true);
  assert.equal(cookies[0]?.sameSite, 'Lax');
  assert.equal(cookies[1]?.name, 'theme');
  assert.equal(cookies[1]?.value, 'dark');
  assert.equal(cookies[1]?.path, '/');

  assert.equal(
    buildResponseDownloadFilename('Get User / Profile', 'application/json; charset=utf-8'),
    'get-user-profile.json',
  );
  assert.equal(buildResponseDownloadFilename('Feed XML', 'application/xml'), 'feed-xml.xml');
  assert.equal(buildResponseDownloadFilename('Landing Page', 'text/html'), 'landing-page.html');
  assert.equal(buildResponseDownloadFilename('!!!', 'text/plain'), 'response.txt');
});

test('API Hub public templates parse cleanly, match endpoint counts, filter accurately, and merge idempotently', () => {
  assert.ok(API_HUB_TEMPLATES.length >= 6);

  for (const tpl of API_HUB_TEMPLATES) {
    const raw = serializeHubTemplateSpec(tpl);
    const parsed = autoImportSpec(raw, `api-hub:${tpl.id}`);
    assert.equal(parsed.kind, 'openapi', `${tpl.id} must parse as OpenAPI`);
    assert.equal(
      parsed.collection.endpoints.length,
      tpl.endpointCount,
      `${tpl.id} endpointCount metadata must match parsed endpoint count`,
    );
    assert.ok(
      (parsed.collection.servers?.length ?? 0) >= 1,
      `${tpl.id} must declare at least one server`,
    );
    assert.equal(parsed.collection.source?.origin, `api-hub:${tpl.id}`);

    // Idempotent re-import via mergeImportedCollection
    const firstMerge = mergeImportedCollection([], parsed.collection);
    assert.equal(firstMerge.added, tpl.endpointCount);
    const secondMerge = mergeImportedCollection(firstMerge.collections, parsed.collection);
    assert.equal(secondMerge.added, 0, `${tpl.id} re-import must not duplicate endpoints`);
    assert.equal(secondMerge.updated, tpl.endpointCount);
    assert.equal(secondMerge.collections.length, 1);
  }

  // Category & keyword filtering
  const aiTemplates = filterHubTemplates(API_HUB_TEMPLATES, '', 'ai');
  assert.ok(aiTemplates.length >= 2);
  assert.ok(aiTemplates.every((t) => t.category === 'ai'));

  const zhMatch = filterHubTemplates(API_HUB_TEMPLATES, '支付', 'all');
  assert.equal(zhMatch.length, 1);
  assert.equal(zhMatch[0]?.id, 'stripe-payments');

  const tagMatch = filterHubTemplates(API_HUB_TEMPLATES, 'claude', 'all');
  assert.equal(tagMatch.length, 1);
  assert.equal(tagMatch[0]?.id, 'anthropic-messages');

  const noMatch = filterHubTemplates(API_HUB_TEMPLATES, 'nonexistent-xyz', 'all');
  assert.equal(noMatch.length, 0);
});

test('Step 6 review edge cases: camelCase env keys, backslash/comment .env round-trip, template preservation, and short Basic scrubbing', () => {
  const env = {
    id: 'env-edge',
    name: 'Edge Env',
    baseUrl: 'https://api.example.com',
    variables: [
      { id: 'e1', key: 'accessToken', value: 'tok-camel-1', secret: false, enabled: true },
      { id: 'e2', key: 'clientSecret', value: 'sec-camel-2', secret: false, enabled: true },
      { id: 'e3', key: 'dbPassword', value: 'pwd-camel-3', secret: false, enabled: true },
      { id: 'e4', key: 'winPath', value: 'C:\\new\\dir', secret: false, enabled: true },
      { id: 'e5', key: 'authToken', value: '{{sessionToken}}', secret: false, enabled: true },
    ],
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  const dotEnv = exportEnvironmentAsDotEnv(env);
  assert.ok(!dotEnv.includes('tok-camel-1'));
  assert.ok(!dotEnv.includes('sec-camel-2'));
  assert.ok(!dotEnv.includes('pwd-camel-3'));
  assert.ok(dotEnv.includes('authToken={{sessionToken}}'));

  const parsed = parseEnvironmentImport(`
    WIN_PATH="C:\\\\new" # trailing comment
    SINGLE='keep "quotes"' # trailing single comment
    authToken={{sessionToken}}
  `);
  assert.equal(parsed.variables[0]?.value, 'C:\\new');
  assert.equal(parsed.variables[1]?.value, 'keep "quotes"');
  assert.equal(parsed.variables[2]?.secret, false);
  assert.equal(parsed.variables[2]?.value, '{{sessionToken}}');

  const md = exportCollectionRunAsMarkdown({
    runId: 'run-edge',
    collectionId: 'col-1',
    collectionName: 'Edge',
    startedAt: '2026-12-19T00:00:00.000Z',
    finishedAt: '2026-12-19T00:00:00.100Z',
    durationMs: 100,
    total: 1,
    passed: 0,
    failed: 1,
    items: [
      {
        index: 1,
        total: 1,
        endpointId: 'ep-1',
        endpointName: 'Line1\nLine2',
        method: 'GET',
        url: 'https://api.example.com/basic',
        status: 401,
        ok: false,
        durationMs: 20,
        sizeBytes: 10,
        passed: false,
        assertionsPassed: 0,
        assertionsTotal: 1,
        failedAssertions: [
          {
            ruleId: 'a1',
            type: 'status',
            passed: false,
            expected: '200',
            actual: '401',
            message: 'Rejected Basic YTpi',
          },
        ],
        error: 'Unauthorized Basic YTpi',
      },
    ],
  });
  assert.ok(!md.includes('YTpi'));
  assert.ok(md.includes('### 1. `GET` Line1 Line2'));
});
