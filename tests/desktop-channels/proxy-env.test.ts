/**
 * @file 验证代理环境变量解析、合并与回环白名单逻辑。
 * @implementation 覆盖 Electron PAC 代理字符串解析、NO_PROXY 合并与运行时环境应用。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRuntimeProxyEnvironment,
  ensureLoopbackNoProxy,
  mergeNoProxy,
  parseElectronProxyString,
} from '../../shared/providers/proxy-env.js';

test('parseElectronProxyString parses Electron PAC proxy strings', () => {
  assert.equal(parseElectronProxyString('DIRECT'), undefined);
  assert.equal(parseElectronProxyString(''), undefined);
  assert.equal(parseElectronProxyString('PROXY 127.0.0.1:7890'), 'http://127.0.0.1:7890');
  assert.equal(
    parseElectronProxyString('DIRECT; PROXY 127.0.0.1:7897; DIRECT'),
    'http://127.0.0.1:7897',
  );
  assert.equal(parseElectronProxyString('HTTPS proxy.example:8443'), 'https://proxy.example:8443');
  assert.equal(parseElectronProxyString('SOCKS5 127.0.0.1:1080'), 'socks5://127.0.0.1:1080');
  assert.equal(parseElectronProxyString('SOCKS 127.0.0.1:1080'), 'socks5://127.0.0.1:1080');
  assert.equal(parseElectronProxyString('INVALID foo'), undefined);
});

test('mergeNoProxy appends loopback entries without duplicating existing entries', () => {
  assert.equal(mergeNoProxy(undefined), '127.0.0.1,localhost,::1');
  assert.equal(
    mergeNoProxy('example.com, localhost, 10.0.0.0/8'),
    'example.com,localhost,10.0.0.0/8,127.0.0.1,::1',
  );
});

test('applyRuntimeProxyEnvironment leaves env untouched when no proxy is configured', () => {
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin' };
  applyRuntimeProxyEnvironment(env);
  assert.equal(env.NODE_USE_ENV_PROXY, undefined);
  assert.equal(env.NO_PROXY, undefined);
});

test('applyRuntimeProxyEnvironment enables NODE_USE_ENV_PROXY and loopback NO_PROXY for HTTPS_PROXY', () => {
  const env: NodeJS.ProcessEnv = { HTTPS_PROXY: 'http://127.0.0.1:7890' };
  applyRuntimeProxyEnvironment(env);
  assert.equal(env.NODE_USE_ENV_PROXY, '1');
  assert.equal(env.NO_PROXY, '127.0.0.1,localhost,::1');
});

test('applyRuntimeProxyEnvironment promotes ALL_PROXY and systemProxyUrl fallback', () => {
  const fromAllProxy: NodeJS.ProcessEnv = { ALL_PROXY: 'socks5://127.0.0.1:7890' };
  applyRuntimeProxyEnvironment(fromAllProxy, 'http://127.0.0.1:9999');
  assert.equal(fromAllProxy.HTTPS_PROXY, 'socks5://127.0.0.1:7890');
  assert.equal(fromAllProxy.HTTP_PROXY, 'socks5://127.0.0.1:7890');
  assert.equal(fromAllProxy.NODE_USE_ENV_PROXY, '1');

  const fromSystem: NodeJS.ProcessEnv = {};
  applyRuntimeProxyEnvironment(fromSystem, 'http://127.0.0.1:7897');
  assert.equal(fromSystem.HTTPS_PROXY, 'http://127.0.0.1:7897');
  assert.equal(fromSystem.HTTP_PROXY, 'http://127.0.0.1:7897');
  assert.equal(fromSystem.NODE_USE_ENV_PROXY, '1');
  assert.equal(fromSystem.NO_PROXY, '127.0.0.1,localhost,::1');
});

test('applyRuntimeProxyEnvironment respects explicit NODE_USE_ENV_PROXY=0', () => {
  const env: NodeJS.ProcessEnv = {
    HTTPS_PROXY: 'http://127.0.0.1:7890',
    NODE_USE_ENV_PROXY: '0',
  };
  applyRuntimeProxyEnvironment(env);
  assert.equal(env.NODE_USE_ENV_PROXY, '0');
  assert.equal(env.NO_PROXY, '127.0.0.1,localhost,::1');
});

test('ensureLoopbackNoProxy only sets NO_PROXY when proxy env vars exist', () => {
  const plain: NodeJS.ProcessEnv = {};
  ensureLoopbackNoProxy(plain);
  assert.equal(plain.NO_PROXY, undefined);

  const proxied: NodeJS.ProcessEnv = { http_proxy: 'http://127.0.0.1:7890', no_proxy: '.corp' };
  ensureLoopbackNoProxy(proxied);
  assert.equal(proxied.NO_PROXY, '.corp,127.0.0.1,localhost,::1');
  assert.equal(proxied.no_proxy, '.corp,127.0.0.1,localhost,::1');
});
