/**
 * @file 检查诊断信息和恢复上下文的凭据脱敏。
 * @implementation 用合成凭据覆盖固定模式、动态环境值与跨协议 URL 用户信息，检查两种模式均保留无关文本。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redactSecrets } from '../../server/infra/tools/secret-redaction.js';

test('both redaction modes scrub configured tokens and common credential formats', () => {
  const env = {
    ANTHROPIC_API_KEY: 'fixture-local',
    ATELIER_GATEWAY_TOKEN: 'fixture-local-extended',
    ANTHROPIC_AUTH_TOKEN: 'fixture auth value',
  };
  const secrets = [
    env.ANTHROPIC_API_KEY,
    env.ATELIER_GATEWAY_TOKEN,
    env.ANTHROPIC_AUTH_TOKEN,
    'basic-fixture=',
    'bearer~fixture',
    'enclosed-bearer-fixture',
    'sk-ant-A1b2C3d4',
    'sk_ant_A1b2C3d4',
    'eyJabc.fixture.parts',
    'AKIA0123456789ABCDEF',
    'local fixture password',
    'unquoted-fixture-password',
    'fixture-key-content',
    'glpat-abcdefghijklmnopqrst',
  ];
  const input = [
    secrets[0],
    secrets[1],
    'Bearer fixture auth value',
    'Authorization: Basic basic-fixture=',
    'Bearer bearer~fixture',
    'Authorization: Bearer <enclosed-bearer-fixture>',
    'sk-ant-A1b2C3d4 sk_ant_A1b2C3d4 eyJabc.fixture.parts AKIA0123456789ABCDEF',
    'password="local fixture password" password=unquoted-fixture-password',
    'GITLAB_TOKEN=glpat-abcdefghijklmnopqrst',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nfixture-key-content',
  ].join('\n');
  for (const mode of ['diagnostic', 'checkpoint'] as const) {
    const output = redactSecrets(input, mode, env);
    for (const secret of secrets) assert.ok(!output.includes(secret), secret);
    assert.doesNotMatch(output, /extended|PRIVATE KEY/);
    assert.match(output, /password=/);
  }
});

test('both modes strip userinfo across schemes without changing unrelated URLs or text', () => {
  const input = [
    'postgres://u:p@db/x',
    'mongodb+srv://alice:p%40ss@cluster.example/db',
    'redis://:cache-pass@[::1]:6379/0',
    'Git+ssh://deploy@host/repo',
    'custom.v1-test://user:p@ss@host/path',
  ].join(' ');
  const clean =
    'postgres://db/x mongodb+srv://cluster.example/db redis://[::1]:6379/0 Git+ssh://host/repo custom.v1-test://host/path';
  assert.equal(redactSecrets(input, 'checkpoint', {}), clean);
  assert.equal(redactSecrets(input, 'diagnostic', {}), clean.replaceAll('://', '://[已隐藏]@'));
  const plain =
    'contact a@b.test, u:p@db, postgres://db/x@y redis://db?user=a@b ssh://host#ref@tag';
  for (const mode of ['diagnostic', 'checkpoint'] as const) {
    assert.equal(redactSecrets(plain, mode, {}), plain);
  }
  const url = 'https://example.org?email=a@b.test#ref';
  assert.equal(redactSecrets(url, 'diagnostic', {}), url);
});

test('checkpoints remove URL metadata while diagnostics preserve noncredential query parameters', () => {
  const input =
    'Fetch https://fixture-user:fixture-pass@example.org/guide?token=fixture-token&page=2#intro';
  assert.equal(
    redactSecrets(input, 'diagnostic', {}),
    'Fetch https://[已隐藏]@example.org/guide?token=[已隐藏]&page=2#intro',
  );
  assert.equal(
    redactSecrets(input + '\u0000', 'checkpoint', {}),
    'Fetch https://example.org/guide',
  );
  assert.equal(redactSecrets('plain text', 'checkpoint', {}), 'plain text');
});
