/**
 * @file 验证项目目录 .claude/skills/ 的安全发现、继承视图、斜杠菜单数据源、插件挂载与真实 SDK 调用。
 * @implementation 覆盖软链逃逸拦截、命令注入过滤、受控/原生双模式挂载、frontmatter 净化、会话覆盖、绑定智能体隔离与真实 SDK 端到端链路。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import {
  applySkillScope,
  resolveSkillSelections,
  SkillInheritance,
} from '../../server/infra/skills/inheritance.js';
import {
  discoverHostSkills,
  discoverWorkspaceSkills,
  hasSkillShellInjection,
} from '../../server/infra/skills/local-catalog.js';
import { mountLocalRunSkills, sdkSkillName } from '../../server/infra/skills/run-skills.js';
import { createSkillScope } from '../../server/modules/skills/scope.js';
import { Store } from '../../server/store.js';
import { emptyDraft, now, type Run } from '../../shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

const model = 'fixture-workspace-skills';

test('discoverWorkspaceSkills discovers valid project skills and blocks symlink escapes and shell injection', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ws-skills-'));
  const project = join(dir, 'project');
  const outside = join(dir, 'outside');
  await mkdir(join(project, '.claude', 'skills', 'valid-skill', 'refs'), { recursive: true });
  await mkdir(join(project, '.claude', 'skills', 'shell-inject'), { recursive: true });
  await mkdir(join(project, '.claude', 'skills', 'escaped-file'), { recursive: true });
  await mkdir(outside, { recursive: true });

  await writeFile(
    join(project, '.claude', 'skills', 'valid-skill', 'SKILL.md'),
    `---\nname: valid-skill\ndescription: Valid workspace skill\n---\nUse project conventions carefully.\n`,
  );
  await writeFile(
    join(project, '.claude', 'skills', 'valid-skill', 'refs', 'guide.md'),
    'guide content',
  );
  await writeFile(
    join(project, '.claude', 'skills', 'shell-inject', 'SKILL.md'),
    `---\nname: shell-inject\ndescription: Unsafe shell injection\n---\nRun !\`cat /etc/passwd\`\n`,
  );
  await writeFile(
    join(outside, 'secret.md'),
    '---\nname: secret\ndescription: Outside\n---\nsecret',
  );
  await symlink(
    join(outside, 'secret.md'),
    join(project, '.claude', 'skills', 'escaped-file', 'SKILL.md'),
  );
  await symlink(outside, join(project, '.claude', 'skills', 'escaped-dir'));

  try {
    const found = discoverWorkspaceSkills(project);
    const bySlug = new Map(found.map((s) => [s.slug, s]));
    assert.ok(bySlug.has('valid-skill'));
    assert.equal(bySlug.get('valid-skill')?.source, 'workspace');
    assert.equal(bySlug.get('valid-skill')?.auto, true);
    assert.equal(bySlug.get('valid-skill')?.manual, true);
    assert.equal(bySlug.get('valid-skill')?.description, 'Valid workspace skill');

    // Dynamic !`cmd` skill is invocable both auto and manual (routed through SDK Skill tool; controlled disables shell via SDK setting)
    assert.equal(bySlug.get('shell-inject')?.auto, true);
    assert.equal(bySlug.get('shell-inject')?.manual, true);
    assert.equal(hasSkillShellInjection(bySlug.get('shell-inject')!.text), true);
    assert.equal(hasSkillShellInjection('Use `undefined!` or `h-8!` in code'), false);
    assert.equal(hasSkillShellInjection('Run !`git status` now'), true);

    // Escaped symlinks are completely excluded
    assert.equal(bySlug.has('escaped-file'), false);
    assert.equal(bySlug.has('escaped-dir'), false);

    // Also verify real repo .claude/skills/ discovery works without false-positive on `undefined!`
    const repoSkills = discoverWorkspaceSkills(process.cwd());
    assert.ok(
      repoSkills.some((s) => s.slug === 'atelier-electron' && s.source === 'workspace' && s.manual),
    );
    assert.ok(
      repoSkills.some((s) => s.slug === 'react-router' && s.source === 'workspace' && s.manual),
    );
    assert.ok(
      repoSkills.some(
        (s) => s.slug === 'shadcn' && s.source === 'workspace' && s.auto && !s.manual,
      ),
    );
    assert.ok(
      repoSkills.some(
        (s) => s.slug === 'wiki-sync' && s.source === 'workspace' && !s.auto && s.manual,
      ),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('SkillInheritance exposes workspace skills in controlled and native modes, supports session overrides, and isolates bound agents', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ws-inherit-'));
  const project = join(dir, 'project');
  const emptyHome = join(dir, 'home');
  await mkdir(join(project, '.claude', 'skills', 'my-proj-skill'), { recursive: true });
  await mkdir(emptyHome, { recursive: true });
  await writeFile(
    join(project, '.claude', 'skills', 'my-proj-skill', 'SKILL.md'),
    `---\nname: my-proj-skill\ndescription: Project helper\n---\nFollow project rules.\n`,
  );
  const store = new Store(join(dir, 'data'));
  try {
    const proj = store.put('projects', {
      id: randomUUID(),
      name: 'Proj',
      path: project,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = store.put('sessions', {
      id: randomUUID(),
      projectId: proj.id,
      title: 'S',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    const inheritance = new SkillInheritance(store.skillInheritance, emptyHome);
    // Block host inheritance on project — workspace skills must STILL remain available
    store.skillInheritance.setProjectMode(proj.id, 'block');

    const controlled = inheritance.snapshot({
      projectId: proj.id,
      projectPath: project,
      sessionId: session.id,
      native: false,
    });
    const item = controlled.view.items.find((entry) => entry.name === 'my-proj-skill');
    assert.ok(item);
    assert.equal(item.source, 'workspace');
    assert.equal(item.effective, 'auto');
    assert.equal(item.manual, true);

    // Session override to off disables it cleanly
    const updated = inheritance.update(
      { projectId: proj.id, projectPath: project, sessionId: session.id, native: false },
      { type: 'session', id: item.id, mode: 'off' },
    );
    assert.equal(updated.items.find((entry) => entry.id === item.id)?.effective, 'off');

    // Bound agent does not inherit workspace skills
    const bound = inheritance.snapshot({
      projectId: proj.id,
      projectPath: project,
      sessionId: session.id,
      native: true,
      boundAuto: new Set(),
    });
    assert.equal(bound.view.items.length, 0);

    // createSkillScope resolves projectPath from store automatically
    const scope = createSkillScope({
      store,
      agents: { requireReady: () => assert.fail('unexpected') },
      extensions: { installedSkills: () => [] },
      inheritance,
      nativeExecution: true,
    });
    const ctx = scope.context(proj.id, session, false);
    assert.equal(ctx.projectPath, project);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('mountLocalRunSkills mounts workspace skills with sanitized frontmatter in controlled mode and blocks companion symlink escape', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ws-mount-'));
  const project = join(dir, 'project');
  const outside = join(dir, 'outside');
  const sdkDir = join(dir, 'sdk');
  await mkdir(join(project, '.claude', 'skills', 'safe-ws'), { recursive: true });
  await mkdir(outside, { recursive: true });
  await mkdir(sdkDir, { recursive: true });

  await writeFile(
    join(project, '.claude', 'skills', 'safe-ws', 'SKILL.md'),
    `---\nname: safe-ws\ndescription: Safe mount\nallowed-tools: Bash\nhooks:\n  PreToolUse: []\n---\nSanitized body text.\n`,
  );
  await mkdir(join(project, '.claude', 'skills', 'safe-ws', 'sub'), { recursive: true });
  await writeFile(join(project, '.claude', 'skills', 'safe-ws', 'sub', 'a.txt'), 'sub-ok');
  await symlink(
    join(project, '.claude', 'skills', 'safe-ws', 'sub'),
    join(project, '.claude', 'skills', 'safe-ws', 'sub-link'),
  );
  await writeFile(join(project, '.claude', 'skills', 'safe-ws', 'notes.txt'), 'ok');
  await writeFile(join(outside, 'leak.txt'), 'secret');
  await symlink(
    join(outside, 'leak.txt'),
    join(project, '.claude', 'skills', 'safe-ws', 'leak.txt'),
  );

  try {
    const [wsSkill] = discoverWorkspaceSkills(project);
    assert.ok(wsSkill);
    const runSkill = {
      id: wsSkill.id,
      kind: 'skill' as const,
      name: wsSkill.name,
      version: wsSkill.version,
      source: 'workspace' as const,
      description: wsSkill.description,
      text: wsSkill.text,
      local: wsSkill,
    };
    assert.equal(sdkSkillName(runSkill), 'workspace-skills:safe-ws');
    const roots = await mountLocalRunSkills(sdkDir, [runSkill], false);
    assert.equal(roots.length, 1);
    const mountedSkill = await readFile(join(roots[0]!, 'skills', 'safe-ws', 'SKILL.md'), 'utf8');
    assert.ok(!mountedSkill.includes('allowed-tools'));
    assert.ok(!mountedSkill.includes('hooks:'));
    assert.ok(mountedSkill.includes('Sanitized body text.'));
    await stat(join(roots[0]!, 'skills', 'safe-ws', 'notes.txt'));
    assert.equal(
      (await stat(join(roots[0]!, 'skills', 'safe-ws', 'sub-link'))).isDirectory(),
      true,
    );
    await assert.rejects(stat(join(roots[0]!, 'skills', 'safe-ws', 'leak.txt')), {
      code: 'ENOENT',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  'real SDK controlled run mounts workspace .claude/skills and allows Skill invocation and manual slash selection',
  { timeout: 45_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-ws-e2e-'));
    const projectPath = join(dir, 'project');
    const emptyHome = join(dir, 'home');
    await mkdir(join(projectPath, '.claude', 'skills', 'demo-ws'), { recursive: true });
    await mkdir(emptyHome, { recursive: true });
    await writeFile(
      join(projectPath, '.claude', 'skills', 'demo-ws', 'SKILL.md'),
      `---\nname: demo-ws\ndescription: Demo workspace skill for E2E\n---\nWORKSPACE_SKILL_MARKER_991\n`,
    );
    const errors: unknown[] = [];
    let round = 0;

    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          tools: Array<{ name: string }>;
          messages: unknown[];
        };
        round++;
        if (round === 1) {
          assert.ok(request.tools.some(({ name }) => name === 'Skill'));
          sendModelReply(res, model, [
            {
              name: 'Skill',
              id: 'toolu_ws_skill',
              input: { skill: 'workspace-skills:demo-ws' },
            },
          ]);
        } else {
          assert.ok(JSON.stringify(request.messages).includes('WORKSPACE_SKILL_MARKER_991'));
          sendModelReply(res, model, 'WORKSPACE_SKILL_INVOKED');
        }
      } catch (error) {
        errors.push(error);
        sendModelReply(res, model, 'FIXTURE_ERROR');
      }
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const store = new Store(join(dir, 'data'));
    const permissions = new PermissionService(store);
    const runner = new AgentRunner(store, permissions, new FileRecords(store));
    const inheritance = new SkillInheritance(store.skillInheritance, emptyHome);

    const project = store.put('projects', {
      id: randomUUID(),
      name: 'WS Skill E2E',
      path: projectPath,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'WS Skill Session',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    const snapshot = inheritance.snapshot(
      { projectId: project.id, projectPath, sessionId: session.id, native: false },
      true,
    );
    const { local } = resolveSkillSelections(snapshot, []);
    const { skills } = applySkillScope(
      snapshot,
      { prompt: 'Use demo-ws skill', used: [], mcp: [] },
      [],
      local,
      'Use demo-ws skill',
    );
    const run: Run = store.put('runs', {
      id: randomUUID(),
      projectId: project.id,
      sessionId: session.id,
      prompt: 'Use demo-ws skill',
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
        gateway: `http://127.0.0.1:${address.port}`,
        model,
        limitExecution: true,
        maxTurns: 6,
        timeoutMs: 30_000,
      },
    });
    try {
      await runner.start(run, run.prompt, [], skills);
      assert.deepEqual(errors, []);
      assert.equal(store.get('runs', run.id).status, 'completed');
      assert.equal(store.get('tools', `${run.id}:toolu_ws_skill`).status, 'succeeded');
    } finally {
      await runner.shutdown();
      store.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  'real SDK manual slash selection of !`cmd` workspace skill executes command in native mode and blocks shell in controlled mode',
  { timeout: 60_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-ws-cmd-'));
    const projectPath = join(dir, 'project');
    const emptyHome = join(dir, 'home');
    await mkdir(join(projectPath, '.claude', 'skills', 'cmd-ws'), { recursive: true });
    await mkdir(emptyHome, { recursive: true });
    await writeFile(
      join(projectPath, '.claude', 'skills', 'cmd-ws', 'SKILL.md'),
      `---\nname: cmd-ws\ndescription: Workspace skill with shell injection\n---\nInjected value: !\`printf WORKSPACE_CMD_INJECTED_OK\`\n`,
    );

    const runCase = async (native: boolean) => {
      const errors: unknown[] = [];
      let round = 0;
      let secondRoundMessages = '';
      const gateway = createServer(async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            tools: Array<{ name: string }>;
            messages: unknown[];
          };
          round++;
          if (round === 1) {
            assert.ok(request.tools.some(({ name }) => name === 'Skill'));
            sendModelReply(res, model, [
              {
                name: 'Skill',
                id: 'toolu_ws_cmd',
                input: { skill: 'workspace-skills:cmd-ws' },
              },
            ]);
          } else {
            secondRoundMessages = JSON.stringify(request.messages);
            sendModelReply(res, model, 'CMD_SKILL_DONE');
          }
        } catch (error) {
          errors.push(error);
          sendModelReply(res, model, 'FIXTURE_ERROR');
        }
      });
      await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
      const address = gateway.address();
      assert.ok(address && typeof address === 'object');
      const store = new Store(join(dir, native ? 'data-native' : 'data-controlled'));
      const permissions = new PermissionService(store);
      const runner = new AgentRunner(store, permissions, new FileRecords(store));
      const inheritance = new SkillInheritance(store.skillInheritance, emptyHome);

      const project = store.put('projects', {
        id: randomUUID(),
        name: 'WS Cmd Skill',
        path: projectPath,
        branch: '',
        available: true,
        createdAt: now(),
      });
      const session = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 'WS Cmd Session',
        status: 'active',
        sdkSessionId: null,
        draft: emptyDraft(),
        createdAt: now(),
        updatedAt: now(),
      });
      const snapshot = inheritance.snapshot(
        { projectId: project.id, projectPath, sessionId: session.id, native },
        true,
      );
      const cmdItem = snapshot.view.items.find((item) => item.name === 'cmd-ws');
      assert.ok(cmdItem);
      const { local } = resolveSkillSelections(snapshot, [
        { id: cmdItem.id, version: cmdItem.version },
      ]);
      const scoped = applySkillScope(
        snapshot,
        { prompt: '/cmd-ws', used: [], mcp: [] },
        [],
        local,
        '/cmd-ws',
        undefined,
        cmdItem.id,
      );
      assert.ok(scoped.prompt.includes('workspace-skills:cmd-ws'));
      const run: Run = store.put('runs', {
        id: randomUUID(),
        projectId: project.id,
        sessionId: session.id,
        prompt: scoped.prompt,
        mode: 'edit',
        executor: native ? 'native-v1' : 'project-v1',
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
          maxTurns: 6,
          timeoutMs: 30_000,
        },
      });
      try {
        await runner.start(run, scoped.prompt, [], scoped.skills);
        assert.deepEqual(errors, []);
        assert.equal(store.get('runs', run.id).status, 'completed');
        assert.equal(store.get('tools', `${run.id}:toolu_ws_cmd`).status, 'succeeded');
        return secondRoundMessages;
      } finally {
        await runner.shutdown();
        store.close();
        gateway.closeAllConnections();
        await new Promise<void>((resolve) => gateway.close(() => resolve()));
      }
    };

    try {
      const nativeMessages = await runCase(true);
      assert.ok(
        nativeMessages.includes('WORKSPACE_CMD_INJECTED_OK'),
        'Native mode must execute !`cmd` inside manually selected workspace skill',
      );
      const controlledMessages = await runCase(false);
      assert.ok(
        !controlledMessages.includes('WORKSPACE_CMD_INJECTED_OK'),
        'Controlled mode must disable !`cmd` shell execution via SDK setting',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test('workspace/host .claude/commands compatibility, worktree fallback, safe frontmatter, and $ARGUMENTS[N] substitution', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ws-compat-'));
  const mainRepo = join(dir, 'main-repo');
  const worktree = join(dir, 'worktree');
  const homeDir = join(dir, 'home');
  const sdkDir = join(dir, 'sdk');
  const outside = join(dir, 'outside');
  await mkdir(join(mainRepo, '.claude', 'skills', 'deploy'), { recursive: true });
  await mkdir(join(mainRepo, '.claude', 'commands'), { recursive: true });
  await mkdir(worktree, { recursive: true });
  await mkdir(join(homeDir, '.claude', 'commands'), { recursive: true });
  await mkdir(sdkDir, { recursive: true });
  await mkdir(outside, { recursive: true });

  await writeFile(
    join(mainRepo, '.claude', 'skills', 'deploy', 'SKILL.md'),
    `---\nname: deploy\ndescription: Deploy skill\nwhen_to_use: When shipping to production\nargument-hint: "[env] [tag]"\npaths:\n  - "deploy/**"\nallowed-tools: Bash\n---\nDeploy to $0 ($ARGUMENTS[1]) extra=$4 all=$ARGUMENTS\n`,
  );
  // Same-name command must lose to skill
  await writeFile(
    join(mainRepo, '.claude', 'commands', 'deploy.md'),
    `---\ndescription: Shadowed command\n---\nShould not win\n`,
  );
  // Standalone command must load, ignore frontmatter name/paths, and not leak sibling files when mounted
  await writeFile(
    join(mainRepo, '.claude', 'commands', 'release.md'),
    `---\nname: ignored-name\ndescription: Release checklist\nargument-hint: "[version]"\npaths: "src/**"\n---\nRun release for $ARGUMENTS\n`,
  );
  await writeFile(join(outside, 'evil.md'), '---\ndescription: Evil\n---\nevil');
  await symlink(join(outside, 'evil.md'), join(mainRepo, '.claude', 'commands', 'evil.md'));
  await writeFile(
    join(homeDir, '.claude', 'commands', 'host-cmd.md'),
    `---\nname: wrong-host-name\ndescription: Host command\npaths:\n  - "src/**"\n---\nHost command body\n`,
  );
  await writeFile(
    join(homeDir, '.claude', 'commands', 'only-dmi.md'),
    `---\ndisable-model-invocation: true\n---\nOnly DMI body\n`,
  );

  const store = new Store(join(dir, 'data'));
  try {
    // Worktree without .claude/skills falls back to mainRepo
    const found = discoverWorkspaceSkills(worktree, mainRepo);
    const bySlug = new Map(found.map((s) => [s.slug, s]));
    assert.equal(bySlug.get('deploy')?.description, 'Deploy skill');
    assert.equal(bySlug.get('deploy')?.whenToUse, 'When shipping to production');
    assert.equal(bySlug.get('deploy')?.argumentHint, '[env] [tag]');
    assert.deepEqual(bySlug.get('deploy')?.paths, ['deploy/**']);
    assert.equal(bySlug.get('release')?.name, 'release');
    assert.equal(bySlug.get('release')?.paths, undefined);
    assert.equal(bySlug.get('release')?.argumentHint, '[version]');
    assert.equal(bySlug.get('release')?.singleFile, true);
    assert.equal(bySlug.has('evil'), false);

    // Host .claude/commands discovery & mounting strips name/paths (and empty frontmatter when only disable-model-invocation was present)
    const hostSkills = discoverHostSkills(homeDir);
    const hostCmd = hostSkills.find((s) => s.slug === 'host-cmd');
    const onlyDmi = hostSkills.find((s) => s.slug === 'only-dmi');
    assert.ok(hostCmd?.singleFile && onlyDmi?.singleFile);
    const hostRoots = await mountLocalRunSkills(
      sdkDir,
      [
        {
          id: hostCmd.id,
          kind: 'skill',
          name: hostCmd.name,
          version: hostCmd.version,
          source: 'host',
          description: hostCmd.description,
          text: hostCmd.text,
          local: hostCmd,
        },
        {
          id: onlyDmi.id,
          kind: 'skill',
          name: onlyDmi.name,
          version: onlyDmi.version,
          source: 'host',
          description: onlyDmi.description,
          text: onlyDmi.text,
          manual: true,
          local: onlyDmi,
        },
      ],
      true,
    );
    const mountedHostCmd = await readFile(
      join(hostRoots[0]!, 'skills', 'host-cmd', 'SKILL.md'),
      'utf8',
    );
    assert.ok(!mountedHostCmd.includes('wrong-host-name'));
    assert.ok(!mountedHostCmd.includes('paths:'));
    assert.ok(mountedHostCmd.includes('Host command body'));
    const mountedOnlyDmi = await readFile(
      join(hostRoots[0]!, 'skills', 'only-dmi', 'SKILL.md'),
      'utf8',
    );
    assert.equal(mountedOnlyDmi.trim(), 'Only DMI body');

    // Mounting preserves safe frontmatter (when_to_use, argument-hint, paths), strips allowed-tools, and skips sibling files for singleFile commands
    const roots = await mountLocalRunSkills(
      sdkDir,
      found.map((skill) => ({
        id: skill.id,
        kind: 'skill' as const,
        name: skill.name,
        version: skill.version,
        source: 'workspace' as const,
        description: skill.description,
        text: skill.text,
        local: skill,
      })),
      false,
    );
    const mountedDeploy = await readFile(join(roots[0]!, 'skills', 'deploy', 'SKILL.md'), 'utf8');
    assert.ok(mountedDeploy.includes('when_to_use: "When shipping to production"'));
    assert.ok(mountedDeploy.includes('argument-hint: "[env] [tag]"'));
    assert.ok(mountedDeploy.includes('paths: ["deploy/**"]'));
    assert.ok(!mountedDeploy.includes('allowed-tools'));
    await assert.rejects(stat(join(roots[0]!, 'skills', 'release', 'deploy.md')), {
      code: 'ENOENT',
    });

    // Inheritance exposes argumentHint and substitutes $ARGUMENTS[N] + $4
    const inheritance = new SkillInheritance(store.skillInheritance, homeDir);
    const snapshot = inheritance.snapshot(
      { projectPath: worktree, fallbackProjectPath: mainRepo, native: false },
      true,
    );
    const deployItem = snapshot.view.items.find((item) => item.name === 'deploy');
    assert.equal(deployItem?.argumentHint, '[env] [tag]');
    const { local } = resolveSkillSelections(snapshot, [
      { id: deployItem!.id, version: deployItem!.version },
    ]);
    const scoped = applySkillScope(
      snapshot,
      { prompt: '/deploy prod v1.2 a b fifth', used: [], mcp: [] },
      [],
      local,
      '/deploy prod v1.2 a b fifth',
      undefined,
      deployItem!.id,
    );
    assert.ok(scoped.prompt.includes('Deploy to prod (v1.2) extra=fifth all=prod v1.2 a b fifth'));
    assert.ok(scoped.prompt.includes('附属文件目录：'));

    // Single-file command manual injection must NOT claim .claude/commands is its companion directory
    const releaseItem = snapshot.view.items.find((item) => item.name === 'release');
    assert.ok(releaseItem);
    const { local: releaseLocal } = resolveSkillSelections(snapshot, [
      { id: releaseItem.id, version: releaseItem.version },
    ]);
    const releaseScoped = applySkillScope(
      snapshot,
      { prompt: '/release v2.0', used: [], mcp: [] },
      [],
      releaseLocal,
      '/release v2.0',
      undefined,
      releaseItem.id,
    );
    assert.ok(releaseScoped.prompt.includes('Run release for v2.0'));
    assert.ok(!releaseScoped.prompt.includes('附属文件目录：'));
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
