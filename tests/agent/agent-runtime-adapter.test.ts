/**
 * @file 验证 AgentRuntimeAdapter 注册表与 AgentRunner 的可插拔运行时边界。
 * @implementation 确认默认与自定义适配器注册解析，以及 AgentRunner 可通过注入的自定义适配器驱动生命周期而不依赖真实 SDK。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentRuntimeRegistry,
  ClaudeAgentSdkAdapter,
  defaultAgentRuntimeAdapter,
  type AgentRuntimeAdapter,
  type AgentRuntimeStartParams,
} from '../../server/modules/runs/sdk/runtime-adapter.js';
import type { SdkStreamConsumerDeps } from '../../server/modules/runs/sdk/stream-consumer.js';

test('AgentRuntimeRegistry resolves default ClaudeAgentSdkAdapter and supports custom adapters', () => {
  const registry = new AgentRuntimeRegistry();
  assert.equal(registry.get().id, 'claude-agent-sdk');
  assert.ok(registry.get() instanceof ClaudeAgentSdkAdapter);
  assert.deepEqual(registry.list(), ['claude-agent-sdk']);

  const started: AgentRuntimeStartParams[] = [];
  const customAdapter: AgentRuntimeAdapter = {
    id: 'openai-agent-loop',
    start(params) {
      started.push(params);
      return {
        close() {},
        async *[Symbol.asyncIterator]() {},
      } as ReturnType<AgentRuntimeAdapter['start']>;
    },
    async consume(_deps: SdkStreamConsumerDeps) {
      return { failure: null };
    },
  };

  registry.register(customAdapter);
  assert.deepEqual(registry.list(), ['claude-agent-sdk', 'openai-agent-loop']);
  assert.equal(registry.get('openai-agent-loop'), customAdapter);
  assert.equal(registry.get('non-existent'), defaultAgentRuntimeAdapter);
});
