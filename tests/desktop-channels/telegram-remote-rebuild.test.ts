/**
 * @file 验证 Telegram /rebuild 远程拉取、编译与重启控制器。
 * @implementation 注入模拟命令执行器校验开发/打包双模式、脏工作区跳过拉取、失败不重启与并发防重入。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createRemoteRebuildController } from '../../desktop/channels/remote-rebuild.mjs';

async function waitIdle(isRunning: () => boolean) {
  for (let i = 0; i < 100 && isRunning(); i++) {
    await delay(10);
  }
  assert.equal(isRunning(), false);
}

test('dev mode pulls clean repo, runs desktop:build, notifies, and restarts', async () => {
  const calls: string[] = [];
  const messages: string[] = [];
  let restarted = 0;

  const controller = createRemoteRebuildController({
    packaged: false,
    flushDelayMs: 0,
    resolveSourceDir: async () => '/repo/atelier',
    send: async (_chatId, text) => {
      messages.push(text);
    },
    restart: async () => {
      restarted++;
    },
    runCommand: async (command, args) => {
      calls.push(`${command} ${args.join(' ')}`);
      if (args[0] === 'status') return { code: 0, output: '' };
      if (args[0] === 'pull') return { code: 0, output: 'Fast-forward' };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref')
        return { code: 0, output: 'feat/builtin-anthropic-bridge\n' };
      if (args[0] === 'rev-parse' && args[1] === '--short') return { code: 0, output: 'abc1234\n' };
      return { code: 0, output: 'built ok' };
    },
  });

  const immediate = await controller.trigger('12345');
  assert.match(immediate, /desktop:build/);
  await waitIdle(controller.isRunning);

  assert.deepEqual(calls, [
    'git status --porcelain',
    'git pull --ff-only',
    'git rev-parse --abbrev-ref HEAD',
    'git rev-parse --short HEAD',
    'npm run desktop:build',
  ]);
  assert.equal(restarted, 1);
  assert.equal(messages.length, 1);
  assert.match(messages[0]!, /编译完成.*feat\/builtin-anthropic-bridge @ abc1234/);
});

test('dirty workspace skips git pull and failed build keeps app running without restart', async () => {
  const calls: string[] = [];
  const messages: string[] = [];
  let restarted = 0;

  const controller = createRemoteRebuildController({
    packaged: false,
    flushDelayMs: 0,
    resolveSourceDir: async () => '/repo/atelier',
    send: async (_chatId, text) => {
      messages.push(text);
    },
    restart: async () => {
      restarted++;
    },
    runCommand: async (command, args) => {
      calls.push(`${command} ${args.join(' ')}`);
      if (args[0] === 'status') return { code: 0, output: ' M desktop/main.mts\n' };
      if (args[0] === 'rev-parse') return { code: 0, output: 'main\n' };
      return { code: 1, output: 'TS2304: Cannot find name foo\n' };
    },
  });

  await controller.trigger('12345');
  await waitIdle(controller.isRunning);

  assert.ok(!calls.some((c) => c.startsWith('git pull')));
  assert.equal(restarted, 0);
  assert.match(messages[0]!, /远程编译失败/);
  assert.match(messages[0]!, /TS2304/);
});

test('packaged mode delegates to desktop:update-local and blocks concurrent triggers', async () => {
  const calls: string[] = [];
  const messages: string[] = [];
  let restarted = 0;

  const controller = createRemoteRebuildController({
    packaged: true,
    flushDelayMs: 0,
    resolveSourceDir: async () => '/repo/atelier',
    send: async (_chatId, text) => {
      messages.push(text);
    },
    restart: async () => {
      restarted++;
    },
    runCommand: async (command, args) => {
      calls.push(`${command} ${args.join(' ')}`);
      if (args[0] === 'run') await delay(40);
      return { code: 0, output: '' };
    },
  });

  const first = await controller.trigger('12345');
  assert.match(first, /desktop:update-local/);
  const second = await controller.trigger('12345');
  assert.match(second, /正在进行中/);

  await waitIdle(controller.isRunning);
  assert.ok(calls.includes('npm run desktop:update-local'));
  assert.equal(restarted, 0);
  assert.match(messages[0]!, /本地打包更新已提交/);
});
