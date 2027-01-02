/**
 * @file 验证真实 Agent SDK 在桌面本机执行策略下使用原生工具。
 * @implementation 使用真实 SDK 和回环模型验证项目规则首次注入与续接去重、同轮读取结果交齐后编辑、原生工具回执和停滞提示。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { SkillInheritance, applySkillScope } from '../../server/infra/skills/inheritance.js';
import { Store } from '../../server/store.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { emptyDraft, now, type Run } from '../../shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';
import {
  controlledPresetSystemPrompt,
  hostEnvironment,
  nativeSdkOptions,
  projectInstructionContext,
} from '../../server/infra/agent/native-harness.js';

test('native tool environment takes the host PATH while pairing and service credentials stay with the runtime', () => {
  const env = hostEnvironment({
    PATH: '/test/bin',
    SHELL: '/bin/zsh',
    ATELIER_HOST_SECRET: 'fixture',
    ATELIER_MAGPIE_TOKEN: 'fixture',
  });
  assert.equal(env.PATH, '/test/bin');
  assert.equal(env.SHELL, '/bin/zsh');
  assert.equal(env.ATELIER_HOST_SECRET, undefined);
  assert.equal(env.ATELIER_MAGPIE_TOKEN, undefined);
});

test('hostEnvironment preserves session-addressing, XDG state, and locale variables when present', () => {
  const env = hostEnvironment(
    {
      LC_MESSAGES: 'zh_CN.UTF-8',
      XDG_STATE_HOME: '/home/dev/.local/state',
      XDG_RUNTIME_DIR: '/run/user/1000',
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
      DISPLAY: ':0',
      WAYLAND_DISPLAY: 'wayland-0',
      XAUTHORITY: '/run/user/1000/.mutter-Xwaylandauth.TEST',
      XDG_SESSION_TYPE: 'wayland',
      XDG_CURRENT_DESKTOP: 'GNOME',
      DESKTOP_SESSION: 'gnome',
    },
    'linux',
  );
  assert.equal(env.LC_MESSAGES, 'zh_CN.UTF-8');
  assert.equal(env.XDG_STATE_HOME, '/home/dev/.local/state');
  assert.equal(env.XDG_RUNTIME_DIR, '/run/user/1000');
  assert.equal(env.DBUS_SESSION_BUS_ADDRESS, 'unix:path=/run/user/1000/bus');
  assert.equal(env.DISPLAY, ':0');
  assert.equal(env.WAYLAND_DISPLAY, 'wayland-0');
  assert.equal(env.XAUTHORITY, '/run/user/1000/.mutter-Xwaylandauth.TEST');
  assert.equal(env.XDG_SESSION_TYPE, 'wayland');
  assert.equal(env.XDG_CURRENT_DESKTOP, 'GNOME');
  assert.equal(env.DESKTOP_SESSION, 'gnome');
});

test('hostEnvironment omits session-addressing variables in headless environments', () => {
  const env = hostEnvironment({ PATH: '/usr/bin' }, 'linux');
  assert.equal(env.XDG_RUNTIME_DIR, undefined);
  assert.equal(env.DBUS_SESSION_BUS_ADDRESS, undefined);
  assert.equal(env.DISPLAY, undefined);
  assert.equal(env.WAYLAND_DISPLAY, undefined);
  assert.equal(env.XAUTHORITY, undefined);
  assert.equal(env.XDG_SESSION_TYPE, undefined);
  assert.equal(env.XDG_CURRENT_DESKTOP, undefined);
  assert.equal(env.DESKTOP_SESSION, undefined);
  assert.equal(env.XDG_STATE_HOME, undefined);
  assert.equal(env.LC_MESSAGES, undefined);
});

test('hostEnvironment strips cloud credentials, API keys, and SSH agent sockets', () => {
  const env = hostEnvironment(
    {
      PATH: '/usr/bin',
      XDG_RUNTIME_DIR: '/run/user/1000',
      AWS_SECRET_ACCESS_KEY: 'aws-secret',
      OPENAI_API_KEY: 'sk-test',
      SSH_AUTH_SOCK: '/run/user/1000/ssh-agent.socket',
      ATELIER_HOST_SECRET: 'host-secret',
      ATELIER_MAGPIE_TOKEN: 'magpie-token',
      BASH_ENV: '/tmp/ambient-bash-env.sh',
      ENV: '/tmp/ambient-sh-env.sh',
    },
    'linux',
  );
  assert.equal(env.XDG_RUNTIME_DIR, '/run/user/1000');
  assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.SSH_AUTH_SOCK, undefined);
  assert.equal(env.ATELIER_HOST_SECRET, undefined);
  assert.equal(env.ATELIER_MAGPIE_TOKEN, undefined);
  assert.equal(env.BASH_ENV, undefined);
  assert.equal(env.ENV, undefined);
});

test('native and controlled system prompts enforce exhaustive discovery and error-not-absence discipline', () => {
  const nativePrompt = nativeSdkOptions().systemPrompt;
  const controlledPrompt = controlledPresetSystemPrompt({
    today: '2026-12-09',
    approvalInstruction: '',
    delegate: false,
    planGuidance: '',
  });
  for (const prompt of [nativePrompt, controlledPrompt]) {
    assert.ok(prompt && typeof prompt === 'object' && 'append' in prompt);
    const append = prompt.append ?? '';
    assert.ok(append.includes('穷举类任务'), 'prompt distinguishes exhaustive discovery tasks');
    assert.ok(append.includes('2>/dev/null'), 'prompt warns against swallowing discovery errors');
    assert.ok(append.includes('未查明'), 'prompt distinguishes command failure from absence');
  }
});

test('project instructions preserve the import when the complete AGENTS file exceeds the inline budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-native-instructions-'));
  try {
    await writeFile(join(root, 'CLAUDE.md'), '@AGENTS.md\n@extra.md');
    assert.ok(
      projectInstructionContext(root).includes('@AGENTS.md'),
      'missing target retains its import',
    );
    const agents = 'First rule.\n' + 'x'.repeat(16_384) + '\nFinal rule.';
    await writeFile(join(root, 'AGENTS.md'), agents);
    const excerpt = projectInstructionContext(root);
    assert.ok(excerpt.includes('AGENTS.md（节选'));
    assert.ok(excerpt.includes('First rule.'));
    assert.ok(excerpt.includes('@AGENTS.md'));
    assert.ok(excerpt.includes('@extra.md'));
    assert.ok(!excerpt.includes('Final rule.'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test(
  'real SDK receives project rules without a duplicate import and executes native tools',
  { skip: process.platform !== 'linux', timeout: 40_000 },
  async (context) => {
    const epoch = Date.now();
    context.mock.timers.enable({ apis: ['Date'], now: epoch });
    const root = await mkdtemp(join(tmpdir(), 'atelier-native-'));
    const projectPath = join(root, 'project');
    const sibling = join(root, 'sibling.txt');
    const releaseNote = join(projectPath, '.git/info/exclude');
    const model = 'fixture-native';
    const marker = randomUUID();
    const releaseMarker = randomUUID();
    const schema = z.object({
      messages: z.array(z.unknown()),
      tools: z.array(z.object({ name: z.string() })),
      system: z.array(z.object({ text: z.string().optional() })).optional(),
      tool_choice: z.object({ disable_parallel_tool_use: z.boolean().optional() }).optional(),
    });
    const errors: string[] = [];
    let stage = 0;
    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const body = schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        const text = JSON.stringify(body.messages);
        if (++stage === 1) {
          for (const name of ['Read', 'Edit', 'Bash'])
            assert.ok(
              body.tools.some((tool) => tool.name === name),
              name,
            );
          assert.equal(text.split('NATIVE_PROJECT_INSTRUCTION').length - 1, 1);
          assert.doesNotMatch(JSON.stringify(body.tools), /Use for fixture checks/);
          assert.ok(text.includes('NATIVE_AGENTS_TAIL'), 'rules past 8 KiB reach the model');
          assert.ok(text.includes('NATIVE_IMPORTED_RULE'), 'another SDK import still resolves');
          const system = body.system?.map(({ text: section }) => section).join('\n') ?? '';
          assert.ok(/互不依赖的只读检查.*同一轮/u.test(system), 'batch independent reads');
          assert.ok(system.includes('已有且仍有效的结果'), 'reuse current evidence');
          assert.ok(/依赖前一步结果.*等前置步骤完成/u.test(system), 'wait for dependencies');
          assert.notEqual(body.tool_choice?.disable_parallel_tool_use, true);
          sendModelReply(res, model, [
            { name: 'Read', id: 'toolu_native_read', input: { file_path: sibling } },
            { name: 'Read', id: 'toolu_release_read', input: { file_path: releaseNote } },
          ]);
        } else if (stage === 2) {
          const results = JSON.stringify(body.messages.at(-1));
          assert.ok(results.includes(marker), 'read returns the sibling file');
          assert.ok(results.includes(releaseMarker), 'same request carries the second read result');
          sendModelReply(res, model, [
            {
              name: 'Edit',
              id: 'toolu_native_edit',
              input: { file_path: sibling, old_string: marker, new_string: 'changed in fixture' },
            },
            {
              name: 'Edit',
              id: 'toolu_native_git_edit',
              input: { file_path: releaseNote, old_string: releaseMarker, new_string: '/fixture/' },
            },
          ]);
        } else if (stage >= 3 && stage <= 5) {
          context.mock.timers.setTime(epoch + (stage - 3) * 31_000);
          assert.equal(await readFile(sibling, 'utf8'), 'changed in fixture\n');
          assert.equal(await readFile(releaseNote, 'utf8'), '/fixture/\n');
          sendModelReply(res, model, [
            {
              name: 'Bash',
              id: `toolu_native_bash_${stage}`,
              input: { command: 'pwd', description: 'Read fixture working directory' },
            },
          ]);
        } else if (stage === 6) {
          assert.ok(text.includes(projectPath));
          assert.ok(
            text.includes('当前分支多次运行相同 Bash 命令'),
            'SDK returns repeated-output feedback to the model',
          );
          sendModelReply(res, model, [
            {
              name: 'Skill',
              id: 'toolu_skill',
              input: { skill: 'workspace-skills:fixture-check' },
            },
          ]);
        } else if (stage === 7) {
          assert.ok(
            !text.includes('NATIVE_SKILL_BODY'),
            'project Skill must not load even after an explicit SDK tool attempt',
          );
          sendModelReply(res, model, 'Fixture verified.');
        } else if (stage === 8) {
          const latestUser = JSON.stringify(body.messages.at(-1));
          assert.equal(
            text.split('NATIVE_PROJECT_INSTRUCTION').length - 1,
            1,
            'resumed run must not re-inject duplicate project instructions',
          );
          assert.ok(
            !latestUser.includes('项目协作说明'),
            'resumed user prompt omits project instructions block',
          );
          sendModelReply(res, model, 'Resumed reply.');
        } else {
          assert.equal(
            text.split('NATIVE_PROJECT_INSTRUCTION').length - 1,
            1,
            'restarted SDK context re-injects project instructions once',
          );
          sendModelReply(res, model, 'Restarted reply.');
        }
      } catch (error) {
        errors.push(String(error));
        res.writeHead(400).end(
          JSON.stringify({
            type: 'error',
            error: { type: 'invalid_request_error', message: 'Fixture assertion failed' },
          }),
        );
      }
    });
    await mkdir(join(projectPath, '.claude/skills/fixture-check'), { recursive: true });
    await writeFile(
      join(projectPath, '.claude/skills/fixture-check/SKILL.md'),
      '---\nname: fixture-check\ndescription: Use for fixture checks\n---\nNATIVE_SKILL_BODY\n',
    );
    await writeFile(
      join(projectPath, 'AGENTS.md'),
      'NATIVE_PROJECT_INSTRUCTION\n' +
        'Keep changes in this fixture.\n'.repeat(300) +
        'NATIVE_AGENTS_TAIL\n',
    );
    await writeFile(join(projectPath, 'CLAUDE.md'), '@AGENTS.md\n@./AGENTS.md\n@extra.md');
    await writeFile(join(projectPath, 'extra.md'), 'NATIVE_IMPORTED_RULE\n');
    await mkdir(join(projectPath, '.git/info'), { recursive: true });
    await writeFile(sibling, marker + '\n');
    await writeFile(releaseNote, releaseMarker + '\n');
    await new Promise<void>((done) => gateway.listen(0, '127.0.0.1', done));
    const address = gateway.address();
    assert.ok(address && typeof address !== 'string');
    const store = new Store(join(root, 'data'));
    const runner = new AgentRunner(store, new PermissionService(store), new FileRecords(store));
    try {
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'Fixture',
        path: projectPath,
        branch: '',
        available: true,
        createdAt: now(),
      });
      const session = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 'Fixture',
        status: 'active',
        sdkSessionId: null,
        draft: emptyDraft(),
        createdAt: now(),
        updatedAt: now(),
      });
      const run: Run = store.put('runs', {
        id: randomUUID(),
        projectId: project.id,
        sessionId: session.id,
        prompt: 'Verify the fixture.',
        executor: 'native-v1',
        mode: 'edit',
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
          gateway: `http://127.0.0.1:${address.port}`,
          model,
          limitExecution: true,
          maxTurns: 8,
          timeoutMs: 25_000,
        },
      });
      const inheritance = new SkillInheritance(store.skillInheritance, join(root, 'empty-home'));
      const snapshot = inheritance.snapshot(
        { projectId: project.id, sessionId: session.id, native: true },
        true,
      );
      const { skills } = applySkillScope(
        snapshot,
        { prompt: run.prompt, mcp: [], used: [] },
        [],
        [],
        run.prompt,
      );
      await runner.start(run, run.prompt, [], skills);
      assert.deepEqual(errors, []);
      const finished = store.get('runs', run.id);
      assert.equal(finished.status, 'completed', finished.error ?? undefined);
      assert.equal(stage, 7, 'context summary issues no model or token-count requests');
      const contextUsage = finished.contextUsage;
      assert.ok(contextUsage);
      assert.equal(contextUsage.sdkSessionId, store.get('sessions', session.id).sdkSessionId);
      assert.ok(contextUsage.windowTokens > 0);
      assert.ok(contextUsage.categories.some(({ kind }) => kind === 'used'));
      assert.deepEqual(contextUsage.requestUsage, {
        inputTokens: 12,
        outputTokens: 8,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
      });
      assert.deepEqual(store.sessionSnapshots.read(session.id).runs[0]?.contextUsage, contextUsage);
      assert.equal(store.list('permissions').length, 0);
      assert.deepEqual(
        store.list('tools').map(({ name, status }) => [name, status]),
        [
          ['Read', 'succeeded'],
          ['Read', 'succeeded'],
          ['Edit', 'succeeded'],
          ['Edit', 'succeeded'],
          ['Bash', 'succeeded'],
          ['Bash', 'succeeded'],
          ['Bash', 'succeeded'],
        ],
      );
      // Resumed run in the same SDK session must not duplicate AGENTS.md / CLAUDE.md
      const resumedRun: Run = store.put('runs', {
        ...run,
        id: randomUUID(),
        prompt: 'Follow up on the resumed session.',
        status: 'queued',
        createdAt: now(),
        startedAt: null,
        endedAt: null,
        reason: null,
        error: null,
      });
      await runner.start(resumedRun, resumedRun.prompt, [], skills);
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', resumedRun.id).status, 'completed');
      assert.equal(stage, 8);
      // Restarted SDK context (e.g. after stop clears sdkConfigKey) must re-inject project instructions
      store.update('sessions', session.id, { sdkConfigKey: undefined });
      const restartedRun: Run = store.put('runs', {
        ...run,
        id: randomUUID(),
        prompt: 'Continue after context restart.',
        status: 'queued',
        createdAt: now(),
        startedAt: null,
        endedAt: null,
        reason: null,
        error: null,
      });
      await runner.start(restartedRun, restartedRun.prompt, [], skills);
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', restartedRun.id).status, 'completed');
      assert.equal(stage, 9);
    } finally {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((done) => gateway.close(() => done()));
      await rm(root, { recursive: true, force: true });
    }
  },
);

test('hostEnvironment injects non-interactive anti-hang variables for agent commands', () => {
  const env = hostEnvironment({ PATH: '/usr/bin' }, 'linux');
  assert.equal(env.PAGER, 'cat');
  assert.equal(env.GIT_PAGER, 'cat');
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(env.GIT_EDITOR, 'true');
  assert.equal(env.GIT_ASKPASS, '');
  assert.equal(env.GH_PROMPT_DISABLED, '1');
  assert.equal(env.PYTHONUNBUFFERED, '1');
});

test('hostEnvironment preserves explicit caller overrides for anti-hang variables including empty string', () => {
  const env = hostEnvironment(
    {
      PATH: '/usr/bin',
      PAGER: 'less -FRX',
      GIT_PAGER: '',
      GIT_TERMINAL_PROMPT: '1',
      GIT_EDITOR: 'vim',
      GIT_ASKPASS: '/usr/local/bin/askpass',
      GH_PROMPT_DISABLED: '0',
      PYTHONUNBUFFERED: '0',
    },
    'linux',
  );
  assert.equal(env.PAGER, 'less -FRX');
  assert.equal(env.GIT_PAGER, '');
  assert.equal(env.GIT_TERMINAL_PROMPT, '1');
  assert.equal(env.GIT_EDITOR, 'vim');
  assert.equal(env.GIT_ASKPASS, '/usr/local/bin/askpass');
  assert.equal(env.GH_PROMPT_DISABLED, '0');
  assert.equal(env.PYTHONUNBUFFERED, '0');
});
