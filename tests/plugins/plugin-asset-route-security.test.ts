/**
 * @file 覆盖外部插件静态资源路由（/plugin-assets）的 Host/CSP 注入防护、停用态拦截、符号链接拒绝与体积上限安全测试。
 * @implementation 使用真实 HTTP Server 与隔离临时目录验证 parseValidatedHostHeader、x-forwarded-proto、O_NOFOLLOW 与 MAX_EXTERNAL_ASSET_BYTES。
 * @updated 2027-01-01T03:07:32+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Store } from '../../server/store.js';
import {
  createExternalPluginInstallerService,
  createPluginLifecycleService,
} from '../../server/modules/plugins/index.js';
import {
  createExternalPluginAssetRoute,
  MAX_EXTERNAL_ASSET_BYTES,
  parseValidatedHostHeader,
} from '../../server/http/plugins/asset-route.js';
import { createRequestHandler } from '../../server/http/request-handler.js';

function rawGet(options: {
  port: number;
  path: string;
  headers?: Record<string, string>;
}): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port: options.port,
        path: options.path,
        method: 'GET',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('parseValidatedHostHeader accepts valid hostnames, IPv4, IPv6, and rejects injection payloads', () => {
  assert.equal(parseValidatedHostHeader(undefined), '127.0.0.1');
  assert.equal(parseValidatedHostHeader('127.0.0.1:4173'), '127.0.0.1:4173');
  assert.equal(parseValidatedHostHeader('localhost'), 'localhost');
  assert.equal(parseValidatedHostHeader('plugins.example.com:8443'), 'plugins.example.com:8443');
  assert.equal(parseValidatedHostHeader('[::1]:3000'), '[::1]:3000');

  const invalidHosts = [
    '',
    '127.0.0.1; script-src *',
    '127.0.0.1/evil',
    '127.0.0.1\r\nX-Injected: 1',
    'evil.com:99999',
    'evil.com:0',
    'user@evil.com',
    'bad host',
    '[::1]:abc',
  ];
  for (const host of invalidHosts) {
    assert.throws(() => parseValidatedHostHeader(host), /Host/);
  }
});

test('plugin asset route enforces Host/proto CSP, disabled state, symlink rejection, and maxBytes', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-asset-sec-data-'));
  const srcDir = await mkdtemp(join(tmpdir(), 'atelier-asset-sec-src-'));
  const store = new Store(dataDir);
  const server = createServer();

  try {
    await mkdir(join(srcDir, 'ui'), { recursive: true });
    await writeFile(
      join(srcDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.sec-test',
        name: 'Sec Test',
        description: 'Tests asset route security guards.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      }),
    );
    await writeFile(join(srcDir, 'ui', 'index.html'), '<!doctype html>');
    await writeFile(join(srcDir, 'ui', 'app.mjs'), 'export const sec = true;\n');

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
    });
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => true },
    });

    const preview = await installer.preview(`local:${srcDir}`);
    await installer.install({
      source: `local:${srcDir}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: ['storage'],
      confirmPermissions: true,
    });

    const record = lifecycle.getInstalledRecord('acme.sec-test');
    assert.ok(record);
    await symlink('/etc/hosts', join(record.installDir, 'ui', 'link.txt'));
    const bigFilePath = join(record.installDir, 'ui', 'big.bin');
    await writeFile(bigFilePath, '');
    await truncate(bigFilePath, MAX_EXTERNAL_ASSET_BYTES + 1);

    const handler = createRequestHandler({
      root: dataDir,
      csrfToken: 'test-csrf',
      isShuttingDown: () => false,
      routes: [createExternalPluginAssetRoute(lifecycle)],
    });
    server.on('request', (req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');

    const generatedId = 'orca-generated.offline-fixture';
    const original = JSON.parse(await readFile(join(srcDir, 'atelier-plugin.json'), 'utf8'));
    await writeFile(
      join(srcDir, 'atelier-plugin.json'),
      JSON.stringify({ ...original, id: generatedId, permissions: [] }),
    );
    const generated = await installer.preview('local:' + srcDir);
    await installer.install({
      source: 'local:' + srcDir,
      expectedDigest: generated.packageDigest,
      grantedPermissions: [],
      confirmPermissions: true,
    });
    const offline = await rawGet({
      port: addr.port,
      path: '/plugin-assets/' + generatedId + '/local/ui/index.html',
      headers: { Host: '127.0.0.1:' + addr.port },
    });
    assert.equal(offline.status, 200);
    for (const directive of [
      'sandbox allow-scripts',
      "connect-src 'none'",
      "worker-src 'none'",
      "frame-src 'none'",
      "form-action 'none'",
    ])
      assert.ok(String(offline.headers['content-security-policy']).includes(directive));
    assert.equal(offline.body, '<!doctype html>');
    // 1. Valid HTTPS forwarded proto reflected in CSP (using loopback Host allowed by request-handler).
    const httpsRes = await rawGet({
      port: addr.port,
      path: '/plugin-assets/acme.sec-test/local/ui/app.mjs',
      headers: { Host: `127.0.0.1:${addr.port}`, 'X-Forwarded-Proto': 'https, http' },
    });
    assert.equal(httpsRes.status, 200);
    const httpsCsp = String(httpsRes.headers['content-security-policy'] ?? '');
    assert.ok(httpsCsp.includes(`script-src https://127.0.0.1:${addr.port}/plugin-assets/`));

    // 2. Malicious Host header rejected with 400 and never injected into CSP.
    const route = createExternalPluginAssetRoute(lifecycle);
    const fakeHeaders = new Map<string, string>();
    let statusCode = 0;
    const fakeRes = {
      removeHeader: (name: string) => fakeHeaders.delete(name.toLowerCase()),
      setHeader: (name: string, value: string) => fakeHeaders.set(name.toLowerCase(), value),
      writeHead: (code: number) => {
        statusCode = code;
      },
      end: () => undefined,
    };
    await assert.rejects(
      async () =>
        route({
          req: {
            headers: { host: '127.0.0.1; script-src *' },
            socket: {},
          } as never,
          res: fakeRes as never,
          url: new URL('http://127.0.0.1/plugin-assets/acme.sec-test/local/ui/app.mjs'),
          parts: ['plugin-assets', 'acme.sec-test', 'local', 'ui', 'app.mjs'],
          method: 'GET',
        }),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        (err as { status?: number }).status === 400,
    );
    assert.equal(fakeHeaders.get('content-security-policy'), undefined);
    assert.equal(statusCode, 0);

    // 3. Invalid X-Forwarded-Proto falls back safely to http.
    const badProtoRes = await rawGet({
      port: addr.port,
      path: '/plugin-assets/acme.sec-test/local/ui/app.mjs',
      headers: { Host: `127.0.0.1:${addr.port}`, 'X-Forwarded-Proto': 'javascript' },
    });
    assert.equal(badProtoRes.status, 200);
    assert.ok(
      String(badProtoRes.headers['content-security-policy'] ?? '').includes(
        `script-src http://127.0.0.1:${addr.port}/plugin-assets/`,
      ),
    );

    // 4. Symlink rejected with 403.
    const linkRes = await rawGet({
      port: addr.port,
      path: '/plugin-assets/acme.sec-test/local/ui/link.txt',
    });
    assert.equal(linkRes.status, 403);

    // 5. Oversized file rejected with 413.
    const bigRes = await rawGet({
      port: addr.port,
      path: '/plugin-assets/acme.sec-test/local/ui/big.bin',
    });
    assert.equal(bigRes.status, 413);

    // 6. Disabled plugin rejected with 403.
    await lifecycle.updatePreference({ pluginId: 'acme.sec-test', enabled: false });
    const disabledRes = await rawGet({
      port: addr.port,
      path: '/plugin-assets/acme.sec-test/local/ui/app.mjs',
    });
    assert.equal(disabledRes.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    store.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(srcDir, { recursive: true, force: true });
  }
});
