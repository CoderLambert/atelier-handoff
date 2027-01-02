/**
 * @file Phase 1 验证：受控模式收口为原生 Read/Glob/Grep、PreToolUse 路径/敏感文件硬守卫、保留 mcp__atelier__web_fetch 及 Skill 绑定兼容映射。
 * @implementation 覆盖 validateControlledSearchArgs 安全矩阵、历史 list_files/search_files 绑定向 Glob/Grep 归一化，以及受控模式真实 SDK E2E 拦截实测。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { validateControlledSearchArgs } from '#server/infra/attachments/files.js';
import {
  readSkillToolBindings,
  resolveBuiltinSkillTool,
  saveSkillToolBindings,
} from '#server/infra/skills/tool-bindings.js';
import {
  buildRunSdkToolOptions,
  buildSubagentToolLists,
} from '#server/modules/runs/sdk/tool-options.js';
import { registerSkillBindings } from '#server/modules/runs/mcp-tools/extension-tools.js';
import { Store } from '#server/store.js';
import { AppError, emptyDraft, now } from '#shared/types.js';
import { seedLegacySkill } from '../fixtures/legacy-skill.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

const requestSchema = z.object({
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  tools: z.array(z.object({ name: z.string() })),
});

const toolResultSchema = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.unknown(),
  is_error: z.boolean().optional(),
});

test('validateControlledSearchArgs enforces workspace boundaries, symlinks, hardlinks, and sensitive paths for Glob and Grep', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-phase1-guard-'));
  const project = join(root, 'project');
  const outside = join(root, 'outside');
  try {
    await mkdir(join(project, 'src'), { recursive: true });
    await mkdir(join(project, '.git'), { recursive: true });
    await mkdir(join(project, '.claude', 'rules'), { recursive: true });
    await mkdir(join(project, 'node_modules', 'pkg'), { recursive: true });
    await mkdir(outside, { recursive: true });

    await writeFile(join(project, 'src', 'app.ts'), 'export const ok = 1;\n', 'utf8');
    await writeFile(join(project, '.env'), 'SECRET=1\n', 'utf8');
    await writeFile(join(project, '.claude', 'settings.json'), '{"hooks":{}}\n', 'utf8');
    await writeFile(join(project, '.claude', 'rules', 'style.md'), '# style\n', 'utf8');
    await writeFile(join(outside, 'secret.txt'), 'OUTSIDE_SECRET\n', 'utf8');
    await symlink(outside, join(project, 'escape-dir'));
    await symlink(join(outside, 'secret.txt'), join(project, 'escape-file.txt'));
    await writeFile(join(project, 'src', 'linked-origin.ts'), 'export const x = 2;\n', 'utf8');
    await link(join(project, 'src', 'linked-origin.ts'), join(project, 'src', 'app-hardlink.ts'));

    // Valid Glob / Grep inputs
    await validateControlledSearchArgs(project, 'Glob', { pattern: '**/*.ts' });
    await validateControlledSearchArgs(project, 'Glob', { pattern: '*.ts', path: 'src' });
    await validateControlledSearchArgs(project, 'Glob', {
      pattern: '*.md',
      path: '.claude/rules',
    });
    await validateControlledSearchArgs(project, 'Grep', { pattern: 'ok', path: 'src' });
    await validateControlledSearchArgs(project, 'Grep', { pattern: 'ok', path: 'src/app.ts' });
    await validateControlledSearchArgs(project, 'Grep', {
      pattern: 'ok',
      path: 'src',
      glob: '*.ts',
    });
    // Single-level brace alternation stays valid (expanded for sensitive-name checks).
    await validateControlledSearchArgs(project, 'Glob', { pattern: 'src/*.{ts,md}' });
    await validateControlledSearchArgs(project, 'Grep', {
      pattern: 'ok',
      glob: 'src/*.{ts,md}',
    });

    // Glob path must be a directory (not a file)
    await assert.rejects(
      () => validateControlledSearchArgs(project, 'Glob', { pattern: '*', path: 'src/app.ts' }),
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_INPUT',
    );

    // Traversal, outside paths, symlinks, multi-hardlink, and sensitive paths/patterns
    const deniedCases: Array<['Glob' | 'Grep', Record<string, unknown>]> = [
      ['Glob', { pattern: '../*' }],
      ['Glob', { pattern: '/etc/*' }],
      ['Glob', { pattern: '~/.ssh/*' }],
      ['Glob', { pattern: '.env*' }],
      ['Glob', { pattern: '**/.git/**' }],
      ['Glob', { pattern: 'node_modules/**' }],
      ['Glob', { pattern: '.claude/settings.json' }],
      ['Glob', { pattern: '*', path: '../outside' }],
      ['Glob', { pattern: '*', path: outside }],
      ['Glob', { pattern: '*', path: 'escape-dir' }],
      ['Glob', { pattern: '*', path: '.git' }],
      ['Glob', { pattern: '*', path: 'node_modules' }],
      ['Grep', { pattern: 'SECRET', path: '../outside' }],
      ['Grep', { pattern: 'SECRET', path: 'escape-file.txt' }],
      ['Grep', { pattern: 'SECRET', path: 'src/app-hardlink.ts' }],
      ['Grep', { pattern: 'SECRET', path: '.env' }],
      ['Grep', { pattern: 'SECRET', path: '.claude/settings.json' }],
      ['Grep', { pattern: 'SECRET', glob: '../outside/*' }],
      ['Grep', { pattern: 'SECRET', glob: '.env*' }],
      ['Grep', { pattern: 'SECRET', glob: '**/.git/**' }],
      ['Glob', { pattern: '*', path: '.claude' }],
      ['Grep', { pattern: 'hooks', path: '.claude' }],
      ['Glob', { pattern: '[.]env' }],
      ['Glob', { pattern: '{.env,src}/*' }],
      ['Glob', { pattern: '**/.env.{local,prod}' }],
      ['Glob', { pattern: '{.git,src}/**' }],
      ['Grep', { pattern: 'SECRET', glob: '{.env,src}/*' }],
      // Nested or unbalanced brace groups are rejected before any downstream glob expansion.
      ['Glob', { pattern: '{{.en}v,x}' }],
      ['Glob', { pattern: '{src,{a,b}}/**' }],
      ['Glob', { pattern: 'a}{' }],
      ['Glob', { pattern: '{src,docs' }],
      ['Grep', { pattern: 'SECRET', glob: '{{a,b},c}/*' }],
    ];

    for (const [toolName, args] of deniedCases) {
      await assert.rejects(
        () => validateControlledSearchArgs(project, toolName, args),
        (error: unknown) => error instanceof AppError && error.code === 'PATH_DENIED',
        `Expected PATH_DENIED for ${toolName} ${JSON.stringify(args)}`,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('legacy list_files/search_files skill tool bindings normalize to Glob/Grep and remain persisted', async () => {
  assert.equal(resolveBuiltinSkillTool('list_files'), 'Glob');
  assert.equal(resolveBuiltinSkillTool('search_files'), 'Grep');
  assert.equal(resolveBuiltinSkillTool('Glob'), 'Glob');
  assert.equal(resolveBuiltinSkillTool('Grep'), 'Grep');
  assert.equal(resolveBuiltinSkillTool('publish_artifact'), 'publish_artifact');

  const folder = await mkdtemp(join(tmpdir(), 'atelier-phase1-bindings-'));
  const store = new Store(folder);
  try {
    const project = store.put('projects', {
      id: randomUUID(),
      name: 'Bindings',
      path: folder,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const skill = seedLegacySkill(store, project.id, {
      name: 'legacy-reader',
      enabled: true,
      body: '# Legacy Reader',
    });
    const legacy = [
      { kind: 'builtin' as const, name: 'list_dir', tool: 'list_files' as const },
      { kind: 'builtin' as const, name: 'find_text', tool: 'search_files' as const },
      { kind: 'builtin' as const, name: 'glob_new', tool: 'Glob' as const },
      { kind: 'builtin' as const, name: 'grep_new', tool: 'Grep' as const },
    ];
    assert.deepEqual(
      saveSkillToolBindings(store, project.id, skill.id, { bindings: legacy }),
      legacy,
    );
    assert.deepEqual(readSkillToolBindings(store, project.id, skill.id), legacy);
  } finally {
    store.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('controlled SDK tool options expose native Read/Glob/Grep and disallow native WebFetch', () => {
  const opts = buildRunSdkToolOptions({
    native: false,
    read: true,
    search: true,
    delegate: true,
    exploreTools: ['Glob', 'Grep', 'Read', 'mcp__atelier__web_fetch'],
    workerTools: ['Glob', 'Grep', 'Read', 'mcp__atelier__web_fetch'],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(opts.tools));
  assert.ok(opts.tools.includes('Read'));
  assert.ok(opts.tools.includes('Glob'));
  assert.ok(opts.tools.includes('Grep'));
  assert.ok(opts.disallowedTools?.includes('WebFetch'));

  const noSearch = buildRunSdkToolOptions({
    native: false,
    read: true,
    search: false,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(noSearch.tools));
  assert.ok(noSearch.tools.includes('Glob'));
  assert.ok(!noSearch.tools.includes('Grep'));

  const attachmentsOnly = buildRunSdkToolOptions({
    native: false,
    read: true,
    glob: false,
    search: false,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(Array.isArray(attachmentsOnly.tools));
  assert.ok(attachmentsOnly.tools.includes('Read'));
  assert.ok(!attachmentsOnly.tools.includes('Glob'));
  assert.ok(!attachmentsOnly.tools.includes('Grep'));

  const subagentTools = buildSubagentToolLists({
    native: false,
    canRead: true,
    canSearch: true,
    hasAttachments: false,
    mcpInputs: new Map([
      ['mcp__atelier__web_fetch', () => ({})],
      ['mcp__atelier__read_tool_output', () => ({})],
    ]),
  });
  assert.deepEqual(subagentTools.exploreTools, [
    'Glob',
    'Grep',
    'Read',
    'mcp__atelier__web_fetch',
    'mcp__atelier__read_tool_output',
  ]);
});

test(
  'controlled project-v1 real SDK E2E uses native Glob/Grep, retains mcp__atelier__web_fetch, and blocks outside/sensitive access in PreToolUse',
  { timeout: 45_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-phase1-sdk-e2e-'));
    const projectPath = join(root, 'project');
    const outsidePath = join(root, 'outside');
    await mkdir(join(projectPath, 'src'), { recursive: true });
    await mkdir(outsidePath, { recursive: true });
    await writeFile(
      join(projectPath, 'src', 'hello.ts'),
      'export const MAGIC = "PHASE1_OK";\n',
      'utf8',
    );
    await writeFile(join(projectPath, '.env'), 'ENV_SECRET_DO_NOT_LEAK=1\n', 'utf8');
    await writeFile(join(outsidePath, 'secret.txt'), 'OUTSIDE_SECRET_DO_NOT_LEAK\n', 'utf8');
    await symlink(outsidePath, join(projectPath, 'link-out'));

    const model = 'phase1-controlled-e2e';
    let round = 0;
    let firstTools: string[] = [];
    const receipts = new Map<string, z.infer<typeof toolResultSchema>>();
    const allWireBodies: string[] = [];

    const gateway = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const parsed = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const wire = JSON.stringify(parsed.messages);
      allWireBodies.push(wire);
      for (const message of parsed.messages) {
        if (!Array.isArray(message.content)) continue;
        for (const block of message.content) {
          const r = toolResultSchema.safeParse(block);
          if (r.success) receipts.set(r.data.tool_use_id, r.data);
        }
      }
      round += 1;
      if (round === 1) {
        firstTools = parsed.tools.map(({ name }) => name);
        sendModelReply(res, model, [
          { name: 'Glob', id: 'toolu_p1_glob_ok', input: { pattern: '**/*.ts', path: 'src' } },
          {
            name: 'Grep',
            id: 'toolu_p1_grep_ok',
            input: { pattern: 'PHASE1_OK', path: 'src', output_mode: 'content' },
          },
          { name: 'Glob', id: 'toolu_p1_glob_escape', input: { pattern: '*', path: '../outside' } },
          { name: 'Glob', id: 'toolu_p1_glob_symlink', input: { pattern: '*', path: 'link-out' } },
          { name: 'Grep', id: 'toolu_p1_grep_env', input: { pattern: 'ENV_SECRET', path: '.env' } },
        ]);
      } else {
        sendModelReply(res, model, 'PHASE1_E2E_COMPLETE');
      }
    });

    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');

    const store = new Store(join(root, 'data'));
    try {
      const runner = new AgentRunner(store, new PermissionService(store), new FileRecords(store));
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'phase1-e2e',
        path: projectPath,
        branch: 'main',
        available: true,
        createdAt: now(),
      });
      const session = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 'phase1-e2e',
        status: 'active',
        sdkSessionId: null,
        draft: emptyDraft(),
        createdAt: now(),
        updatedAt: now(),
      });
      const run = store.put('runs', {
        id: randomUUID(),
        sessionId: session.id,
        projectId: project.id,
        prompt: 'Inspect project files safely.',
        mode: 'readonly',
        executor: 'project-v1',
        status: 'queued',
        createdAt: now(),
        startedAt: null,
        endedAt: null,
        reason: null,
        error: null,
        retryOf: null,
        contextPaths: [],
        attachmentIds: [],
        plan: [],
        usage: null,
        config: {
          ...store.config(),
          gateway: `http://127.0.0.1:${address.port}`,
          model,
          limitExecution: true,
          maxTurns: 4,
          timeoutMs: 25_000,
        },
      });
      await runner.start(run, projectPath);

      assert.equal(store.get('runs', run.id).status, 'completed');
      // Native Read/Glob/Grep + controlled mcp__atelier__web_fetch present; legacy list_files/search_files & native WebFetch absent.
      assert.ok(firstTools.includes('Read'));
      assert.ok(firstTools.includes('Glob'));
      assert.ok(firstTools.includes('Grep'));
      assert.ok(firstTools.includes('mcp__atelier__web_fetch'));
      assert.ok(!firstTools.includes('mcp__atelier__list_files'));
      assert.ok(!firstTools.includes('mcp__atelier__search_files'));
      assert.ok(!firstTools.includes('WebFetch'));

      // Valid Glob & Grep succeeded
      assert.notEqual(receipts.get('toolu_p1_glob_ok')?.is_error, true);
      assert.match(JSON.stringify(receipts.get('toolu_p1_glob_ok')), /hello\.ts/u);
      assert.notEqual(receipts.get('toolu_p1_grep_ok')?.is_error, true);
      assert.match(JSON.stringify(receipts.get('toolu_p1_grep_ok')), /PHASE1_OK/u);

      // Escape, symlink, and .env were blocked by PreToolUse
      for (const blockedId of [
        'toolu_p1_glob_escape',
        'toolu_p1_glob_symlink',
        'toolu_p1_grep_env',
      ]) {
        assert.equal(
          receipts.get(blockedId)?.is_error,
          true,
          `Expected ${blockedId} to be blocked`,
        );
      }
      assert.equal(
        allWireBodies.some(
          (body) =>
            body.includes('OUTSIDE_SECRET_DO_NOT_LEAK') || body.includes('ENV_SECRET_DO_NOT_LEAK'),
        ),
        false,
        'Sensitive or outside-project contents must never reach the model',
      );
    } finally {
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  },
);

test('registerSkillBindings maps legacy list_files/search_files bindings to Glob/Grep and respects read/search capabilities', () => {
  const skill = {
    id: 'skill_legacy',
    projectId: 'proj_1',
    kind: 'skill' as const,
    name: 'legacy-skill',
    description: '',
    source: 'local',
    enabled: true,
    version: 1,
    body: '# Legacy',
  };
  const makeHost = (caps: Set<string>) =>
    ({
      run: { mode: 'readonly' },
      projectId: 'proj_1',
      skillBindings: [
        {
          skill,
          binding: { kind: 'builtin' as const, name: 'list_dir', tool: 'list_files' as const },
        },
        {
          skill,
          binding: { kind: 'builtin' as const, name: 'find_text', tool: 'search_files' as const },
        },
        {
          skill,
          binding: { kind: 'builtin' as const, name: 'pub', tool: 'publish_artifact' as const },
        },
      ],
      getExtension: () => skill,
      readSkillBindings: () => [],
      allowed: (cap: string) => caps.has(cap),
      verifyCurrent: () => {},
      verifyDispatch: async () => {},
      workingDirectory: '/tmp',
      toolSignal: () => new AbortController().signal,
      approve: async () => ({}),
      mcp: {},
    }) as unknown as Parameters<typeof registerSkillBindings>[0];

  const registration = {
    custom: () => {
      throw new Error('unexpected custom call');
    },
    mcpTools: [{ name: 'publish_artifact' }],
    path: z.string(),
    reason: z.string(),
  } as unknown as Parameters<typeof registerSkillBindings>[1];

  const allowedGuidance = registerSkillBindings(
    makeHost(new Set(['read', 'search'])),
    registration,
  );
  assert.deepEqual(allowedGuidance, [
    'legacy-skill / list_dir：使用已授权的 Glob。',
    'legacy-skill / find_text：使用已授权的 Grep。',
    'legacy-skill / pub：使用已授权的 publish_artifact。',
  ]);

  const restrictedGuidance = registerSkillBindings(makeHost(new Set(['read'])), registration);
  assert.deepEqual(restrictedGuidance, [
    'legacy-skill / list_dir：使用已授权的 Glob。',
    'legacy-skill / find_text：当前模式或项目授权下不可用。',
    'legacy-skill / pub：使用已授权的 publish_artifact。',
  ]);
});
