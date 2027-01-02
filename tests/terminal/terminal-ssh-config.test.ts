/**
 * @file 验证只读 OpenSSH config 解析与安全边界（通配符过滤、多别名展开、Include 递归防环与缺失文件兜底）。
 * @implementation 使用临时目录验证 parseSshConfigText 与 loadSshConfigHosts，绝不接触用户真实 ~/.ssh 目录或任何私钥文件。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  loadSshConfigHosts,
  parseSshConfigText,
} from '../../server/modules/terminal/ssh-config.js';

test('parseSshConfigText extracts concrete hosts, skips wildcards, negations, and comments', () => {
  const sample = `
# Global defaults
Host *
  ServerAliveInterval 60

Host prod-web prod-api !prod-legacy *.internal
  HostName 10.0.1.10
  User deploy
  Port 2222
  ProxyJump bastion # jump box

Host staging=stage.example.com
  User admin
  Port invalid

Host -bad-leading-dash
  HostName 10.0.0.99

Match host *.corp
  User corpuser
`;

  const hosts = parseSshConfigText(sample);
  assert.deepEqual(hosts, [
    {
      alias: 'prod-web',
      hostName: '10.0.1.10',
      user: 'deploy',
      port: 2222,
      proxyJump: 'bastion',
    },
    {
      alias: 'prod-api',
      hostName: '10.0.1.10',
      user: 'deploy',
      port: 2222,
      proxyJump: 'bastion',
    },
    {
      alias: 'staging',
      user: 'admin',
    },
  ]);
});

test('parseSshConfigText deduplicates repeated aliases preserving first entry', () => {
  const sample = `
Host app
  HostName first.example.com
Host app
  HostName second.example.com
`;
  const hosts = parseSshConfigText(sample);
  assert.equal(hosts.length, 1);
  assert.equal(hosts[0]?.hostName, 'first.example.com');
});

test('loadSshConfigHosts resolves nested Include files safely and handles missing files', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ssh-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const missing = await loadSshConfigHosts(join(dir, 'does-not-exist'));
  assert.deepEqual(missing, { hosts: [] });

  const confD = join(dir, 'config.d');
  await mkdir(confD);
  await writeFile(
    join(dir, 'config'),
    `
Include config.d/*.conf
Include config

Host local-dev
  HostName 127.0.0.1
  Port 2220
`,
    'utf8',
  );
  await writeFile(
    join(confD, 'work.conf'),
    `
Host devbox
  HostName dev.internal
  User lambert
`,
    'utf8',
  );

  const result = await loadSshConfigHosts(join(dir, 'config'));
  assert.deepEqual(result.hosts, [
    { alias: 'devbox', hostName: 'dev.internal', user: 'lambert' },
    { alias: 'local-dev', hostName: '127.0.0.1', port: 2220 },
  ]);
});
