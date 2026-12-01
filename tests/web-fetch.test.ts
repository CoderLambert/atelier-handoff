/**
 * @file 验证 web_fetch 的 SSRF 内网防护、HTML 正文提取、内容类型校验、截断与缓存行为。
 * @implementation 使用本地回环 HTTP 替身测试正文提取、重定向跟踪、二进制拦截、截断与缓存，并验证私网/回环/元数据 IP 默认被拒绝。
 * @updated 2026-12-01T07:48:00-06:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import {
  clearWebFetchCache,
  extractReadableHtml,
  fetchPublicWebPage,
  isPrivateOrReservedIp,
} from '../server/web-fetch.js';

test('isPrivateOrReservedIp blocks loopback, RFC1918, CGNAT, link-local, and private IPv6', () => {
  for (const blocked of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
  ]) {
    assert.equal(isPrivateOrReservedIp(blocked), true, `expected ${blocked} to be blocked`);
  }
  for (const allowed of [
    '1.1.1.1',
    '8.8.8.8',
    '93.184.216.34',
    '2606:2800:220:1:248:1893:25c8:1946',
  ]) {
    assert.equal(isPrivateOrReservedIp(allowed), false, `expected ${allowed} to be allowed`);
  }
});

test('fetchPublicWebPage rejects private hosts, unsupported protocols, and embedded credentials by default', async () => {
  for (const badUrl of [
    'http://127.0.0.1:8080/secret',
    'http://localhost:3000/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.1/',
    'http://[::1]:8080/',
    'file:///etc/passwd',
    'https://user:pass@example.com/private',
  ]) {
    await assert.rejects(
      fetchPublicWebPage({ url: badUrl }, AbortSignal.timeout(5_000)),
      /禁止抓取|仅支持抓取|不允许抓取/,
    );
  }
});

test('extractReadableHtml strips scripts, nav, and footer while decoding entities', () => {
  const { title, content } = extractReadableHtml(`
    <html>
      <head><title>Release Notes &amp; API</title><style>body{color:red}</style></head>
      <body>
        <header><nav>Home | Docs</nav></header>
        <main>
          <h1>Version 2.0</h1>
          <p>Added <code>web_fetch</code> &lt;tool&gt; for reading full pages.</p>
          <script>window.__secret = "ignore";</script>
        </main>
        <footer>Copyright 2026</footer>
      </body>
    </html>
  `);
  assert.equal(title, 'Release Notes & API');
  assert.match(content, /Version 2\.0/);
  assert.match(content, /Added web_fetch <tool> for reading full pages\./);
  assert.doesNotMatch(content, /Home \| Docs|Copyright 2026|__secret|color:red/);
});

test('fetchPublicWebPage follows redirects, extracts HTML/JSON, rejects binary, truncates, and caches', async () => {
  clearWebFetchCache();
  let articleHits = 0;
  const fixture = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/redirect') {
      res.writeHead(302, { Location: '/article' });
      res.end();
      return;
    }
    if (reqUrl.pathname === '/article') {
      articleHits += 1;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        `<html><head><title>Model Launch</title></head><body><article><p>${'A'.repeat(900)}</p></article></body></html>`,
      );
      return;
    }
    if (reqUrl.pathname === '/data.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ version: '4.0', released: '2026-11-18' }));
      return;
    }
    if (reqUrl.pathname === '/binary.pdf') {
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      res.end('%PDF-1.7');
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', () => resolve()));
  const addr = fixture.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Follows redirect, extracts title, truncates at maxChars=500, and caches
    const r1 = await fetchPublicWebPage(
      { url: `${base}/redirect`, maxChars: 500 },
      AbortSignal.timeout(5_000),
      { allowPrivateNetwork: true },
    );
    assert.equal(r1.finalUrl, `${base}/article`);
    assert.equal(r1.title, 'Model Launch');
    assert.equal(r1.truncated, true);
    assert.match(r1.fetchedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(articleHits, 1);

    const r2 = await fetchPublicWebPage(
      { url: `${base}/redirect`, maxChars: 500 },
      AbortSignal.timeout(5_000),
      { allowPrivateNetwork: true },
    );
    assert.equal(r2.content, r1.content);
    assert.equal(articleHits, 1);

    // 2. Reads JSON directly
    const rJson = await fetchPublicWebPage(
      { url: `${base}/data.json` },
      AbortSignal.timeout(5_000),
      { allowPrivateNetwork: true },
    );
    assert.equal(rJson.contentType, 'application/json');
    assert.equal(rJson.truncated, false);
    assert.match(rJson.content, /"version":"4\.0"/);

    // 3. Rejects unsupported binary content-type
    await assert.rejects(
      fetchPublicWebPage({ url: `${base}/binary.pdf` }, AbortSignal.timeout(5_000), {
        allowPrivateNetwork: true,
      }),
      /不支持读取该内容类型/,
    );
  } finally {
    clearWebFetchCache();
    fixture.closeAllConnections();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
  }
});
