/**
 * @file 校验 SP01 合成会话数据规模、稳定性与跨记录引用。
 * @implementation 完整遍历两个目标档位，核对工具、消息、审批、图片占位及子任务，并以摘要比对同种子。
 * @updated 2027-01-01T03:17:59+08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createSessionFixture, type SessionFixtureProfile } from './fixture.js';

function digest(rows: Iterable<unknown>) {
  const hash = createHash('sha256');
  for (const row of rows) hash.update(JSON.stringify(row) + '\n');
  return hash.digest('hex');
}

for (const [profile, expected] of [
  ['legacy', { turns: 42, messages: 84, tools: 3_570 }],
  ['large', { turns: 5_000, messages: 10_000, tools: 50_000 }],
] as const satisfies ReadonlyArray<readonly [SessionFixtureProfile, Record<string, number>]>) {
  test(`SP01 ${profile} reproduces its complete history, content and relationships`, () => {
    const fixture = createSessionFixture(profile, 0);
    const runs = [...fixture.runs];
    const messages = [...fixture.messages];
    const tools = [...fixture.tools];
    const permissions = [...fixture.permissions];
    const attachments = [...fixture.attachments];
    const subagents = [...fixture.subagents];
    assert.equal(runs.length, expected.turns);
    assert.equal(messages.length, expected.messages);
    assert.equal(tools.length, expected.tools);
    assert.equal(new Set(tools.map(({ id }) => id)).size, expected.tools);
    assert.equal(new Set(messages.map(({ id }) => id)).size, expected.messages);
    assert.equal(messages.at(-1)?.id, fixture.tailMessageId);
    assert.ok(messages.some(({ text }) => text.includes('\x60\x60\x60ts') && text.length > 4_000));
    assert.ok(
      tools.some(({ output, outputTruncated }) => outputTruncated && output.length > 100_000),
    );
    assert.ok(tools.some(({ status }) => status === 'failed'));

    const runIds = new Set(runs.map(({ id }) => id));
    const toolMap = new Map(tools.map((tool) => [tool.id, tool]));
    const imageIds = new Set(
      attachments.filter(({ mime }) => mime === 'image/png').map(({ id }) => id),
    );
    const childIds = new Set(subagents.map(({ id }) => id));
    for (const message of messages) {
      assert.ok(runIds.has(message.runId));
      assert.equal(message.sessionId, fixture.session.id);
    }
    for (const tool of tools) {
      assert.ok(runIds.has(tool.runId));
      assert.equal(tool.sessionId, fixture.session.id);
      if (tool.subagentId) assert.ok(childIds.has(tool.subagentId));
    }
    assert.ok(permissions.length > 0);
    assert.ok(imageIds.size > 0);
    assert.ok(childIds.size > 0);
    for (const permission of permissions) {
      assert.equal(toolMap.get(permission.toolCallId)?.permissionId, permission.id);
    }
    for (const run of runs) {
      for (const attachment of run.attachmentIds) assert.ok(imageIds.has(attachment));
    }

    assert.equal(digest(fixture.tools), digest(createSessionFixture(profile, 0).tools));
    assert.notEqual(digest(fixture.tools), digest(createSessionFixture(profile, 1).tools));
  });
}
