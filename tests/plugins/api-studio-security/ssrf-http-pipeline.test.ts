/**
 * @file API Studio SSRF 防护、DNS 重绑定、Cookie Jar 与 Pre-Request 流水线安全单测。
 * @implementation 从原 api-studio-ssrf-and-security.test.ts 按主题拆分，覆盖云元数据/IPv6/DNS 重绑定拦截、远端规范拉取、Cookie 隔离与 Pre-Request 安全加固。
 * @updated 2027-01-02T06:52:00+00:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDefined } from './helpers.js';
import {
  applySetCookiesToJar,
  domainMatchesCookie,
  matchCookiesForUrl,
  parseSetCookiesForUrl,
  pathMatchesCookie,
  sanitizeCookieJarEntries,
} from '../../../examples/plugins/api-studio/src/shared/cookie-jar.js';
import { inferJsonSchemaFromValue } from '../../../examples/plugins/api-studio/src/shared/schema-engine.js';
import {
  exportCollectionAsOpenApiJson,
  exportCollectionAsPostmanJson,
} from '../../../examples/plugins/api-studio/src/shared/exporters.js';
import {
  isBlockedIpAddress,
  validateRequestUrlSafety,
} from '../../../examples/plugins/api-studio/src/shared/ssrf.js';
import { applyPathParamsToUrl } from '../../../examples/plugins/api-studio/src/shared/template.js';
import {
  createEmptyEndpoint,
  type ApiEnvironment,
} from '../../../examples/plugins/api-studio/src/shared/types.js';
import {
  executeHttpRequest,
  fetchRemoteSpecSafely,
} from '../../../examples/plugins/api-studio/src/worker/http-executor.js';

test('SSRF guard blocks cloud metadata endpoints while allowing localhost/127.0.0.1', () => {
  assert.equal(validateRequestUrlSafety('http://169.254.169.254/latest/meta-data/').allowed, false);
  assert.equal(
    validateRequestUrlSafety('http://metadata.google.internal/computeMetadata/v1/').allowed,
    false,
  );
  assert.equal(validateRequestUrlSafety('http://[fd00:ec2::254]/latest/meta-data/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://100.100.100.200/latest/meta-data/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://2852039166/latest/meta-data/').allowed, false);
  assert.equal(validateRequestUrlSafety('file:///etc/passwd').allowed, false);

  assert.equal(validateRequestUrlSafety('http://localhost:3000/api/health').allowed, true);
  assert.equal(validateRequestUrlSafety('http://127.0.0.1:8080/v1/users').allowed, true);
  assert.equal(validateRequestUrlSafety('https://api.github.com/repos').allowed, true);
});

test('SSRF guard blocks IPv4-mapped IPv6, fe80::/10 link-local, DNS rebinding IPs, and 3xx redirects to cloud metadata', async () => {
  // Lexical IPv6 variants
  assert.equal(validateRequestUrlSafety('http://[::ffff:169.254.1.1]/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://[::ffff:a9fe:101]/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://[fe81::1]/').allowed, false);
  assert.equal(isBlockedIpAddress('169.254.169.254'), true);
  assert.equal(isBlockedIpAddress('127.0.0.1'), false);

  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  // DNS resolution SSRF check
  const dnsRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({ method: 'GET', url: 'https://evil-rebind.example.test/meta' }),
    environment: null,
    secrets: noopSecrets,
    blockCloudMetadata: true,
    dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
    fetchImpl: async () => new Response('should-not-run'),
  });
  assert.equal(dnsRes.response.status, null);
  assert.match(dnsRes.response.error ?? '', /Blocked SSRF/i);

  // 3xx redirect to cloud metadata is blocked
  const redirectBlocked = await executeHttpRequest({
    endpoint: createEmptyEndpoint({ method: 'GET', url: 'http://127.0.0.1:9999/start' }),
    environment: null,
    secrets: noopSecrets,
    blockCloudMetadata: true,
    fetchImpl: async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
      }),
  });
  assert.equal(redirectBlocked.response.status, null);
  assert.match(redirectBlocked.response.error ?? '', /Blocked SSRF/i);

  // Cross-origin benign redirect strips Authorization header
  let forwardedAuth: string | null = 'initial';
  const crossOriginRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      method: 'GET',
      url: 'http://127.0.0.1:9999/hop',
      auth: { type: 'bearer', token: 'super-secret-bearer-token' },
    }),
    environment: null,
    secrets: noopSecrets,
    blockCloudMetadata: true,
    fetchImpl: async (url, init) => {
      if (String(url).includes('9999')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'http://127.0.0.1:9998/final' },
        });
      }
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      forwardedAuth = hdrs.Authorization ?? hdrs.authorization ?? null;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(crossOriginRes.response.status, 200);
  assert.equal(forwardedAuth, null);
});

test('fetchRemoteSpecSafely enforces SSRF, DNS rebinding, redirect, size limit, and URL redaction', async () => {
  const sampleSpec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Remote Petstore', version: '1.0.0' },
    paths: {
      '/pets': {
        get: {
          summary: 'List Pets',
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  });

  // 1. Valid 200 fetch
  const ok = await fetchRemoteSpecSafely({
    url: 'https://specs.example.com/openapi.json',
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () =>
      new Response(sampleSpec, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(ok.finalUrl, 'https://specs.example.com/openapi.json');
  assert.equal(ok.text, sampleSpec);

  // 2. Direct cloud metadata & IPv4-mapped IPv6 blocked before network call
  let fetchCalled = false;
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'http://169.254.169.254/latest/meta-data/',
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('{}');
        },
      }),
    /Blocked SSRF/i,
  );
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'http://[::ffff:169.254.169.254]/spec.json',
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('{}');
        },
      }),
    /Blocked SSRF/i,
  );
  assert.equal(fetchCalled, false);

  // 3. DNS rebinding to link-local metadata IP blocked
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://rebind.example.test/openapi.json',
        dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('{}');
        },
      }),
    /Blocked SSRF/i,
  );
  assert.equal(fetchCalled, false);

  // 4. 3xx redirect to cloud metadata IP blocked on hop re-validation
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/redirect',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
          }),
      }),
    /Blocked SSRF/i,
  );

  // 5. Response exceeding maxBytes is rejected rather than truncated
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/huge.json',
        maxBytes: 1024,
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => new Response('x'.repeat(2048), { status: 200 }),
      }),
    /1 KB size safety limit/i,
  );

  // 6. Non-2xx error redacts credentials and query tokens in URL
  await assert.rejects(
    async () => {
      await fetchRemoteSpecSafely({
        url: 'https://alice:super-pass-99@specs.example.com/v1.json?api_key=secret-key-88',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () =>
          new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }),
      });
    },
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      assert.match(msg, /HTTP 401/i);
      assert.equal(msg.includes('super-pass-99'), false, 'error must not leak URL password');
      assert.equal(msg.includes('secret-key-88'), false, 'error must not leak query api_key');
      return true;
    },
  );
});

test('Step 5 review edge cases: finalUrl/#fragment redaction, redirect cap, empty body, timeout, deep JSON truncation, raw body, and bare token scrubbing', async () => {
  // 1. fetchRemoteSpecSafely returns redacted finalUrl (including #fragment secrets) directly
  const okRedacted = await fetchRemoteSpecSafely({
    url: 'https://user:pass-99@specs.example.com/v1.json?api_key=qsec-1#access_token=fragsec-2',
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => new Response('{"openapi":"3.0.3"}', { status: 200 }),
  });
  assert.equal(okRedacted.finalUrl.includes('pass-99'), false);
  assert.equal(okRedacted.finalUrl.includes('qsec-1'), false);
  assert.equal(okRedacted.finalUrl.includes('fragsec-2'), false);

  // 2. Redirect hop cap (> MAX_SSRF_REDIRECTS) rejected & response bodies cancelled
  let hops = 0;
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/loop',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => {
          hops += 1;
          return new Response(null, {
            status: 302,
            headers: { Location: `https://specs.example.com/hop-${hops}` },
          });
        },
      }),
    /Too many redirects/i,
  );

  // 3. Empty remote body rejected
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/empty.json',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => new Response('   ', { status: 200 }),
      }),
    /empty body/i,
  );

  // 4. AbortError timeout surfaces friendly timeout error
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/slow.json',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => {
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        },
      }),
    /timed out/i,
  );

  // 5. DNS error fails closed for fetchRemoteSpecSafely
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://unresolved.example.test/spec.json',
        dnsLookup: async () => {
          throw new Error('ENOTFOUND');
        },
        fetchImpl: async () => new Response('{}'),
      }),
    /Blocked SSRF check: DNS resolution failed/i,
  );

  // 6. Export edge cases: {{template}} inside JSON/form body secret keys, deep JSON nesting (>8), raw body, bare Bearer token in description, #fragment in server URL
  let deepObj: Record<string, unknown> = { secret: 'deep-nested-secret-999' };
  for (let i = 0; i < 10; i += 1) {
    deepObj = { nested: deepObj };
  }
  const edgeCol = {
    id: 'col-edge',
    name: 'Edge API',
    description: 'Uses bare-tok-777 in docs',
    servers: [{ url: 'https://api.example.com/v1#access_token=srv-frag-888' }],
    folders: [],
    endpoints: [
      createEmptyEndpoint({
        id: 'ep-edge-1',
        name: 'Template & Deep Body',
        method: 'POST',
        url: 'https://api.example.com/v1/edge',
        description: 'Echoes bare-tok-777',
        headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer bare-tok-777', enabled: true }],
        body: {
          mode: 'json',
          content: JSON.stringify({
            client_secret: '{{clientSecret}}',
            deep: deepObj,
          }),
          formRows: [],
        },
      }),
      createEmptyEndpoint({
        id: 'ep-edge-2',
        name: 'Form Template & Raw',
        method: 'POST',
        url: 'https://api.example.com/v1/form',
        body: {
          mode: 'form-urlencoded',
          content: '',
          formRows: [{ id: 'f1', key: 'client_secret', value: '{{formSecret}}', enabled: true }],
        },
      }),
      createEmptyEndpoint({
        id: 'ep-edge-3',
        name: 'Raw Payload',
        method: 'POST',
        url: 'https://api.example.com/v1/raw',
        body: {
          mode: 'raw',
          content: 'raw-payload-hello',
          formRows: [],
        },
      }),
    ],
    source: { kind: 'manual' as const },
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  const openApiOut = exportCollectionAsOpenApiJson(edgeCol);
  const postmanOut = exportCollectionAsPostmanJson(edgeCol);

  for (const [label, out] of [
    ['OpenAPI', openApiOut],
    ['Postman', postmanOut],
  ] as const) {
    assert.equal(
      out.includes('deep-nested-secret-999'),
      false,
      `${label} leaked deep nested secret`,
    );
    assert.equal(out.includes('bare-tok-777'), false, `${label} leaked bare Bearer token`);
    assert.equal(out.includes('srv-frag-888'), false, `${label} leaked server #fragment secret`);
    assert.ok(out.includes('{{clientSecret}}'), `${label} must preserve JSON {{template}} secret`);
    assert.ok(
      out.includes('{{formSecret}}'),
      `${label} must preserve formRows {{template}} secret`,
    );
  }
  assert.ok(
    postmanOut.includes('raw-payload-hello'),
    'Postman export must include body.mode === "raw"',
  );
});

test('Sprint 2 (P2-02): Cookie Jar domain/path/Secure/expiry matching, Set-Cookie ingestion & redaction', async () => {
  assert.equal(domainMatchesCookie('example.com', 'api.example.com', false), true);
  assert.equal(domainMatchesCookie('example.com', 'notexample.com', false), false);
  assert.equal(domainMatchesCookie('example.com', 'api.example.com', true), false);
  assert.equal(domainMatchesCookie('127.0.0.1', '127.0.0.1', false), true);
  assert.equal(pathMatchesCookie('/api', '/api/v1/users'), true);
  assert.equal(pathMatchesCookie('/api', '/apiv2/users'), false);

  const now = Date.parse('2026-06-01T00:00:00Z');
  const parsed = parseSetCookiesForUrl(
    [
      'sid=secret-session-xyz; Domain=example.com; Path=/api; HttpOnly; Secure; Expires=Wed, 21 Oct 2035 07:28:00 GMT',
      'evil=hijack; Domain=other.com; Path=/',
      'temp=old; Path=/; Max-Age=0',
    ],
    'https://api.example.com/api/login',
    now,
  );
  assert.equal(parsed.length, 2, 'cross-domain cookie must be rejected');
  assert.equal(requireDefined(parsed[0]).entry.name, 'sid');
  assert.equal(requireDefined(parsed[0]).entry.secure, true);
  assert.equal(requireDefined(parsed[0]).deleted, false);
  assert.equal(requireDefined(parsed[1]).entry.name, 'temp');
  assert.equal(requireDefined(parsed[1]).deleted, true);

  const jar = applySetCookiesToJar([], parsed, now);
  assert.equal(jar.length, 1);
  assert.equal(matchCookiesForUrl(jar, 'https://api.example.com/api/me', now).length, 1);
  assert.equal(matchCookiesForUrl(jar, 'http://api.example.com/api/me', now).length, 0);
  assert.equal(matchCookiesForUrl(jar, 'https://api.example.com/other', now).length, 0);

  const seenCookies: string[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    seenCookies.push(hdrs.Cookie ?? hdrs.cookie ?? '');
    if (url.endsWith('/login')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'set-cookie': 'session_tok=super-secret-cookie-999; Path=/; HttpOnly',
        },
      });
    }
    return new Response(JSON.stringify({ user: 'alice' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  const loginRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({ name: 'Login', method: 'POST', url: 'https://app.test/login' }),
    environment: null,
    secrets: noopSecrets,
    cookieJar: [],
    fetchImpl: mockFetch,
  });
  assert.equal(loginRes.updatedCookieJar?.length, 1);
  assert.equal(loginRes.updatedCookieJar?.[0]?.name, 'session_tok');

  const profileRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'Profile',
      method: 'GET',
      url: 'https://app.test/me',
      cookies: [{ id: 'c1', key: 'theme', value: 'dark-secret-val', enabled: true }],
    }),
    environment: null,
    secrets: noopSecrets,
    cookieJar: loginRes.updatedCookieJar,
    fetchImpl: mockFetch,
  });
  assert.match(seenCookies[1] ?? '', /session_tok=super-secret-cookie-999/);
  assert.match(seenCookies[1] ?? '', /theme=dark-secret-val/);
  const serializedActual = JSON.stringify(profileRes.response.actualRequest);
  assert.doesNotMatch(serializedActual, /super-secret-cookie-999/);
  assert.doesNotMatch(serializedActual, /dark-secret-val/);
  assert.doesNotMatch(profileRes.response.redactedCurl ?? '', /super-secret-cookie-999/);
  assert.equal(
    profileRes.response.actualRequest?.cookies.every((c) => c.value === '***REDACTED***'),
    true,
  );
});

test('Sprint 2 (P2-03): Pre-Request pipeline (setVar, wait, runEndpoint) enforces cycle guard & secret scrubbing', async () => {
  const vault = new Map<string, string>();
  const env: ApiEnvironment = {
    id: 'env-pre',
    name: 'PreEnv',
    baseUrl: 'https://pre.test',
    variables: [],
    updatedAt: new Date().toISOString(),
  };
  const secrets = {
    async getEnvSecret(envId: string, key: string) {
      return vault.get(`${envId}:${key}`) ?? null;
    },
    async setEnvSecret(envId: string, key: string, val: string) {
      vault.set(`${envId}:${key}`, val);
    },
  };

  const loginEp = createEmptyEndpoint({
    id: 'ep-login',
    name: 'Auth Login',
    method: 'POST',
    url: 'https://pre.test/auth/login',
    preProcessors: [{ id: 'nested', enabled: true, type: 'runEndpoint', endpointId: 'ep-main' }],
    extractions: [
      {
        id: 'ext-1',
        enabled: true,
        source: 'jsonpath',
        expression: '$.token',
        targetVar: 'authToken',
        secret: true,
      },
    ],
  });

  const mainEp = createEmptyEndpoint({
    id: 'ep-main',
    name: 'Fetch Data',
    method: 'GET',
    url: 'https://pre.test/data?trace={{traceId}}',
    auth: { type: 'bearer', token: '{{authToken}}' },
    preProcessors: [
      {
        id: 'p1',
        enabled: true,
        type: 'setVar',
        targetVar: 'traceId',
        value: 'tr-101',
        secret: false,
      },
      {
        id: 'p2',
        enabled: true,
        type: 'setVar',
        targetVar: 'apiKeySecret',
        value: 'sk-pre-secret-777',
        secret: true,
      },
      { id: 'p3', enabled: true, type: 'wait', delayMs: 5 },
      { id: 'p4', enabled: true, type: 'runEndpoint', endpointId: 'ep-login' },
      { id: 'p5', enabled: true, type: 'runEndpoint', endpointId: 'ep-main' },
    ],
  });

  let seenAuth = '';
  let seenUrl = '';
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    if (url.endsWith('/auth/login')) {
      return new Response(JSON.stringify({ token: 'jwt-live-secret-token-888' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    seenAuth = hdrs.Authorization ?? '';
    seenUrl = url;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const res = await executeHttpRequest({
    endpoint: mainEp,
    environment: env,
    secrets,
    resolveEndpointById: (id) => (id === 'ep-login' ? loginEp : id === 'ep-main' ? mainEp : null),
    fetchImpl: mockFetch,
  });

  assert.equal(seenAuth, 'Bearer jwt-live-secret-token-888');
  assert.match(seenUrl, /trace=tr-101/);
  assert.equal(res.response.preProcessorResults?.length, 5);
  assert.equal(
    res.response.preProcessorResults?.[4]?.ok,
    false,
    'self-referential runEndpoint must fail',
  );
  const logJson = JSON.stringify(res.response.preProcessorResults);
  assert.doesNotMatch(logJson, /sk-pre-secret-777/);
  assert.doesNotMatch(logJson, /jwt-live-secret-token-888/);
  assert.doesNotMatch(JSON.stringify(res.response.actualRequest), /jwt-live-secret-token-888/);
});

test('Sprint 2 Review Hardening: setVar secret downgrade prevention, encodePath injection/traversal, __proto__ safety, redirect cookies, blocked pre-op preservation & jar sanitization', async () => {
  // 1. Pre-request setVar cannot downgrade a referenced secret or sensitive var name into non-secret storage
  const vaultSecrets = new Map<string, string>([['env-sec:apiToken', 'sk-super-secret-9999']]);
  const nonSecretWrites: Array<{ key: string; value: string }> = [];
  const secEnv: ApiEnvironment = {
    id: 'env-sec',
    name: 'Prod',
    baseUrl: 'https://sec.test',
    variables: [{ id: 'v1', key: 'apiToken', value: '', enabled: true, secret: true }],
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
  const secretResolver = {
    async getEnvSecret(envId: string, key: string) {
      return vaultSecrets.get(`${envId}:${key}`) ?? null;
    },
    async setEnvSecret(envId: string, key: string, value: string) {
      vaultSecrets.set(`${envId}:${key}`, value);
    },
  };
  const noopFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

  const downgradeRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'SecretGuard',
      method: 'GET',
      url: 'https://sec.test/check',
      preProcessors: [
        {
          id: 's1',
          enabled: true,
          type: 'setVar',
          targetVar: 'copiedVal',
          value: 'prefix-{{apiToken}}',
          secret: false,
        },
        {
          id: 's2',
          enabled: true,
          type: 'setVar',
          targetVar: 'authToken',
          value: 'tok-inline-1234',
          secret: false,
        },
      ],
    }),
    environment: secEnv,
    secrets: secretResolver,
    fetchImpl: noopFetch,
    onNonSecretExtracted: (_envId, key, value) => {
      nonSecretWrites.push({ key, value });
    },
  });
  assert.equal(
    nonSecretWrites.length,
    0,
    'secret-derived or sensitive-named setVar must never write to non-secret store',
  );
  assert.equal(downgradeRes.extractedNonSecrets.length, 0);
  assert.ok(downgradeRes.extractedSecrets.includes('copiedVal'));
  assert.ok(downgradeRes.extractedSecrets.includes('authToken'));
  assert.equal(vaultSecrets.get('env-sec:copiedVal'), 'prefix-sk-super-secret-9999');
  assert.doesNotMatch(
    JSON.stringify(downgradeRes.response.preProcessorResults),
    /sk-super-secret-9999|tok-inline-1234/,
  );

  // 2. encodePath: false still escapes ?, #, CR/LF, backslash, and .. traversal segments
  const injectedUrl = applyPathParamsToUrl(
    'https://files.test/v1/{filePath}/info',
    [{ id: 'p1', key: 'filePath', value: '../../etc/passwd?admin=1#frag', enabled: true }],
    (v) => v,
    false,
  );
  assert.equal(injectedUrl, 'https://files.test/v1/etc/passwd%3Fadmin=1%23frag/info');
  const parsedInjected = new URL(injectedUrl);
  assert.equal(parsedInjected.search, '', 'encodePath: false must not allow query injection');
  assert.equal(parsedInjected.hash, '', 'encodePath: false must not allow fragment injection');
  assert.ok(
    parsedInjected.pathname.startsWith('/v1/'),
    'encodePath: false must prevent .. path traversal',
  );

  // 3. inferJsonSchemaFromValue __proto__ safety
  const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"id":123}');
  const protoSchema = inferJsonSchemaFromValue(protoPayload);
  const protoProps = protoSchema.properties as Record<string, unknown>;
  assert.equal(
    Object.getPrototypeOf(protoProps),
    Object.prototype,
    'properties prototype must not be mutated',
  );
  assert.equal(Object.prototype.hasOwnProperty.call(protoProps, '__proto__'), true);
  assert.equal((protoProps as Record<string, Record<string, unknown>>).id?.type, 'integer');

  // 4. Same-origin 3xx redirect preserves manual + endpoint cookies; cross-origin strips them
  const seenCookieHeaders: Array<{ url: string; cookie: string | null }> = [];
  const redirectFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const hdrs = new Headers(init?.headers);
    seenCookieHeaders.push({ url, cookie: hdrs.get('cookie') });
    if (url === 'https://origin-a.test/start') {
      return new Response('', {
        status: 302,
        headers: {
          location: 'https://origin-a.test/hop2',
          'set-cookie': 'jar_sid=from_hop1; Path=/',
        },
      });
    }
    if (url === 'https://origin-a.test/hop2') {
      return new Response('', {
        status: 302,
        headers: { location: 'https://origin-b.test/final' },
      });
    }
    return new Response(JSON.stringify({ done: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'RedirectCookies',
      method: 'GET',
      url: 'https://origin-a.test/start',
      headers: [{ id: 'h1', key: 'Cookie', value: 'manual_ck=man1', enabled: true }],
      cookies: [{ id: 'c1', key: 'ep_ck', value: 'ep1', enabled: true }],
      settings: { followRedirects: true, useCookieJar: true },
    }),
    environment: null,
    secrets: {
      async getEnvSecret() {
        return null;
      },
      async setEnvSecret() {},
    },
    cookieJar: [
      {
        id: 'origin-b.test|/|_b',
        domain: 'origin-b.test',
        path: '/',
        name: 'b_only',
        value: 'bval',
        secure: false,
        httpOnly: false,
        enabled: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    blockCloudMetadata: false,
    fetchImpl: redirectFetch,
  });
  const hop2Cookie =
    seenCookieHeaders.find((x) => x.url === 'https://origin-a.test/hop2')?.cookie ?? '';
  assert.ok(hop2Cookie.includes('jar_sid=from_hop1'), 'same-origin hop must include jar cookie');
  assert.ok(
    hop2Cookie.includes('manual_ck=man1'),
    'same-origin hop must preserve manual Cookie header',
  );
  assert.ok(hop2Cookie.includes('ep_ck=ep1'), 'same-origin hop must preserve per-endpoint cookie');

  const finalCookie =
    seenCookieHeaders.find((x) => x.url === 'https://origin-b.test/final')?.cookie ?? '';
  assert.equal(
    finalCookie,
    'b_only=bval',
    'cross-origin hop must strip origin-a manual/endpoint cookies and send only origin-b jar cookies',
  );

  // 5. makeBlockedResult retains preProcessorResults & updatedCookieJar
  const blockedRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'BlockedAfterPre',
      method: 'GET',
      url: 'http://169.254.169.254/latest/meta-data/',
      preProcessors: [
        {
          id: 'pre1',
          enabled: true,
          type: 'setVar',
          targetVar: 'traceTag',
          value: 'ok-1',
          secret: false,
        },
      ],
    }),
    environment: secEnv,
    secrets: secretResolver,
    blockCloudMetadata: true,
    fetchImpl: noopFetch,
  });
  assert.equal(blockedRes.response.status, null);
  assert.equal(blockedRes.response.preProcessorResults?.length, 1);
  assert.equal(blockedRes.response.preProcessorResults?.[0]?.ok, true);
  assert.ok(Array.isArray(blockedRes.updatedCookieJar));

  // 6. sanitizeCookieJarEntries validates, prunes expired, deduplicates, and caps at 500
  const rawEntries: unknown[] = [
    null,
    'bad',
    { domain: '', name: 'x', value: '1' },
    { domain: 'api.test', name: 'expired', value: 'old', expires: '2000-01-01T00:00:00.000Z' },
  ];
  for (let i = 0; i < 520; i += 1) {
    rawEntries.push({
      domain: 'api.test',
      path: '/',
      name: `ck_${i}`,
      value: `v_${i}`,
      enabled: true,
      updatedAt: new Date(1_700_000_000_000 + i * 1000).toISOString(),
    });
  }
  const sanitized = sanitizeCookieJarEntries(rawEntries);
  assert.equal(sanitized.length, 500, 'sanitizeCookieJarEntries must enforce 500-entry cap');
  assert.equal(
    sanitized.some((c) => c.name === 'expired'),
    false,
    'expired entries must be pruned',
  );
});

test('Hardening Pass: executeHttpRequest fails closed on DNS error and isolates cookies across 2-hop cross-origin redirects', async () => {
  const ep = createEmptyEndpoint({
    id: 'ep-dns-fail',
    name: 'DNS Fail',
    method: 'GET',
    url: 'https://unresolved.example.test/api',
  });
  const dnsFailRes = await executeHttpRequest({
    endpoint: ep,
    environment: null,
    secrets: { getEnvSecret: async () => null, setEnvSecret: async () => {} },
    blockCloudMetadata: true,
    dnsLookup: async () => {
      throw new Error('ENOTFOUND');
    },
    fetchImpl: async () => {
      throw new Error('fetch should not be called when DNS fails closed');
    },
  });
  assert.equal(dnsFailRes.response.ok, false);
  assert.match(dnsFailRes.response.error ?? '', /DNS|Blocked/i);

  // 2-hop cross-origin redirect: origin-a.test -> origin-b.test/step1 -> origin-b.test/step2
  const seenRequests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const redirectEp = createEmptyEndpoint({
    id: 'ep-2hop',
    name: '2-Hop Redirect',
    method: 'POST',
    url: 'https://origin-a.test/start',
    headers: [{ id: 'h1', key: 'Cookie', value: 'manual_a=secret-a', enabled: true }],
    cookies: [{ id: 'c1', key: 'ep_a', value: 'ep-secret-a', enabled: true }],
    body: { mode: 'json', content: '{"hello":"world"}' },
  });
  const redirectRes = await executeHttpRequest({
    endpoint: redirectEp,
    environment: null,
    secrets: { getEnvSecret: async () => null, setEnvSecret: async () => {} },
    blockCloudMetadata: true,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async (url, init) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      seenRequests.push({
        url: String(url),
        method: String(init?.method ?? 'GET'),
        headers: { ...hdrs },
      });
      if (String(url).includes('origin-a.test/start')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://origin-b.test/step1' },
        });
      }
      if (String(url).includes('origin-b.test/step1')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://origin-b.test/step2' },
        });
      }
      return new Response('{"ok":true}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  assert.equal(redirectRes.response.status, 200);
  assert.equal(seenRequests.length, 3);
  assert.ok((seenRequests[0]?.headers.Cookie ?? '').includes('ep_a=ep-secret-a'));
  assert.ok(
    !(seenRequests[1]?.headers.Cookie ?? '').includes('ep_a'),
    'hop 1 cross-origin must drop origin-a cookies',
  );
  assert.ok(
    !(seenRequests[2]?.headers.Cookie ?? '').includes('ep_a'),
    'hop 2 on origin-b must NOT re-attach origin-a cookies',
  );
  assert.ok(
    !(seenRequests[2]?.headers.Cookie ?? '').includes('manual_a'),
    'hop 2 on origin-b must NOT re-attach origin-a manual Cookie',
  );
  assert.equal(seenRequests[1]?.method, 'GET', '302 POST->GET downgrade');
  assert.equal(
    seenRequests[1]?.headers['Content-Type'],
    undefined,
    'POST->GET downgrade strips Content-Type',
  );
});
