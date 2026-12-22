/**
 * @file 覆盖 T6.1 SSRF 逐跳重定向、官方白名单防降级、DNS 绑定与代理协同测试。
 * @implementation 验证相对 Location 归一化、超过 5 跳拒绝、白名单 302 跳出阻断、302 跳 127.0.0.1/198.18.0.1 拦截、自定义源直连 DNS-pinning（含 Node 24 options.all 数组回调）以及 HTTPS_PROXY 通道。
 * @updated 2026-12-22T04:30:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertSafeExternalHttpsUrl,
  createSafeDnsLookup,
  isOfficialWhitelistedHost,
  isPrivateOrReservedIp,
  safeDownloadStream,
  safeFetchBuffer,
  shouldUseHttpsProxyForHost,
} from '#server/modules/editor-extensions/network-guard.js';

async function readStreamText(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

test('T6.1: isPrivateOrReservedIp blocks loopback, RFC1918, 198.18.0.0/15, link-local, CGNAT, and IPv6 mapped private ranges', () => {
  for (const ip of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '198.18.0.1',
    '198.19.255.254',
    '::1',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:198.18.0.5',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `expected ${ip} to be blocked`);
  }
  for (const pub of ['1.1.1.1', '8.8.8.8', '140.82.121.4', '2606:4700:4700::1111']) {
    assert.equal(isPrivateOrReservedIp(pub), false, `expected ${pub} to be allowed`);
  }
  assert.equal(isOfficialWhitelistedHost('github.com'), true);
  assert.equal(isOfficialWhitelistedHost('objects.githubusercontent.com'), true);
  assert.equal(isOfficialWhitelistedHost('release-assets.githubusercontent.com'), true);
  assert.equal(isOfficialWhitelistedHost('registry.npmjs.org'), true);
  assert.equal(isOfficialWhitelistedHost('registry.npmmirror.com'), true);
  assert.equal(isOfficialWhitelistedHost('evil.example.com'), false);
});

test('T6.1: safeDownloadStream normalizes relative Location redirects and enforces max 5 hops', async () => {
  const seenUrls: string[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    seenUrls.push(url);
    assert.equal(init?.redirect, 'manual');
    if (url === 'https://github.com/org/repo/releases/download/v1/tool.tar.gz') {
      return new Response(null, {
        status: 302,
        headers: { location: '/org/repo/assets/final.tar.gz' },
      });
    }
    if (url === 'https://github.com/org/repo/assets/final.tar.gz') {
      return new Response('archive-bytes', { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const result = await safeDownloadStream({
    url: 'https://github.com/org/repo/releases/download/v1/tool.tar.gz',
    label: 'Release 下载地址',
    fetchImpl: fakeFetch,
  });
  assert.equal(result.finalUrl, 'https://github.com/org/repo/assets/final.tar.gz');
  assert.equal(await readStreamText(result.stream), 'archive-bytes');
  assert.deepEqual(seenUrls, [
    'https://github.com/org/repo/releases/download/v1/tool.tar.gz',
    'https://github.com/org/repo/assets/final.tar.gz',
  ]);

  // Exceeding 5 redirect hops fails closed
  const loopFetch: typeof fetch = async () =>
    new Response(null, { status: 302, headers: { location: '/next' } });
  await assert.rejects(
    () =>
      safeDownloadStream({
        url: 'https://github.com/start',
        label: '循环重定向',
        fetchImpl: loopFetch,
      }),
    /重定向次数超过上限/,
  );
});

test('T6.1: official whitelist channel rejects 302 leaving whitelist and blocks 302 to 127.0.0.1', async () => {
  const escapeFetch: typeof fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'https://attacker.example.com/payload.tgz' },
    });

  await assert.rejects(
    () =>
      safeDownloadStream({
        url: 'https://github.com/org/repo/releases/download/v1/tool.tgz',
        label: '官方白名单下载',
        fetchImpl: escapeFetch,
      }),
    /白名单/,
  );

  const loopbackFetch: typeof fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'https://127.0.0.1/secret' },
    });

  await assert.rejects(
    () =>
      safeDownloadStream({
        url: 'https://registry.npmjs.org/pkg/-/pkg-1.0.0.tgz',
        label: '回环重定向',
        fetchImpl: loopbackFetch,
      }),
    /回环或内网地址/,
  );

  assert.throws(
    () => assertSafeExternalHttpsUrl('https://198.18.0.1/pkg.tgz', '保留段'),
    /回环或内网地址/,
  );
});

test('T6.1: createSafeDnsLookup blocks private IPs and supports Node 24 options.all === true array callback', async () => {
  const privateLookup = createSafeDnsLookup(async () => [{ address: '198.18.0.2', family: 4 }]);

  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        privateLookup('rebind.example.com', { all: true }, (err, addresses) => {
          if (err) reject(err);
          else resolve(addresses);
        });
      }),
    /私网或保留地址/,
  );

  const publicLookup = createSafeDnsLookup(async () => [{ address: '93.184.216.34', family: 4 }]);

  const allResult = await new Promise<Array<{ address: string; family: number }>>(
    (resolve, reject) => {
      publicLookup('custom-registry.example.com', { all: true }, (err, addresses) => {
        if (err) reject(err);
        else resolve(addresses as Array<{ address: string; family: number }>);
      });
    },
  );
  assert.deepEqual(allResult, [{ address: '93.184.216.34', family: 4 }]);

  const singleResult = await new Promise<{ address: string; family: number }>((resolve, reject) => {
    publicLookup('custom-registry.example.com', {}, (err, address, family) => {
      if (err) reject(err);
      else resolve({ address: String(address), family: Number(family) });
    });
  });
  assert.deepEqual(singleResult, { address: '93.184.216.34', family: 4 });
});

test('T6.1: custom registry with HTTPS_PROXY uses proxy fetch while enforcing HTTPS and literal private IP guards on every hop', async () => {
  let calledWithManual = false;
  const proxyFetch: typeof fetch = async (_input, init) => {
    calledWithManual = init?.redirect === 'manual';
    return new Response('ok-via-proxy', { status: 200 });
  };

  const res = await safeDownloadStream({
    url: 'https://npm.corp.example.com/pkg/-/pkg-1.0.0.tgz',
    label: '企业代理下载',
    env: { HTTPS_PROXY: 'http://proxy.corp.local:8080' },
    fetchImpl: proxyFetch,
  });
  assert.equal(calledWithManual, true);
  assert.equal(await readStreamText(res.stream), 'ok-via-proxy');

  // Even under HTTPS_PROXY, literal private IP or http:// redirect is blocked
  const badRedirectFetch: typeof fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'http://npm.corp.example.com/insecure' },
    });
  await assert.rejects(
    () =>
      safeDownloadStream({
        url: 'https://npm.corp.example.com/pkg',
        label: '企业代理降级',
        env: { HTTPS_PROXY: 'http://proxy.corp.local:8080' },
        fetchImpl: badRedirectFetch,
      }),
    /HTTPS/,
  );
});

test('T6.1 regression: expanded/transition IPv6, NO_PROXY exclusion, HTTP_PROXY-only ignore, and cross-origin header stripping', async () => {
  // Expanded and transition IPv6 private addresses
  for (const ip of [
    '0:0:0:0:0:0:0:1',
    '0:0:0:0:0:ffff:7f00:1',
    '::ffff:0:127.0.0.1',
    '64:ff9b::127.0.0.1',
    '2002:7f00:1::',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `expected ${ip} to be blocked`);
  }

  // NO_PROXY and HTTP_PROXY-only must not bypass DNS pinning
  assert.equal(
    shouldUseHttpsProxyForHost({ HTTP_PROXY: 'http://p:8080' }, 'custom.example.com'),
    false,
  );
  assert.equal(
    shouldUseHttpsProxyForHost(
      { HTTPS_PROXY: 'http://p:8080', NO_PROXY: '.example.com,other.org' },
      'custom.example.com',
    ),
    false,
  );
  assert.equal(
    shouldUseHttpsProxyForHost(
      { HTTPS_PROXY: 'http://p:8080', NO_PROXY: 'other.org' },
      'custom.example.com',
    ),
    true,
  );

  // Cross-origin redirect strips Authorization and Cookie
  let secondHopHeaders: Record<string, string> | undefined;
  const headerCheckFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith('https://github.com/')) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://objects.githubusercontent.com/file.tgz' },
      });
    }
    secondHopHeaders = init?.headers as Record<string, string> | undefined;
    return new Response('ok', { status: 200 });
  };
  await safeDownloadStream({
    url: 'https://github.com/a/b',
    label: '跨源脱敏',
    headers: { Authorization: 'Bearer secret', Cookie: 'sid=1', Accept: '*/*' },
    fetchImpl: headerCheckFetch,
  });
  assert.equal(secondHopHeaders?.Authorization, undefined);
  assert.equal(secondHopHeaders?.Cookie, undefined);
  assert.equal(secondHopHeaders?.Accept, '*/*');
});

test('T6.1 regression: official whitelist allows registry.npmmirror.com 302 redirect to cdn.npmmirror.com', async () => {
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://registry.npmmirror.com/')) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://cdn.npmmirror.com/packages/demo/-/demo-1.0.0.tgz' },
      });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  };
  const { buffer, finalUrl } = await safeFetchBuffer({
    url: 'https://registry.npmmirror.com/demo/-/demo-1.0.0.tgz',
    label: 'Tarball',
    fetchImpl,
  });
  assert.equal(finalUrl, 'https://cdn.npmmirror.com/packages/demo/-/demo-1.0.0.tgz');
  assert.equal(buffer.length, 3);
});
