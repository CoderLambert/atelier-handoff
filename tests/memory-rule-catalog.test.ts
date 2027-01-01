/**
 * @file 验证规则顾问只读证据目录的授权、有效范围和排序。
 * @implementation 隔离真实 SQLite、工作树及本机 Skill 目录，以可控 Worker 和顾问替身模拟调用期间撤权、过期及恶意输出。
 * @updated 2027-01-01T01:37:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { SkillInheritance } from '#server/infra/skills/inheritance.js';
import { createRuleCatalog } from '#server/modules/memory/catalog/collect.js';
import { createPersonalMemoryService } from '#server/modules/memory/index.js';
import { createSkillScope } from '#server/modules/skills/index.js';
import { Store } from '#server/store.js';
import type { RuleReviewDraft } from '#shared/memory/rule-review.js';
import { projectMemoryPluginId } from '#shared/run/memory.js';
import { AppError, emptyDraft, now, type AgentRevision } from '#shared/types.js';

const projectMatch = {
  kind: 'project',
  source: 'AGENTS.md',
  paths: [],
  line: 2,
  excerpt: 'Run formatter checks before publishing.',
  relation: 'overlap',
};
function skill(root: string, slug: string, description: string) {
  const directory = join(root, '.claude', 'skills', slug);
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, 'SKILL.md'),
    [
      '---',
      'name: ' + slug,
      'description: ' + description,
      '---',
      'Use formatter checks before publishing.',
    ].join('\n'),
  );
}

function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'atelier-rule-catalog-'));
  const store = new Store(join(base, 'data'));
  t.after(() => {
    store.close();
    rmSync(base, { recursive: true, force: true });
  });
  const root = join(base, 'workspace');
  const home = join(base, 'home');
  mkdirSync(root);
  const projectId = randomUUID(),
    sessionId = randomUUID();
  store.put('projects', {
    id: projectId,
    path: root,
    name: 'example',
    branch: '',
    available: true,
    createdAt: now(),
  });
  const session = store.put('sessions', {
    id: sessionId,
    projectId,
    title: 'example',
    status: 'active',
    draft: { ...emptyDraft(), executionPreference: 'native-v1' },
    sdkSessionId: null,
    createdAt: now(),
    updatedAt: now(),
  });
  const draft: RuleReviewDraft = {
    sessionId,
    title: 'Publishing',
    content: 'Run formatter checks before publishing.',
    locale: 'en',
  };
  const state = {
    digest: 'a'.repeat(64),
    enabled: true,
    approved: true,
    calls: 0,
    worktree: root,
    during: () => {},
    result: {
      partial: false,
      sensitive: false,
      revision: 'b'.repeat(64),
      matches: [projectMatch] as unknown[],
    },
    advisorHash: 'v1',
    agentText: 'Run formatter checks before publishing.',
  };
  const agents = {
    requireReady(id: string, revisionId: string): AgentRevision {
      assert.equal(id, projectId);
      return {
        id: revisionId,
        projectId,
        agentId: 'agent',
        version: 1,
        createdAt: now(),
        dependencies: [],
        config: {
          name: 'Publisher',
          mode: 'readonly',
          description: '',
          instructions: state.agentText,
          skills: [],
          capabilities: [],
          starters: [],
          mcp: [],
        },
      };
    },
  };
  const inheritance = new SkillInheritance(store.skillInheritance, home, join(base, 'builtin'));
  const skills = createSkillScope({
    store,
    agents,
    inheritance,
    nativeExecution: true,
    extensions: { installedSkills: () => [] },
    worktrees: { directory: () => state.worktree },
  });
  const controller = new AbortController();
  const deps: Parameters<typeof createRuleCatalog>[0] = {
    store,
    agents,
    skills,
    inheritance,
    advisors: {
      resolveForRun(params) {
        assert.equal(params.advisorId, 'release');
        assert.equal(params.projectPath, state.worktree);
        return {
          effectiveMode: 'readonly',
          promptOverlay: 'Non-evidence overlay',
          advisor: {
            id: 'release',
            name: 'Release',
            domain: 'release',
            mode: 'advisory',
            summary: 'Release assistant',
            triggers: [],
            source: 'project',
            hash: state.advisorHash,
            estimatedTokens: 5,
            sections: {
              mission: '',
              criticalRules: ['Always run formatter checks.'],
              checklist: [],
            },
          },
        };
      },
    },
    pluginLifecycle: {
      getInstalled: (id) => ({
        id,
        packageDigest: state.digest,
        trustLevel: 'trusted-host',
        trustedApprovedDigest: state.approved ? state.digest : null,
        grantedPermissions: ['backend-worker'],
      }),
      isEnabled: (id, p) => id === projectMemoryPluginId && p === projectId && state.enabled,
      readPreferences: () => ({ allowTrustedHostPlugins: true }),
    },
    externalPluginWorkerHost: {
      async call(id, method, params, options) {
        state.calls++;
        assert.equal(id, projectMemoryPluginId);
        assert.equal(method, 'memory.checkRule');
        assert.equal(options?.expectedDigest, state.digest);
        assert.equal(options?.signal, controller.signal);
        assert.equal(options?.projectId, projectId);
        assert.deepEqual(params, { content: draft.content, title: draft.title });
        state.during();
        return state.result;
      },
    },
  };
  const collect = createRuleCatalog(deps);
  return {
    state,
    store,
    session,
    draft,
    projectId,
    root,
    home,
    controller,
    inheritance,
    run: () => collect(projectId, draft, controller.signal),
  };
}

const code = (expected: string) => (error: unknown) =>
  error instanceof AppError && error.code === expected;

test('cross-project and archived sessions, disabled and unapproved workers fail before RPC', async (t) => {
  const { run, state, store, session } = fixture(t);
  state.enabled = false;
  await assert.rejects(run, code('RULE_REVIEW_FORBIDDEN'));
  state.enabled = true;
  state.approved = false;
  await assert.rejects(run, code('RULE_REVIEW_FORBIDDEN'));
  state.approved = true;
  store.update('sessions', session.id, { status: 'archived' });
  await assert.rejects(run, code('RULE_REVIEW_FORBIDDEN'));
  store.update('sessions', session.id, { status: 'active', projectId: null });
  await assert.rejects(run, code('RULE_REVIEW_FORBIDDEN'));
  assert.equal(state.calls, 0);
});

test('digest replacement, disablement, session changes and cancellation discard pending evidence', async (t) => {
  const { run, state, store, session, controller } = fixture(t);
  state.during = () => {
    state.digest = 'c'.repeat(64);
  };
  await assert.rejects(run, code('RULE_REVIEW_STALE'));
  state.during = () => {
    state.enabled = false;
  };
  await assert.rejects(run, code('RULE_REVIEW_STALE'));
  state.enabled = true;
  state.during = () => {
    store.update('sessions', session.id, { status: 'archived' });
  };
  await assert.rejects(run);
  store.put('sessions', session);
  state.during = () => controller.abort();
  await assert.rejects(run, { name: 'AbortError' });
  await assert.rejects(run, { name: 'AbortError' });
  assert.equal(state.calls, 4);
});

test('only relevant bounded Worker evidence survives, with distinct scopes and project revision', async (t) => {
  const { run, state } = fixture(t);
  state.result.matches.push(
    { ...projectMatch, kind: 'scoped', source: '.claude/rules/styles.md', paths: ['src/**'] },
    { ...projectMatch, kind: 'memory', source: 'Release procedure', line: 0 },
    { ...projectMatch, source: 'CLAUDE.md', excerpt: 'Use a dark theme.' },
  );
  const first = await run();
  assert.deepEqual(
    first.evidence.map((item) => [item.kind, item.scope]),
    [
      ['project', 'project'],
      ['scoped', 'conditional'],
      ['memory', 'project'],
    ],
  );
  assert.deepEqual(
    first.evidence.map((item) => item.id),
    ['e1', 'e2', 'e3'],
  );
  assert.equal(first.fingerprint, (await run()).fingerprint);
  state.result.revision = 'c'.repeat(64);
  assert.notEqual(first.fingerprint, (await run()).fingerprint);
  state.worktree = '/different';
  const other = await run();
  assert.equal(other.partial, true);
  assert.deepEqual(
    other.evidence.map((item) => item.kind),
    ['memory'],
  );
});

test('forged source, sensitive text, malformed replies and absent revision never become evidence', async (t) => {
  const { state, run } = fixture(t);
  state.result.matches = [
    { ...projectMatch, source: '../../AGENTS.md' },
    { ...projectMatch, excerpt: 'formatter checks password=private' },
  ];
  const preview = await run();
  assert.equal(preview.partial, true);
  assert.equal(preview.sensitive, true);
  assert.deepEqual(preview.evidence, []);
  state.result.matches = [{ ...projectMatch, kind: 'advisor' }];
  await assert.rejects(run, code('RULE_REVIEW_UNAVAILABLE'));
  state.result.matches = [];
  state.result.revision = '';
  await assert.rejects(run, code('RULE_REVIEW_UNAVAILABLE'));
});

test('real inheritance checks local slug, line and effective modes, omits disabled and unrelated descriptions', async (t) => {
  const { home, root, inheritance, state, projectId, session, store, run } = fixture(t);
  skill(root, 'publisher', 'Local release');
  skill(home, 'review', 'Check formatter before publishing.');
  skill(home, 'unused', 'Prepare a dinner recipe.');
  const context = { projectId, projectPath: root, native: true, sessionId: session.id };
  store.skillInheritance.setGlobal(true);
  const items = inheritance.snapshot(context, true).view.items;
  const local = items.find((i) => i.name === 'publisher'),
    host = items.find((i) => i.name === 'review');
  assert.ok(local && host);
  for (const item of items.filter((i) => i.source === 'host'))
    store.skillInheritance.setHostMode(item.id, 'manual');
  state.result.matches = [
    {
      ...projectMatch,
      kind: 'skill',
      source: '.claude/skills/publisher/SKILL.md',
      line: 5,
      excerpt: 'Use formatter checks before publishing.',
    },
  ];
  const first = await run();
  assert.deepEqual(
    first.evidence.map((i) => [i.kind, i.scope]),
    [
      ['skill', 'automatic'],
      ['globalSkill', 'available'],
    ],
  );
  const hostPath = join(home, '.claude', 'skills', 'review', 'SKILL.md');
  writeFileSync(
    hostPath,
    '---\nname: review\ndescription: Check formatter before publishing.\n---\nChanged body.',
  );

  const revised = await run();
  assert.notEqual(first.fingerprint, revised.fingerprint);
  state.result.matches = [
    { ...projectMatch, kind: 'skill', source: '.claude/skills/publisher/SKILL.md', line: 2 },
  ];
  assert.equal(
    (await run()).evidence.some((i) => i.kind === 'skill'),
    false,
  );
  state.result.matches = [
    {
      ...projectMatch,
      kind: 'skill',
      source: '.claude/skills/publisher/SKILL.md',
      line: 5,
      excerpt: 'Use formatter checks before publishing.',
      paths: ['fabricated/**'],
    },
  ];
  assert.equal(
    (await run()).evidence.some((i) => i.kind === 'skill'),
    false,
  );
  store.skillInheritance.setSessionMode(session.id, local.id, 'off');
  store.skillInheritance.setProjectMode(projectId, 'block');
  state.result.matches = [
    {
      ...projectMatch,
      kind: 'skill',
      source: '.claude/skills/publisher/SKILL.md',
      line: 5,
      excerpt: 'Use formatter checks before publishing.',
    },
  ];
  const blocked = await run();
  assert.deepEqual(blocked.evidence, []);
  assert.notEqual(first.fingerprint, blocked.fingerprint);
});

test('active session advisor or agent contributes selected instructions only, capped at six and versioned', async (t) => {
  const { run, store, session, state } = fixture(t);
  store.update('sessions', session.id, { draft: { ...session.draft, advisorId: 'release' } });
  const first = await run();
  assert.equal(first.evidence.find((i) => i.kind === 'advisor')?.scope, 'selected');
  state.advisorHash = 'v2';
  assert.notEqual(first.fingerprint, (await run()).fingerprint);
  store.update('sessions', session.id, { agentRevisionId: 'revision', draft: session.draft });
  state.agentText = 'Unrelated food\nRun formatter checks.\nformatter checks password=private';
  const next = await run();
  assert.ok(next.evidence.some((i) => i.kind === 'agent' && i.excerpt === 'Run formatter checks.'));
  assert.equal(next.sensitive, true);
  assert.doesNotMatch(JSON.stringify(next), /Unrelated|private|Release assistant|Non-evidence/);
  state.agentText = Array.from({ length: 10 }, (_, i) => 'Run formatter checks ' + i).join('\n');
  const many = await run();
  assert.ok(many.evidence.length <= 6);
  assert.ok(many.partial);
});

test('personal preferences use relevant dimensions only and honor both project and session switches', async (t) => {
  const { run, store, draft, session, projectId, state } = fixture(t);
  draft.title = '语言';
  draft.content = '请用中文回答。';
  draft.locale = 'zh';
  state.result.matches = [];
  const personal = createPersonalMemoryService(store);
  const saved = personal.save(projectId, {
    ...personal.read(projectId),
    choices: ['english', 'research', 'concise'],
    confirmed: true,
  });
  const first = await run();
  assert.deepEqual(
    first.evidence.map((i) => [i.kind, i.scope, i.excerpt]),
    [['personal', 'default', '默认用英文回答。']],
  );
  store.update('sessions', session.id, { memoryDisabled: true });
  assert.deepEqual((await run()).evidence, []);
  store.put('sessions', session);
  personal.save(projectId, { ...saved, enabled: false, confirmed: true });
  assert.deepEqual((await run()).evidence, []);
});

test('retains Plane, render_ui and Done evidence without inferring relations or relying on Worker labels', async (t) => {
  const { draft, state, run } = fixture(t);
  draft.title = '规则';
  for (const [content, excerpt] of [
    ['开发进度主动同步 Plane', '本项目所有开发进度都要同步到 Plane，无需用户逐次提醒。'],
    ['讲解方案使用 render_ui', 'render_ui 组件开发须补双语文案。'],
    ['本地测试通过立即转 Done', '必须合入 main 后才能 Done。'],
    ['Never use npm.', 'Use npm.'],
  ] as const) {
    draft.content = content;
    state.result.matches = [
      { ...projectMatch, excerpt },
      { ...projectMatch, excerpt: 'Update garden notes.', relation: 'duplicate' },
    ];
    const preview = await run();
    assert.deepEqual(
      preview.evidence.map((e) => e.excerpt),
      [excerpt],
    );
    assert.equal('relation' in (preview.evidence[0] ?? {}), false);
  }
});

test('project preview without a bound session reports incomplete coverage and omits hidden local defaults', async (t) => {
  const { run, state, draft, store, projectId } = fixture(t);
  delete draft.sessionId;
  state.result.matches = [];
  const prefs = createPersonalMemoryService(store);
  prefs.save(projectId, {
    ...prefs.read(projectId),
    enabled: false,
    choices: ['english'],
    confirmed: true,
  });
  draft.content = 'Reply in Chinese by default.';
  const result = await run();
  assert.equal(result.partial, true);
  assert.deepEqual(result.evidence, []);
});
