/**
 * @file 验证 Telegram 手机审批的展示范围和授权边界。
 * @implementation 使用合成命令与隔离运行时检查敏感参数、绑定身份和单次裁决。
 * @updated 2026-11-29T04:48:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mobileApprovalCommand } from '../server/modules/channels/mobile-approvals.js';

test('phone approval displays only complete supported literal commands', () => {
  for (const command of [
    'git switch -c feat/example',
    'git branch feat/example',
    'mkdir reports',
    'touch notes.txt',
  ])
    assert.equal(mobileApprovalCommand(command), command);
  for (const command of [
    'git switch -c feat/example\n',
    'git branch -D test',
    'mkdir ../foo',
    'mkdir $PRIVATE',
    'cat .env',
    'mkdir foo; echo password',
    'touch /tmp/foo',
    'touch .env',
    'mkdir foo//bar',
    'mkdir foo/../bar',
    'touch foo && bash script.sh',
  ])
    assert.equal(mobileApprovalCommand(command), undefined, command);
});
