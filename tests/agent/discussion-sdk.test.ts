/**
 * @file 验证侧聊直连 SSE 适配器对强类型助手消息拼装与残缺帧防护的行为。
 * @implementation 使用本地回环 HTTP SSE 服务测试 text/thinking/redacted_thinking 聚合及缺失嵌套字段的跳过逻辑。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import type {
  SDKAssistantMessage,
  SDKPartialAssistantMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { isolatedDiscussion } from '../../server/modules/runs/side-chat/discussion-sdk.js';

async function runMockSse(chunks: string[]) {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const chunk of chunks) {
      res.write(chunk);
    }
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const url = `http://127.0.0.1:${addr.port}`;
  try {
    const messages = [];
    for await (const msg of isolatedDiscussion({
      model: 'claude-test',
      url,
      token: 'test-token',
      prompt: 'hi',
      cancel: new AbortController(),
      verify: () => undefined,
    })) {
      messages.push(msg);
    }
    return messages;
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('isolatedDiscussion builds typed assistant content blocks including text, thinking, and redacted_thinking', async () => {
  const messages = await runMockSse([
    'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","model":"claude-test","usage":{"input_tokens":12,"output_tokens":0}}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"step 1"}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"redacted_thinking","data":"opaque"}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":2,"content_block":{"type":"text","text":"hello "}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"text_delta","text":"world"}}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ]);

  const assistant = messages.find((m): m is SDKAssistantMessage => m.type === 'assistant');
  assert.ok(assistant);
  assert.deepEqual(assistant.message.content, [
    { type: 'thinking', thinking: 'step 1', signature: '' },
    { type: 'redacted_thinking', data: 'opaque' },
    { type: 'text', text: 'hello world', citations: null },
  ]);
  assert.equal(assistant.message.container, null);
  assert.equal(assistant.message.context_management, null);
  assert.equal(assistant.message.diagnostics, null);
  assert.equal(assistant.message.stop_details, null);
  assert.equal(assistant.message.usage.input_tokens, 12);
  assert.equal(assistant.message.usage.output_tokens, 5);
});

test('isolatedDiscussion skips malformed SSE frames missing required nested objects', async () => {
  const messages = await runMockSse([
    'event: message_start\ndata: {"type":"message_start"}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":0}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":"safe"}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ]);

  const streamEvents = messages.filter(
    (m): m is SDKPartialAssistantMessage => m.type === 'stream_event',
  );
  assert.deepEqual(
    streamEvents.map((m) => m.event.type),
    ['content_block_start', 'message_stop'],
  );
  const assistant = messages.find((m): m is SDKAssistantMessage => m.type === 'assistant');
  assert.ok(assistant);
  assert.deepEqual(assistant.message.content, [{ type: 'text', text: 'safe', citations: null }]);
});
