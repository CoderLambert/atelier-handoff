/**
 * @file 验证专家顾问解析、三层目录覆盖、缓存友好注入、权限收敛与隔离边界。
 * @implementation 覆盖 Markdown Frontmatter 解析、project>user>builtin 覆盖、workspace_free 限制、agentRevisionId 互斥与 prepareRunScope 集成。
 * @updated 2026-12-11T04:45:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  compileAdvisorOverlay,
  convertExternalAgentMarkdown,
  estimateAdvisorTokens,
  parseAdvisorMarkdown,
} from '../shared/advisors/index.js';
import { clearAdvisorLoaderCache, createAdvisorService } from '../server/modules/advisors/index.js';
import { prepareRunScope } from '../server/modules/runs/prepare-run-scope.js';
import { createAdvisorRoutes } from '../server/http/advisors/routes.js';
import { sessionUpdateInput } from '../server/http/sessions/inputs.js';
import { AppError, type Session } from '../shared/types.js';

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'session-1',
    projectId: 'project-1',
    sdkSessionId: null,
    title: 'Test Session',
    status: 'active',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    draft: {
      text: '',
      contextPaths: [],
      attachmentIds: [],
      mode: 'edit',
    },
    ...overrides,
  };
}

test('parseAdvisorMarkdown and compileAdvisorOverlay produce structured cache-friendly overlay', () => {
  const raw = `---
id: sample-reviewer
name: 样例审查顾问
domain: engineering
mode: advisory
summary: 聚焦逻辑缺陷与边界条件。
triggers:
  - 审查
  - Review
---

## Mission

检查核心逻辑与回归风险。

## Critical Rules

- 必须指明具体位置
- 禁止空泛评价

## Checklist

- [Blocker] 空值与异常路径
`;
  const parsed = parseAdvisorMarkdown(raw);
  assert.equal(parsed.frontmatter.id, 'sample-reviewer');
  assert.equal(parsed.frontmatter.mode, 'advisory');
  assert.deepEqual(parsed.frontmatter.triggers, ['审查', 'Review']);
  assert.equal(parsed.sections.criticalRules.length, 2);
  assert.equal(parsed.sections.checklist.length, 1);
  assert.ok(parsed.estimatedTokens > 20 && estimateAdvisorTokens(raw) === parsed.estimatedTokens);

  const overlay = compileAdvisorOverlay({
    ...parsed.frontmatter,
    source: 'builtin',
    hash: 'abc123def456',
    estimatedTokens: parsed.estimatedTokens,
    sections: parsed.sections,
  });
  assert.match(
    overlay,
    /<advisor_overlay id="sample-reviewer" mode="advisory" hash="abc123def456">/,
  );
  assert.match(overlay, /只读咨询模式/);
  assert.match(overlay, /## Critical Rules/);
  assert.match(overlay, /<\/advisor_overlay>$/);
});

test('three-layer registry merges project > user > builtin, isolates broken files, and filters workspace_free', () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-advisors-'));
  try {
    clearAdvisorLoaderCache();
    const userDir = join(root, 'user');
    const projectRoot = join(root, 'repo');
    const projectDir = join(projectRoot, '.atelier', 'advisors');
    mkdirSync(userDir, { recursive: true });
    mkdirSync(projectDir, { recursive: true });

    writeFileSync(
      join(userDir, 'code-reviewer.md'),
      `---
id: code-reviewer
name: 个人版代码审查顾问
domain: engineering
mode: advisory
summary: 来自 user 层的覆盖版本。
---

## Mission

个人审查标准。

## Critical Rules

- 来自 user 层的红线
`,
    );
    writeFileSync(
      join(projectDir, 'code-reviewer.md'),
      `---
id: code-reviewer
name: 项目版代码审查顾问
domain: engineering
mode: advisory
summary: 来自 project 层的覆盖版本。
---

## Mission

项目专属审查标准。

## Critical Rules

- 来自 project 层的红线
`,
    );
    writeFileSync(
      join(projectDir, 'broken.md'),
      `---
id: INVALID ID!
---
missing mission
`,
    );
    writeFileSync(
      join(projectDir, 'repo-fixer.md'),
      `---
id: repo-fixer
name: 仓库专属修复专家
domain: custom-ops
mode: execution
summary: 仅限当前仓库执行修复。
---

## Mission

执行仓库修复。

## Critical Rules

- 仅修改目标文件
`,
    );

    const service = createAdvisorService({ userDir });
    const projectCatalog = service.catalog({ workspaceFree: false, projectPath: projectRoot });
    assert.ok(projectCatalog.items.length >= 11);
    const overridden = projectCatalog.items.find((item) => item.id === 'code-reviewer');
    assert.equal(overridden?.source, 'project');
    assert.equal(overridden?.name, '项目版代码审查顾问');
    assert.equal(projectCatalog.issues.length, 1);
    assert.match(projectCatalog.issues[0]?.filePath ?? '', /broken\.md$/);
    assert.ok(projectCatalog.domains.some((domain) => domain.id === 'custom-ops'));

    const wfCatalog = service.catalog({ workspaceFree: true, projectPath: projectRoot });
    assert.ok(
      wfCatalog.items.every((item) => item.source !== 'project' && item.mode === 'advisory'),
    );
    const wfReviewer = wfCatalog.items.find((item) => item.id === 'code-reviewer');
    assert.equal(wfReviewer?.source, 'user');
    assert.equal(wfReviewer?.name, '个人版代码审查顾问');
  } finally {
    clearAdvisorLoaderCache();
    rmSync(root, { recursive: true, force: true });
  }
});

test('prepareRunScope enforces advisory readonly convergence, workspace_free boundary, agent conflict, and fingerprint', () => {
  const service = createAdvisorService({ userDir: join(tmpdir(), 'atelier-no-user-advisors') });
  const stubDeps = {
    agents: {
      requireReady: () => {
        throw new Error('unexpected requireReady');
      },
    },
    extensions: {
      get: () => {
        throw new Error('unexpected get');
      },
      resolve: () => ({ prompt: '请审查这段代码', used: [], mcp: [], skills: [] }),
    },
    inheritance: {
      snapshot: () => ({ view: { items: [] }, local: new Map() }) as never,
    },
    skills: {
      context: () => ({ installed: [] }) as never,
      automatic: () => 'auto-scope',
    } as never,
    advisors: service,
    browserAccess: { read: () => ({ available: false, enabled: false }) as never },
  };

  // 1. workspace_free + advisory advisor succeeds and injects <advisor_overlay>
  const wfResult = prepareRunScope({
    ...stubDeps,
    runScope: { kind: 'workspace_free' },
    session: makeSession({ projectId: null }),
    request: {
      text: '帮我拆解这个产品方案',
      mode: 'readonly',
      contextPaths: [],
      attachmentIds: [],
      extensionSelections: [],
      advisorId: 'product-spec-advisor',
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
    },
    executor: 'project-v1',
    retryOf: null,
    workspacePath: null,
    binding: undefined,
  });
  assert.equal(wfResult.effectiveMode, 'readonly');
  assert.match(
    wfResult.resolvedInput,
    /<advisor_overlay id="product-spec-advisor" mode="advisory"/,
  );
  assert.match(wfResult.resolvedInput, /帮我拆解这个产品方案$/);

  // 2. workspace_free + execution advisor is rejected with 403 ADVISOR_WORKSPACE_FREE_DENIED
  assert.throws(
    () =>
      prepareRunScope({
        ...stubDeps,
        runScope: { kind: 'workspace_free' },
        session: makeSession({ projectId: null }),
        request: {
          text: '帮我改代码',
          mode: 'readonly',
          contextPaths: [],
          attachmentIds: [],
          extensionSelections: [],
          advisorId: 'minimal-change-engineer',
          idempotencyKey: '00000000-0000-4000-8000-000000000002',
        },
        executor: 'project-v1',
        retryOf: null,
        workspacePath: null,
        binding: undefined,
      }),
    (err: unknown) =>
      err instanceof AppError && err.code === 'ADVISOR_WORKSPACE_FREE_DENIED' && err.status === 403,
  );

  // 3. bound agent session rejects advisor with 403 ADVISOR_AGENT_CONFLICT
  assert.throws(
    () =>
      service.resolveForRun({
        advisorId: 'code-reviewer',
        workspaceFree: false,
        projectPath: null,
        agentRevisionId: 'rev-1',
        requestedMode: 'edit',
      }),
    (err: unknown) =>
      err instanceof AppError && err.code === 'ADVISOR_AGENT_CONFLICT' && err.status === 403,
  );

  // 4. advisory advisor converges edit -> readonly
  const converged = service.resolveForRun({
    advisorId: 'code-reviewer',
    workspaceFree: false,
    projectPath: null,
    requestedMode: 'edit',
  });
  assert.equal(converged.effectiveMode, 'readonly');
});

test('prepareRunScope passes converged readonly mode to extensions.resolve and draftSchema preserves advisorId', () => {
  const service = createAdvisorService({ userDir: join(tmpdir(), 'atelier-no-user-advisors') });
  let seenExtensionMode: string | undefined;
  const result = prepareRunScope({
    agents: {
      requireReady: () => {
        throw new Error('unexpected requireReady');
      },
    },
    extensions: {
      get: () => {
        throw new Error('unexpected get');
      },
      resolve: (_projectId, mode) => {
        seenExtensionMode = mode;
        return { prompt: '请帮我审查这个 PR', used: [], mcp: [], skills: [] };
      },
    },
    inheritance: {
      snapshot: () => ({ view: { items: [] }, local: new Map() }) as never,
    },
    skills: {
      context: () => ({ installed: [] }) as never,
      automatic: () => 'auto-scope',
    } as never,
    advisors: service,
    browserAccess: { read: () => ({ available: false, enabled: false }) as never },
    runScope: { kind: 'workspace', projectId: 'project-1' },
    session: makeSession(),
    request: {
      text: '请帮我审查这个 PR',
      mode: 'edit',
      contextPaths: [],
      attachmentIds: [],
      extensionSelections: [],
      advisorId: 'code-reviewer',
      idempotencyKey: '00000000-0000-4000-8000-000000000003',
    },
    executor: 'project-v1',
    retryOf: null,
    workspacePath: null,
    binding: undefined,
  });
  assert.equal(result.effectiveMode, 'readonly');
  assert.equal(seenExtensionMode, 'readonly');
  assert.equal(result.resolvedAdvisor?.advisor.id, 'code-reviewer');

  const parsedUpdate = sessionUpdateInput.parse({
    draft: {
      text: 'hello',
      mode: 'readonly',
      contextPaths: [],
      attachmentIds: [],
      advisorId: 'code-reviewer',
    },
  });
  assert.equal(parsedUpdate.draft?.advisorId, 'code-reviewer');
});

test('createAdvisorRoutes serves workspaceFree and project catalogs and ignores unrelated routes', async () => {
  const service = createAdvisorService({ userDir: join(tmpdir(), 'atelier-no-user-advisors') });
  const handler = createAdvisorRoutes(
    {
      get: () => ({ path: tmpdir() }) as never,
    },
    service,
  );

  const capture = () => {
    let status = 0;
    let body = '';
    const res = {
      writeHead(code: number) {
        status = code;
      },
      end(chunk?: string) {
        body = chunk ?? '';
      },
    } as never;
    return { res, status: () => status, json: () => JSON.parse(body) };
  };

  const unrelated = capture();
  assert.equal(
    await handler({
      req: {} as never,
      res: unrelated.res,
      url: new URL('http://localhost/api/projects'),
      parts: ['api', 'projects'],
      method: 'GET',
    }),
    false,
  );

  const wf = capture();
  assert.equal(
    await handler({
      req: {} as never,
      res: wf.res,
      url: new URL('http://localhost/api/advisors?workspaceFree=1'),
      parts: ['api', 'advisors'],
      method: 'GET',
    }),
    true,
  );
  assert.equal(wf.status(), 200);
  const wfPayload = wf.json();
  assert.ok(wfPayload.items.length >= 7);
  assert.ok(wfPayload.items.every((item: { mode: string }) => item.mode === 'advisory'));
});

test('convertExternalAgentMarkdown produces a valid compact Atelier advisor file', () => {
  const external = `# Senior Security Reviewer

You are a pragmatic application security specialist who audits pull requests for authentication flaws and injection bugs.

- Always cite exact file and line numbers
- Prioritize Critical and High findings first
- Never fabricate unverified exploit paths
- Verify authorization checks on every state-changing endpoint
- Check SQL/shell/template injection boundaries
- Verify secrets are never logged or leaked
- Confirm CSRF protection on mutating routes
`;
  const converted = convertExternalAgentMarkdown(external, {
    sourceName: 'senior-security-reviewer.md',
    domain: 'security',
  });
  const parsed = parseAdvisorMarkdown(converted);
  assert.equal(parsed.frontmatter.id, 'senior-security-reviewer');
  assert.equal(parsed.frontmatter.domain, 'security');
  assert.equal(parsed.frontmatter.mode, 'advisory');
  assert.equal(parsed.sections.criticalRules.length, 6);
  assert.equal(parsed.sections.checklist.length, 1);
});
