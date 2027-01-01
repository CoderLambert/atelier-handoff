/**
 * @file 验证核心前端响应契约 Schema 对服务端真实载荷与兼容边界的解析行为。
 * @implementation 覆盖本机引擎、旧会话、云端轮次及其他前端响应契约的解析边界。
 * @updated 2027-01-02T01:20:33+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localEnginesSchema } from '@shared/sessions/interop/local';
import {
  cloudTurnResponseSchema,
  cloudTurnStatusResponseSchema,
} from '@shared/desktop/cloud-sessions';
import {
  agentMutationResponseSchema,
  agentsResponseSchema,
  extensionSchema,
  extensionsResponseSchema,
  mcpTestResultSchema,
  publicImportExtensionResponseSchema,
} from '@shared/types';
import { extensionMutationItemResponseSchema } from '@/use-query/extensions/use-extension-mutation';
import { lspDocumentHighlightSchema } from '@shared/lsp';
import { PLUGIN_WS_SUBPROTOCOL, pluginWsTicketResponseSchema } from '@shared/plugins';
import { subagentManageResponseSchema } from '@shared/subagents/manage';
import { lspDocumentHighlightsResponseSchema } from '../lsp';
import { historyResponseSchema, historyVerifiedResponseSchema } from '../memory-history';
import { curatorResponseSchema } from '../curator';
import { skillEvolutionResponseSchema } from '../skill-evolution';
import { experienceViewResponseSchema } from '../memory-experience';
import { learningViewResponseSchema } from '../memory-learning';
import { personalMemoryResponseSchema, personalPreviewResponseSchema } from '../personal-memory';
import { ruleReviewPreviewResponseSchema, ruleReviewResultResponseSchema } from '../rule-review';
import { configInfoSchema } from '../types';
import {
  attachmentResponseSchema,
  projectResponseSchema,
  runResponseSchema,
  runsPageSchema,
} from '../schemas';
import {
  decidePlanResponseSchema,
  sendSessionMessageResultSchema,
  sessionResponseSchema,
  sessionWorkspaceResponseSchema,
  bootstrapSchema,
  snapshotSchema,
} from '../session-schemas';

test('native agent receipts retain source bytes, allow empty withdrawals, and retain future fields', () => {
  const source = {
    markdown: '---\r\nname: audit\r\ndescription: Read\r\n---\r\nRead files.',
    version: 'a'.repeat(64),
    withdrawal: 'none',
    nextField: 'extension',
  };
  assert.deepEqual(subagentManageResponseSchema.parse(source), source);
  assert.deepEqual(subagentManageResponseSchema.parse({ markdown: '' }), { markdown: '' });
  assert.equal(
    subagentManageResponseSchema.safeParse({ ...source, withdrawal: 'true' }).success,
    false,
  );
});

test('cloud turn responses support missing bindings and retain additional response fields', () => {
  const turn = {
    turnId: 'turn-1',
    requestId: 'request-1',
    branchName: 'fixture',
    status: 'preparing',
    turnCount: 1,
    futureMetadata: { observedAt: 123 },
  };
  assert.deepEqual(cloudTurnResponseSchema.parse({ turn }), { turn });
  assert.deepEqual(cloudTurnStatusResponseSchema.parse({ turns: [] }), { turns: [] });
  assert.equal(
    cloudTurnStatusResponseSchema.safeParse({ turns: [{ ...turn, status: 'unknown' }] }).success,
    false,
  );
});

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

test('Run, Project, and Attachment response schemas accept full and legacy payloads', () => {
  const run = {
    id: 'run-1',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    prompt: 'Fix the failing test',
    status: 'completed' as const,
    mode: 'edit' as const,
    executor: 'project-v1' as const,
    approvalMode: 'auto_edits' as const,
    createdAt: '2026-12-14T06:00:00Z',
    startedAt: '2026-12-14T06:00:01Z',
    endedAt: '2026-12-14T06:01:00Z',
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: ['src/app.ts'],
    attachmentIds: ['att-1'],
    plan: [{ id: 'step-1', content: 'Run tests', status: 'completed' as const }],
    usage: {
      model: 'claude-sonnet-4-5',
      inputTokens: 1200,
      outputTokens: 300,
      cacheReadTokens: 800,
      cacheCreationTokens: 0,
      sdkEstimateUsd: 0.01,
      costEstimateUsd: null,
      pricingBasis: 'unknown' as const,
      complete: true,
    },
    runScope: { kind: 'workspace' as const, projectId: 'proj-1', worktreeId: null },
    livePlan: {
      phase: 'ended' as const,
      revisions: [
        {
          revision: 'legacy-non-uuid-rev',
          title: 'Plan v1',
          state: 'approved' as const,
          createdAt: '2026-12-14 06:00:00',
        },
      ],
    },
    transcript: {
      version: 1 as const,
      notices: [
        {
          order: 1,
          at: '2026-12-14T06:00:02Z',
          kind: 'api_retry' as const,
          attempt: 1,
          maxRetries: 3,
        },
      ],
    },
    advisor: {
      id: 'adv-1',
      name: 'Architect',
      mode: 'advisory' as const,
      hash: 'abc123',
      members: [{ id: 'm1', name: 'Security' }],
    },
    scheduleMeta: {
      taskId: 'sched-1',
      taskName: 'Nightly Check',
      triggerKind: 'scheduled' as const,
      scheduledFor: '2026-12-14 00:00:00',
    },
    config: {
      gateway: 'http://127.0.0.1:8787',
      model: 'claude-sonnet-4-5',
      maxTurns: 20,
      timeoutMs: 120000,
    },
  };

  assert.equal(runResponseSchema.parse({ run }).run.id, 'run-1');
  assert.equal(runsPageSchema.parse({ items: [run], total: 1, nextOffset: null }).total, 1);
  assert.equal(runResponseSchema.safeParse({ run: { id: 'broken' } }).success, false);

  const project = {
    id: 'proj-1',
    name: 'atelier-handoff',
    path: '/workspace/atelier-handoff',
    branch: 'feat/chat-json-render',
    available: true,
    createdAt: '2026-12-01T00:00:00Z',
    desktopBrowser: { enabled: true, revision: 'r1' },
  };
  assert.equal(projectResponseSchema.parse({ project }).project.name, 'atelier-handoff');

  const attachment = {
    id: 'att-1',
    sessionId: 'sess-1',
    name: 'spec.pdf',
    mime: 'application/pdf',
    size: 4096,
    status: 'ready' as const,
    createdAt: '2026-12-14T06:00:00Z',
  };
  assert.equal(attachmentResponseSchema.parse({ attachment }).attachment.size, 4096);
});

test('entity wire schemas preserve forward-compatible fields and gracefully ignore malformed run telemetry', () => {
  const packagedSkill = {
    id: 'ext-skill-pkg',
    projectId: '__global__',
    kind: 'skill' as const,
    name: 'packaged-skill',
    description: 'Packaged',
    source: 'github',
    enabled: true,
    version: 1,
    body: '# Packaged',
    supported: true,
    userInvocable: true,
    packageManifest: {
      digest: 'abc123',
      files: ['SKILL.md', 'scripts/run.py'],
      executables: ['scripts/run.py'],
    },
  };
  const parsedSkill = extensionSchema.parse(packagedSkill);
  assert.deepEqual(
    'packageManifest' in parsedSkill ? parsedSkill.packageManifest : undefined,
    packagedSkill.packageManifest,
  );

  const runWithLegacyTelemetry = {
    id: 'run-legacy-telemetry',
    sessionId: 'sess-1',
    projectId: null,
    prompt: 'hello',
    status: 'completed' as const,
    mode: 'readonly' as const,
    createdAt: '2026-12-14T06:00:00Z',
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    contextUsage: { legacyBroken: true },
    resolvedContext: { legacyBroken: true },
    requestTiming: { legacyBroken: true },
    config: {
      gateway: 'http://127.0.0.1:8787',
      model: 'claude-sonnet-4-5',
      maxTurns: 20,
      timeoutMs: 120000,
    },
  };
  const parsedRun = runResponseSchema.parse({ run: runWithLegacyTelemetry }).run;
  assert.equal(parsedRun.contextUsage, undefined);
  assert.equal(parsedRun.resolvedContext, undefined);
  assert.equal(parsedRun.requestTiming, undefined);
});

test('Session, Snapshot, and message command response schemas accept full and legacy payloads', () => {
  const session = {
    id: 'sess-1',
    projectId: 'proj-1',
    agentRevisionId: 'rev-1',
    fork: {
      sourceSessionId: 'sess-0',
      sourceMessageId: 'msg-0',
      sourceTitle: 'Original',
      kind: 'rewind' as const,
    },
    planMode: { mode: 'on' as const, pending: 'off' as const, version: 'legacy-non-uuid' },
    title: 'Feature work',
    status: 'active' as const,
    sdkSessionId: 'sdk-1',
    sdkCostTotal: 0.42,
    sdkMode: 'edit' as const,
    sdkConfigKey: 'cfg-1',
    createdAt: '2026-12-14T06:00:00Z',
    updatedAt: '2026-12-14T06:05:00Z',
    draft: {
      text: 'Continue /review',
      composerReferences: [
        { kind: 'skill' as const, text: '/review', start: 9, end: 16, id: 'ext-1', version: 1 },
      ],
      messageQuotes: [
        {
          id: 'q-1',
          text: 'quoted',
          file: { path: 'src/app.ts', startLine: 1, endLine: 3, version: 'worktree' as const },
        },
      ],
      contextPaths: ['src/app.ts'],
      attachmentIds: ['att-1'],
      mode: 'edit' as const,
      approvalMode: 'auto_edits' as const,
      executionPreference: 'native-v1' as const,
      model: 'claude-sonnet-4-5',
      effort: 'high' as const,
      extensionSelections: [{ id: 'ext-1', version: 1 }],
      advisorId: 'eng-architect',
    },
    extraServerField: 'preserved',
  };

  const parsedSession = sessionResponseSchema.parse({ session }).session;
  assert.equal(parsedSession.id, 'sess-1');
  assert.equal(parsedSession.engine, undefined);
  assert.equal(
    sessionResponseSchema.parse({ session: { ...session, engine: 'codex' } }).session.engine,
    'codex',
  );
  assert.equal(
    sessionResponseSchema.safeParse({ session: { ...session, engine: 'other' } }).success,
    false,
  );
  assert.equal(
    'extraServerField' in parsedSession ? parsedSession.extraServerField : undefined,
    'preserved',
  );

  const workspace = {
    id: 'wt-1',
    path: '/tmp/wt-1',
    branch: 'feat/test',
    mode: 'linked' as const,
    state: 'ready' as const,
  };
  assert.equal(
    sessionWorkspaceResponseSchema.parse({ session, workspace }).workspace.branch,
    'feat/test',
  );

  const queuedMessage = {
    id: 'qmsg-1',
    text: 'follow up',
    createdAt: '2026-12-14T06:06:00Z',
    error: null,
    insertion: 'live' as const,
    delivery: 'waiting' as const,
  };
  assert.equal(sendSessionMessageResultSchema.parse({ queuedMessage }).queuedMessage?.id, 'qmsg-1');
  assert.equal('ok' in decidePlanResponseSchema.parse({ ok: true }), true);

  const snapshot = {
    canFork: false as const,
    workspace,
    agent: {
      id: 'agent-1',
      revisionId: 'rev-1',
      name: 'Reviewer',
      version: 2,
      capabilities: ['read' as const, 'search' as const],
      canUpgrade: true,
      mode: 'readonly' as const,
      starters: ['Check diff'],
      skills: [],
      mcp: [],
      issues: [],
    },
    session,
    messageQueue: { items: [queuedMessage], paused: false },
    project: {
      id: 'proj-1',
      name: 'Atelier',
      path: '/tmp/atelier',
      branch: 'main',
      available: true,
      createdAt: '2026-12-14T00:00:00Z',
    },
    messages: [
      {
        id: 'msg-1',
        sessionId: 'sess-1',
        runId: 'run-1',
        role: 'assistant' as const,
        text: 'Done',
        createdAt: '2026-12-14T06:01:00Z',
        transcriptOrder: 1,
        transcriptParts: [
          {
            order: 1,
            at: '2026-12-14T06:01:00Z',
            id: 'p-1',
            kind: 'text' as const,
            start: 0,
            end: 4,
          },
        ],
        forkAnchor: { sdkSessionId: 'sdk-1', messageId: 'm-1' },
      },
    ],
    inheritedMessages: [
      { id: 'msg-0', role: 'user' as const, text: 'Init', createdAt: '2026-12-14T05:59:00Z' },
    ],
    runs: [],
    tools: [
      {
        id: 'tool-1',
        runId: 'run-1',
        sessionId: 'sess-1',
        name: 'Bash',
        inputSummary: 'npm test',
        status: 'succeeded' as const,
        output: 'ok',
        startedAt: '2026-12-14T06:00:10Z',
        endedAt: '2026-12-14T06:00:12Z',
        bashExecution: {
          phase: 'stopped' as const,
          controllable: false,
          lastObservedAt: '2026-12-14T06:00:12Z',
        },
        bashLog: { status: 'complete' as const, bytes: 2, sourceBytes: 2 },
      },
    ],
    subagents: [
      {
        id: 'sub-1',
        runId: 'run-1',
        sessionId: 'sess-1',
        kind: 'explore' as const,
        title: 'Explore',
        status: 'completed' as const,
        summary: 'Found files',
        startedAt: '2026-12-14T06:00:05Z',
        endedAt: '2026-12-14T06:00:09Z',
      },
    ],
    permissions: [
      {
        id: 'perm-1',
        runId: 'run-1',
        sessionId: 'sess-1',
        toolCallId: 'tool-1',
        kind: 'command' as const,
        path: null,
        command: 'npm test',
        before: null,
        after: null,
        diff: '',
        baseFingerprint: null,
        version: 'v1',
        status: 'allowed' as const,
        createdAt: '2026-12-14T06:00:10Z',
        expiresAt: '2026-12-14T06:05:10Z',
        reason: 'Run tests',
      },
    ],
    artifacts: [
      {
        id: 'art-1',
        runId: 'run-1',
        sessionId: 'sess-1',
        projectId: 'proj-1',
        name: 'report.md',
        mime: 'text/markdown',
        size: 128,
        fingerprint: 'sha256:abc',
        availability: 'available' as const,
        createdAt: '2026-12-14T06:01:00Z',
      },
    ],
    attachments: [],
    events: [
      {
        id: 1,
        runId: 'run-1',
        sessionId: 'sess-1',
        seq: 1,
        type: 'run.completed',
        at: '2026-12-14T06:01:00Z',
        payload: { ok: true },
      },
    ],
    cursor: 1,
  };

  const parsedSnapshot = snapshotSchema.parse(snapshot);
  assert.equal(parsedSnapshot.canFork, false);
  assert.equal(parsedSnapshot.agent?.canUpgrade, true);
  assert.equal(parsedSnapshot.messageQueue?.items.length, 1);
  assert.equal(parsedSnapshot.tools[0]?.bashLog?.status, 'complete');
});

test('bootstrapSchema parses full bootstrap payload and preserves capabilities.sideChat', () => {
  const parsed = bootstrapSchema.parse({
    csrfToken: 'csrf-123',
    cursor: 42,
    workspaceLocation: '/workspace',
    workspaceLastSession: 'sess-1',
    projects: [],
    sessions: [],
    runs: [],
    artifacts: [],
    config: {
      gateway: 'http://127.0.0.1:8787',
      model: 'claude-sonnet-4-5',
      maxTurns: 20,
      timeoutMs: 120000,
    },
    capabilities: { commands: true, nativeExecution: true, sideChat: true },
    connection: { available: true, message: 'ready' },
    ticketsNeedsAttentionCount: 2,
  });

  assert.equal(parsed.csrfToken, 'csrf-123');
  assert.equal(parsed.cursor, 42);
  assert.equal((parsed.capabilities as Record<string, unknown>).sideChat, true);
  assert.equal(bootstrapSchema.safeParse({ csrfToken: 'only-token' }).success, false);
});

test('pluginWsTicketResponseSchema preserves forward-compatible fields with looseObject', () => {
  const parsed = pluginWsTicketResponseSchema.parse({
    ticket: 'a'.repeat(64),
    expiresAt: 1797520000000,
    protocol: PLUGIN_WS_SUBPROTOCOL,
    wsPath: '/api/plugins/community.ide/ws',
    futureField: 'preserved',
  });
  assert.equal(parsed.protocol, 'atelier.plugin.v1');
  assert.equal((parsed as Record<string, unknown>).futureField, 'preserved');
});

test('lspDocumentHighlightSchema and lspDocumentHighlightsResponseSchema validate ranges, kinds, and forward fields', () => {
  const parsed = lspDocumentHighlightsResponseSchema.parse({
    highlights: [
      { range: { line: 1, column: 2, endLine: 1, endColumn: 8 }, kind: 1, future: true },
      { range: { line: 3, column: 5, endLine: 3, endColumn: 11 }, kind: 2 },
      { range: { line: 4, column: 1, endLine: 4, endColumn: 7 } },
    ],
    extraMeta: 'ok',
  });
  assert.equal(parsed.highlights.length, 3);
  assert.equal((parsed.highlights[0] as Record<string, unknown>).future, true);
  assert.equal((parsed as Record<string, unknown>).extraMeta, 'ok');
  assert.equal(
    lspDocumentHighlightSchema.safeParse({
      range: { line: 0, column: 1, endLine: 1, endColumn: 2 },
      kind: 1,
    }).success,
    false,
  );
  assert.equal(
    lspDocumentHighlightSchema.safeParse({
      range: { line: 1, column: 1, endLine: 1, endColumn: 2 },
      kind: 4,
    }).success,
    false,
  );
});

test('logStreamMetaSchema and logStreamOutputPageSchema preserve forward-compatible fields with looseObject', async () => {
  const { logStreamMetaSchema, logStreamOutputPageSchema } = await import('@shared/log-streams');
  const meta = logStreamMetaSchema.parse({
    streamId: 'ls_1234567890abcdef',
    scopeKind: 'branch-task-verify',
    scopeId: 'w1:t1',
    title: 'Verify feat/a',
    status: 'running',
    steps: [
      {
        id: 'step-1',
        index: 0,
        total: 1,
        label: 'npm test',
        status: 'running',
        startOffset: 0,
        futureStepField: 'ok',
      },
    ],
    activeStepIndex: 0,
    totalChars: 42,
    truncated: false,
    createdAt: '2026-12-26T12:00:00Z',
    updatedAt: '2026-12-26T12:00:01Z',
    futureMetaField: 123,
  });
  assert.equal((meta as Record<string, unknown>).futureMetaField, 123);

  const page = logStreamOutputPageSchema.parse({
    streamId: 'ls_1234567890abcdef',
    text: 'hello\n',
    offset: 0,
    nextOffset: null,
    totalChars: 6,
    truncated: false,
    status: 'succeeded',
    eof: true,
    extra: 'kept',
  });
  assert.equal((page as Record<string, unknown>).extra, 'kept');
});

test('personal preferences preserve response extensions and reject unknown behaviors', () => {
  const profile = {
    revision: 1,
    projectRevision: 0,
    enabled: true,
    choices: ['research'],
    future: 1,
  };
  const preview = { available: true, choices: ['english'], future: 2 };
  assert.deepEqual(personalMemoryResponseSchema.parse(profile), profile);
  assert.deepEqual(personalPreviewResponseSchema.parse(preview), preview);
  assert.equal(
    personalMemoryResponseSchema.safeParse({ ...profile, choices: ['raw text'] }).success,
    false,
  );
  assert.equal(
    personalPreviewResponseSchema.safeParse({ ...preview, available: 0 }).success,
    false,
  );
});

test('rule review keeps extended evidence fields, rejecting duplicates and unknown judgments', () => {
  const revision = '4'.repeat(64);
  const item = {
    id: 'e1',
    source: 'AGENTS.md',
    scope: 'project',
    kind: 'project',
    paths: [],
    line: 2,
    excerpt: 'Use npm.',
    extra: 42,
  };
  const preview = {
    revision,
    partial: false,
    sensitive: false,
    model: 'default',
    evidence: [item],
    extra: 1,
  };
  const result = {
    revision,
    suggestion: 'Use npm.',
    findings: [{ evidenceId: 'e1', relation: 'duplicate', explanation: 'same tool', extra: 42 }],
    extra: 1,
  };
  assert.deepEqual(ruleReviewPreviewResponseSchema.parse(preview), preview);
  assert.deepEqual(ruleReviewResultResponseSchema.parse(result), result);
  assert.equal(
    ruleReviewPreviewResponseSchema.safeParse({ ...preview, evidence: [item, item] }).success,
    false,
  );
  assert.equal(
    ruleReviewResultResponseSchema.safeParse({
      ...result,
      findings: [{ ...result.findings[0], relation: 'write' }],
    }).success,
    false,
  );
});

test('project learning allows response metadata and rejects unknown behaviors', () => {
  const item = {
    choice: 'conclusion',
    sessions: 2,
    explicit: false,
    expiresAt: 123,
    signal: 'routine',
    extra: 1,
  };
  const data = {
    revision: 2,
    enabled: true,
    model: 'model',
    route: 'a'.repeat(64),
    reauthorize: false,
    remaining: 3,
    choices: [],
    candidates: [item],
    extra: 1,
  };
  assert.deepEqual(learningViewResponseSchema.parse(data), data);
  assert.equal(
    learningViewResponseSchema.safeParse({ ...data, choices: ['unsafe'] }).success,
    false,
  );
});

test('project experience decodes additional metadata but refuses unverified status', () => {
  const sample = { revision: 0, enabled: false, entries: [], extra: true };
  assert.deepEqual(experienceViewResponseSchema.parse(sample), sample);
  assert.equal(
    experienceViewResponseSchema.safeParse({ ...sample, entries: [{ status: 'assumed' }] }).success,
    false,
  );
});

test('skill evolution binds approval previews to a catalog digest', () => {
  const sample = { revision: 1, snapshot: '0'.repeat(64), proposals: [], history: [], extra: true };
  assert.deepEqual(skillEvolutionResponseSchema.parse(sample), sample);
  assert.equal(
    skillEvolutionResponseSchema.safeParse({ ...sample, snapshot: 'stale' }).success,
    false,
  );
});

test('knowledge review validates the complete report and bounded result kinds', () => {
  const sample = {
    revision: 0,
    snapshot: '1'.repeat(64),
    available: false,
    partial: false,
    findings: [],
    experiences: [],
    skills: [],
    extra: true,
  };
  assert.deepEqual(curatorResponseSchema.parse(sample), sample);
  assert.equal(
    curatorResponseSchema.safeParse({
      ...sample,
      findings: [{ kind: 'delete', left: 'a', right: 'b', pinned: false }],
    }).success,
    false,
  );
});

test('history reads tolerate metadata and require explicit source verification', () => {
  const view = { hits: [], next: { sessionId: 's', before: 17 }, partial: false, extra: 1 };
  assert.deepEqual(historyResponseSchema.parse(view), view);
  assert.equal(
    historyResponseSchema.safeParse({ ...view, hits: [{ kind: 'rule' }] }).success,
    false,
  );
  assert.equal(historyVerifiedResponseSchema.safeParse({ valid: false }).success, false);
  assert.deepEqual(historyVerifiedResponseSchema.parse({ valid: true, extra: true }), {
    valid: true,
    extra: true,
  });
});

test('local engine status keeps response extensions but requires explicit sign-in capability', () => {
  const entry = {
    engine: 'codex',
    source: 'automatic',
    installed: true,
    enabled: true,
    available: false,
    reason: 'login_required',
    models: [],
    loginPending: false,
    canLogin: true,
    extension: true,
  };
  const response = { engines: [entry], extension: true };
  assert.deepEqual(localEnginesSchema.parse(response), response);
  assert.equal(
    localEnginesSchema.safeParse({ engines: [{ ...entry, canLogin: undefined }] }).success,
    false,
  );
});
