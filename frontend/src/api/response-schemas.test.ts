/**
 * @file 验证核心前端响应契约 Schema 对服务端真实载荷与兼容边界的解析行为。
 * @implementation 覆盖 Extension、AgentCard 与 ConfigInfo 结构化响应校验，确保历史存储或非表单约束载荷不被误拒。
 * @updated 2026-12-14T06:00:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agentMutationResponseSchema,
  agentsResponseSchema,
  extensionSchema,
  extensionsResponseSchema,
  mcpTestResultSchema,
  publicImportExtensionResponseSchema,
} from '@shared/types';
import { extensionMutationItemResponseSchema } from '@/use-query/extensions/use-extension-mutation';
import { configInfoSchema } from './types';

test('extension response schemas accept skill/mcp items, DELETE ok payloads, and non-absolute stdio commands', () => {
  const mcpItem = {
    id: 'ext-mcp-1',
    projectId: 'proj-1',
    kind: 'mcp' as const,
    name: 'legacy_mcp',
    description: 'Legacy MCP entry',
    source: 'manual',
    enabled: true,
    version: 2,
    transport: { type: 'stdio' as const, command: 'npx', args: ['-y', 'server'], envNames: [] },
    allowedTools: [{ name: 'read', access: 'read' as const }],
    tools: [{ name: 'read', description: 'Read resource', inputSchema: { type: 'object' } }],
    status: 'failed' as const,
    statusMessage: '连接失败',
  };
  const skillItem = {
    id: 'ext-skill-1',
    projectId: '__global__',
    kind: 'skill' as const,
    name: 'code-review',
    description: 'Review code',
    source: 'github',
    enabled: true,
    version: 1,
    body: '# Review',
    supported: true,
    userInvocable: true,
    origin: {
      location: 'https://github.com/org/repo',
      key: 'skills/review',
      revision: 'main',
      github: { commit: 'abc1234', ref: 'main', path: 'skills/review' },
    },
  };

  assert.equal(extensionsResponseSchema.parse({ items: [mcpItem, skillItem] }).items.length, 2);
  assert.equal(
    publicImportExtensionResponseSchema.parse({ item: skillItem, changed: true }).changed,
    true,
  );
  assert.equal(extensionMutationItemResponseSchema.parse({ item: mcpItem }) !== undefined, true);
  assert.equal(extensionMutationItemResponseSchema.parse(mcpItem) !== undefined, true);
  assert.deepEqual(extensionMutationItemResponseSchema.parse({ ok: true }), {});
  assert.equal(extensionMutationItemResponseSchema.parse(undefined), undefined);
  assert.equal(
    mcpTestResultSchema.parse({
      status: 'needs-auth',
      tools: [],
      message: '请设置 API Token',
      item: mcpItem,
    }).status,
    'needs-auth',
  );
  assert.equal(extensionSchema.safeParse({ id: 'bad', kind: 'unknown' }).success, false);
});

test('agent response schemas accept AgentCard list and mutation payloads', () => {
  const card = {
    id: 'agent-1',
    projectId: 'proj-1',
    revisionId: 'rev-1',
    archived: false,
    version: 3,
    config: {
      name: 'Code Reviewer',
      description: 'Reviews diffs',
      instructions: 'Focus on correctness.',
      starters: ['Review current branch'],
      mode: 'readonly' as const,
      capabilities: ['read' as const, 'search' as const],
      skills: [{ id: 'skill-1', version: 1, activation: 'auto' as const }],
      mcp: [{ id: 'mcp-1', version: 2, tools: ['read'] }],
    },
    issues: [],
  };

  assert.equal(agentsResponseSchema.parse({ items: [card] }).items[0]?.id, 'agent-1');
  assert.equal(agentMutationResponseSchema.parse({ agent: card }).agent.version, 3);
  assert.equal(agentMutationResponseSchema.safeParse({ agent: { id: 'broken' } }).success, false);
});

test('configInfoSchema accepts persisted gateway, provider, search, and voice STT configs without strict form rules', () => {
  const payload = {
    config: {
      gateway: 'http://127.0.0.1:8787',
      managedGateway: true,
      shuntEnabled: true,
      magpieEnabled: false,
      providers: [
        {
          id: 'corp-gateway',
          name: 'Corporate Relay',
          protocol: 'openai-chat' as const,
          baseUrl: 'http://internal-proxy.local:8080/v1',
          models: ['gpt-4o'],
        },
      ],
      webSearch: {
        provider: 'searxng' as const,
        searxngUrl: 'http://searx.internal:8080',
        preferredDomains: ['docs.python.org'],
      },
      voiceStt: {
        protocol: 'openai-whisper' as const,
        baseUrl: 'http://whisper.internal:9000/v1',
        language: 'zh-CN',
      },
      model: 'claude-sonnet-4-5',
      effort: 'medium' as const,
      limitExecution: true,
      maxTurns: 20,
      timeoutMs: 120000,
    },
    capabilities: { commands: true, nativeExecution: true },
    connection: { available: true, message: '本机网关可访问' },
    providerSecrets: { 'corp-gateway': true },
    webSearchSecrets: { tavily: false, brave: true },
    voiceSttSecret: false,
    voiceSttProviders: [{ id: 'corp-gateway', name: 'Corporate Relay', protocol: 'openai-chat' }],
    hostedSearchProviders: [],
    managedGateway: {
      configPath: '/tmp/shunt/config.json',
      accountPresent: true,
      externalGateway: 'http://127.0.0.1:8787',
    },
  };

  const parsed = configInfoSchema.parse(payload);
  assert.equal(parsed.config.providers?.[0]?.enabled, true);
  assert.equal(parsed.config.providers?.[0]?.authScheme, 'bearer');
  assert.equal(parsed.config.providers?.[0]?.discovery, 'openai-models');
  assert.equal(parsed.managedGateway?.accountPresent, true);
  assert.equal(configInfoSchema.safeParse({ config: {} }).success, false);
});
