/**
 * @file 验证专家顾问解析、三层目录覆盖、缓存友好注入、权限收敛与隔离边界。
 * @implementation 覆盖 Markdown Frontmatter 解析、project>user>builtin 覆盖、workspace_free 限制、agentRevisionId 互斥、内置目录质量门禁与外部转换器。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  ADVISOR_TOKEN_WARN_THRESHOLD,
  compileAdvisorOverlay,
  convertExternalAgentMarkdown,
  inferAdvisorDomainFromPath,
  estimateAdvisorTokens,
  normalizeGithubRawUrl,
  parseAdvisorMarkdown,
} from '../../shared/advisors/index.js';
import {
  clearAdvisorLoaderCache,
  createAdvisorService,
} from '../../server/modules/advisors/index.js';
import { prepareRunScope } from '../../server/modules/runs/prepare-run-scope.js';
import { createAdvisorRoutes } from '../../server/http/advisors/routes.js';
import { sessionUpdateInput } from '../../server/http/sessions/inputs.js';
import { AppError, type Session } from '../../shared/types.js';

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
    assert.ok(projectCatalog.items.length >= 19);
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
  assert.ok(wfPayload.items.length >= 15);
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

test('convertExternalAgentMarkdown extracts agency-agents sections, strips fenced code blocks, and normalizes GitHub URLs', () => {
  const agencySample = `---
name: API Platform Engineer
description: Contract-first API architect for public APIs.
color: blue
---

# 🚀 API Platform Engineer

## 🎯 Your Core Mission

Design contract-first APIs that stay backward compatible for a decade.

\`\`\`yaml
# Fake heading inside code fence
- Fake bullet inside code fence
\`\`\`

## 🚨 Critical Rules You Must Follow

1. **A published API is a contract.** Never silently remove fields.
2. **Be consistent.** Keep ISO 8601 dates and uniform error shapes across endpoints.

## 🔄 Your Workflow Process

- Model resources before writing controller code
- Run automated spec-diff compatibility checks in CI
`;
  const converted = convertExternalAgentMarkdown(agencySample, {
    sourceName: 'https://github.com/msitarzewski/agency-agents/blob/main/engineering/api.md',
    domain: 'engineering',
    triggers: ['API', 'OpenAPI'],
  });
  const parsed = parseAdvisorMarkdown(converted);
  assert.equal(parsed.frontmatter.id, 'api');
  assert.equal(parsed.frontmatter.name, 'API Platform Engineer');
  assert.equal(parsed.frontmatter.mode, 'advisory');
  assert.deepEqual(parsed.frontmatter.triggers, ['API', 'OpenAPI']);
  assert.match(parsed.sections.mission, /contract-first APIs/);
  assert.equal(parsed.sections.criticalRules.length, 2);
  assert.equal(parsed.sections.checklist.length, 2);
  assert.ok(!converted.includes('Fake bullet inside code fence'));

  assert.equal(
    normalizeGithubRawUrl(
      'https://github.com/msitarzewski/agency-agents/blob/main/engineering/engineering-sre.md',
    ),
    'https://raw.githubusercontent.com/msitarzewski/agency-agents/main/engineering/engineering-sre.md',
  );
});

test('built-in advisor catalog meets quality, token budget, and source manifest invariants', () => {
  clearAdvisorLoaderCache();
  const service = createAdvisorService({ userDir: join(tmpdir(), 'atelier-no-user-advisors') });
  const catalog = service.catalog({ workspaceFree: false, projectPath: null });
  const manifest = JSON.parse(readFileSync(resolve('scripts/advisor-sources.json'), 'utf8')) as {
    advisors: Array<{ id: string; domain: string; mode: string }>;
  };

  assert.equal(catalog.issues.length, 0);
  assert.equal(catalog.items.length, 25);
  assert.equal(manifest.advisors.length, 25);
  const ids = new Set(catalog.items.map((item) => item.id));
  for (const expectedId of [
    'frontend-design-director',
    'impeccable-ui-craft',
    'web-interface-guidelines',
    'project-acceptance-advisor',
    'snippet-architect',
  ]) {
    assert.ok(ids.has(expectedId), `missing expected builtin advisor: ${expectedId}`);
  }

  const manifestById = new Map(manifest.advisors.map((entry) => [entry.id, entry]));
  for (const item of catalog.items) {
    assert.ok(
      item.estimatedTokens <= ADVISOR_TOKEN_WARN_THRESHOLD,
      `${item.id} exceeded token budget: ${item.estimatedTokens}`,
    );
    assert.ok(item.sections.criticalRules.length >= 6, `${item.id} should have >= 6 rules`);
    assert.ok(item.sections.checklist.length >= 6, `${item.id} should have >= 6 checklist items`);
    assert.ok(item.triggers.length >= 5, `${item.id} should have >= 5 triggers`);
    for (const checkItem of item.sections.checklist) {
      assert.match(
        checkItem,
        /^\[[^\]]+\]\s+/,
        `${item.id} checklist item missing [tag]: ${checkItem}`,
      );
    }
    const manifestEntry = manifestById.get(item.id);
    assert.ok(manifestEntry, `${item.id} missing from scripts/advisor-sources.json`);
    assert.equal(manifestEntry.domain, item.domain);
    assert.equal(manifestEntry.mode, item.mode);
  }
});

test('matchKnownGithubRepoPaths filters non-advisor docs and infers domains', async () => {
  const { KNOWN_ADVISOR_REPOS, matchKnownGithubRepoPaths } =
    await import('../../shared/advisors/index.js');
  const agency = KNOWN_ADVISOR_REPOS.find((r) => r.id === 'agency-agents');
  assert.ok(agency);
  const matched = matchKnownGithubRepoPaths(agency, [
    'README.md',
    'CONTRIBUTING.md',
    'engineering/engineering-api-platform-engineer.md',
    'security/security-appsec-engineer.md',
    'design/design-ux-architect.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
  ]);
  assert.equal(matched.length, 3);
  assert.equal(matched[0]?.suggestedDomain, 'engineering');
  assert.equal(matched[1]?.suggestedDomain, 'security');
  assert.equal(matched[2]?.suggestedDomain, 'design');
});

test('GitHub advisor search, preview, SSRF guard, and user/project import work end-to-end', async () => {
  const { clearGithubRepoCache, resolveAllowedGithubRawUrl } =
    await import('../../server/modules/advisors/github-import.js');
  clearGithubRepoCache();
  clearAdvisorLoaderCache();

  assert.throws(() => resolveAllowedGithubRawUrl('http://127.0.0.1/secret.md'));
  assert.throws(() => resolveAllowedGithubRawUrl('https://evil.example.com/a.md'));
  assert.equal(
    resolveAllowedGithubRawUrl(
      'https://github.com/msitarzewski/agency-agents/blob/main/testing/testing-api-tester.md',
    ),
    'https://raw.githubusercontent.com/msitarzewski/agency-agents/main/testing/testing-api-tester.md',
  );

  const root = mkdtempSync(join(tmpdir(), 'atelier-github-import-'));
  try {
    const userDir = join(root, 'user');
    const projectDir = join(root, 'project');
    mkdirSync(userDir, { recursive: true });
    mkdirSync(projectDir, { recursive: true });

    const stubFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.github.com/repos/')) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: 'README.md', type: 'blob' },
              { path: 'testing/testing-api-tester.md', type: 'blob' },
              { path: 'skills/systematic-debugging/SKILL.md', type: 'blob' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('testing-api-tester.md')) {
        return new Response(
          `---
name: API Tester
description: Validates REST and GraphQL contracts.
---

# API Tester

## Core Mission

Verify API endpoints for status codes, schema conformance, and auth enforcement.

## Critical Rules

- Assert both happy path and error payloads
- Verify authentication boundaries on every endpoint
`,
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const service = createAdvisorService({ userDir, fetch: stubFetch });
    const searchRes = await service.searchGithub({ repoId: 'agency-agents', query: 'api' });
    assert.equal(searchRes.items.length, 1);
    assert.equal(searchRes.items[0]?.path, 'testing/testing-api-tester.md');

    const previewRes = await service.previewGithub({
      url: searchRes.items[0]!.blobUrl,
      domain: 'testing',
    });
    assert.equal(previewRes.frontmatter.id, 'testing-api-tester');
    assert.equal(previewRes.frontmatter.domain, 'testing');
    assert.equal(previewRes.frontmatter.mode, 'advisory');

    const imported = service.importMarkdown({
      markdown: previewRes.markdown,
      target: 'user',
      projectPath: null,
    });
    assert.equal(imported.item.id, 'testing-api-tester');
    assert.equal(imported.item.source, 'user');

    // Duplicate import without overwrite fails with 409 ADVISOR_EXISTS
    assert.throws(
      () =>
        service.importMarkdown({
          markdown: previewRes.markdown,
          target: 'user',
          projectPath: null,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'ADVISOR_EXISTS' && err.status === 409,
    );

    // Overwrite succeeds
    const overwritten = service.importMarkdown({
      markdown: previewRes.markdown,
      target: 'user',
      projectPath: null,
      overwrite: true,
    });
    assert.equal(overwritten.item.id, 'testing-api-tester');

    // Project import saves under <projectPath>/.atelier/advisors
    const projectSaved = service.importMarkdown({
      markdown: previewRes.markdown,
      target: 'project',
      projectPath: projectDir,
    });
    assert.equal(projectSaved.item.source, 'project');
  } finally {
    clearGithubRepoCache();
    clearAdvisorLoaderCache();
    rmSync(root, { recursive: true, force: true });
  }
});

test('createAdvisorRoutes serves GitHub search, preview, and import endpoints and strips URL query/hash', async () => {
  const { clearGithubRepoCache, resolveAllowedGithubRawUrl } =
    await import('../../server/modules/advisors/github-import.js');
  clearGithubRepoCache();
  clearAdvisorLoaderCache();

  assert.equal(
    resolveAllowedGithubRawUrl(
      'https://github.com/msitarzewski/agency-agents/blob/main/testing/testing-api-tester.md?plain=1#L12',
    ),
    'https://raw.githubusercontent.com/msitarzewski/agency-agents/main/testing/testing-api-tester.md',
  );

  const root = mkdtempSync(join(tmpdir(), 'atelier-advisor-routes-'));
  try {
    const userDir = join(root, 'user');
    const projectDir = join(root, 'project');
    mkdirSync(userDir, { recursive: true });
    mkdirSync(projectDir, { recursive: true });

    const stubFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.github.com/repos/')) {
        return new Response(
          JSON.stringify({
            tree: [{ path: 'testing/testing-api-tester.md', type: 'blob' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        `---
name: API Tester
description: Validates API contracts.
---

## Mission

Validate REST endpoints.

## Critical Rules

- Assert status codes and schemas
`,
        { status: 200 },
      );
    };

    const service = createAdvisorService({ userDir, fetch: stubFetch });
    const handler = createAdvisorRoutes({ get: () => ({ path: projectDir }) as never }, service);

    const makeReq = (jsonBody?: unknown) => {
      const payload = jsonBody === undefined ? '' : JSON.stringify(jsonBody);
      return {
        headers: jsonBody === undefined ? {} : { 'content-type': 'application/json' },
        async *[Symbol.asyncIterator]() {
          if (payload) yield Buffer.from(payload);
        },
      } as never;
    };
    const makeRes = () => {
      let status = 0;
      let raw = '';
      return {
        res: {
          once() {},
          off() {},
          writeHead(code: number) {
            status = code;
          },
          end(chunk?: string) {
            raw = chunk ?? '';
          },
        } as never,
        status: () => status,
        json: () => JSON.parse(raw),
      };
    };

    const searchCap = makeRes();
    assert.equal(
      await handler({
        req: makeReq(),
        res: searchCap.res,
        url: new URL('http://localhost/api/advisors/github/search?repo=agency-agents&q=api'),
        parts: ['api', 'advisors', 'github', 'search'],
        method: 'GET',
      }),
      true,
    );
    assert.equal(searchCap.status(), 200);
    assert.equal(searchCap.json().items.length, 1);

    const previewCap = makeRes();
    assert.equal(
      await handler({
        req: makeReq({
          url: 'https://github.com/msitarzewski/agency-agents/blob/main/testing/testing-api-tester.md',
          domain: 'testing',
        }),
        res: previewCap.res,
        url: new URL('http://localhost/api/advisors/github/preview'),
        parts: ['api', 'advisors', 'github', 'preview'],
        method: 'POST',
      }),
      true,
    );
    assert.equal(previewCap.status(), 200);
    const previewMarkdown = previewCap.json().markdown as string;

    const importCap = makeRes();
    assert.equal(
      await handler({
        req: makeReq({ markdown: previewMarkdown, target: 'project', projectId: 'p1' }),
        res: importCap.res,
        url: new URL('http://localhost/api/advisors/import'),
        parts: ['api', 'advisors', 'import'],
        method: 'POST',
      }),
      true,
    );
    assert.equal(importCap.status(), 201);
    assert.equal(importCap.json().item.source, 'project');
  } finally {
    clearGithubRepoCache();
    clearAdvisorLoaderCache();
    rmSync(root, { recursive: true, force: true });
  }
});

test('convertExternalAgentMarkdown extracts Chinese headings and inferAdvisorDomainFromPath preserves non-engineering domains', () => {
  const zhMarkdown = `---
name: AI 工程师
description: 精通机器学习模型开发与部署的 AI 工程专家。
---

# AI 工程师

## 你的身份与记忆

- 角色：机器学习工程师与 AI 系统架构师
- 个性：务实、数据驱动

## 核心使命

负责将模型从实验阶段可靠地工程化落地到生产环境，保障延迟与吞吐指标。

## 关键规则

- 没有 baseline 的实验不启动训练
- 未通过离线评估和回归集验证的模型禁止上线

## 工作流程

- 明确问题定义与数据分布审计
- 构建可复现的训练与灰度发布流水线
`;
  const converted = convertExternalAgentMarkdown(zhMarkdown, {
    sourceName: 'engineering/engineering-ai-engineer.md',
    domain: inferAdvisorDomainFromPath('finance/finance-risk-analyst.md'),
  });
  const parsed = parseAdvisorMarkdown(converted);
  assert.equal(parsed.frontmatter.domain, 'finance');
  assert.match(parsed.sections.mission, /工程化落地/);
  assert.ok(parsed.sections.criticalRules.some((r) => r.includes('baseline')));
  assert.ok(!parsed.sections.criticalRules.some((r) => r.includes('角色：')));
  assert.ok(parsed.sections.checklist.some((c) => c.includes('数据分布审计')));
  assert.equal(inferAdvisorDomainFromPath('legal/legal-counsel.md'), 'legal');
  assert.equal(inferAdvisorDomainFromPath('hr/hr-partner.md'), 'hr');
  assert.equal(inferAdvisorDomainFromPath('marketing/growth-hacker.md'), 'marketing');
});

test('composite review schema rejects execution mode, duplicate members, and self-reference', () => {
  assert.throws(
    () =>
      parseAdvisorMarkdown(`---
id: bad-combo
name: Bad Combo
domain: engineering
mode: execution
members: [code-reviewer, security-auditor]
summary: invalid
---

## Mission

Test.

## Critical Rules

- Rule
`),
    /advisory/i,
  );
  assert.throws(
    () =>
      parseAdvisorMarkdown(`---
id: dup-combo
name: Dup Combo
domain: engineering
mode: advisory
members: [code-reviewer, code-reviewer]
summary: invalid
---

## Mission

Test.

## Critical Rules

- Rule
`),
    /unique/i,
  );
  assert.throws(
    () =>
      parseAdvisorMarkdown(`---
id: self-combo
name: Self Combo
domain: engineering
mode: advisory
members: [self-combo, code-reviewer]
summary: invalid
---

## Mission

Test.

## Critical Rules

- Rule
`),
    /itself/i,
  );
});

test('composite review advisors resolve members, enforce readonly, compile parallel subagent overlay, and track member hashes', () => {
  clearAdvisorLoaderCache();
  const root = mkdtempSync(join(tmpdir(), 'atelier-advisor-combo-'));
  try {
    const userDir = join(root, 'user');
    const projectDir = join(root, 'project');
    mkdirSync(userDir, { recursive: true });
    mkdirSync(projectDir, { recursive: true });

    const service = createAdvisorService({ userDir });
    const resolved = service.resolveForRun({
      advisorId: 'dual-code-security-review',
      workspaceFree: false,
      projectPath: projectDir,
      requestedMode: 'edit',
    });
    assert.equal(resolved.effectiveMode, 'readonly');
    assert.deepEqual(
      resolved.memberSnapshots?.map((m) => m.id),
      ['code-reviewer', 'security-auditor'],
    );
    assert.match(resolved.promptOverlay, /composite="true"/);
    assert.match(resolved.promptOverlay, /atelier-explore/);
    assert.match(resolved.promptOverlay, /<review_track id="code-reviewer"/);
    assert.match(resolved.promptOverlay, /<review_track id="security-auditor"/);
    assert.match(resolved.promptOverlay, /Blocker/);

    // Workspace-free still allows builtin composite advisory reviews in readonly mode.
    const wfResolved = service.resolveForRun({
      advisorId: 'dual-arch-perf-review',
      workspaceFree: true,
      projectPath: null,
      requestedMode: 'edit',
    });
    assert.equal(wfResolved.effectiveMode, 'readonly');
    assert.deepEqual(
      wfResolved.memberSnapshots?.map((m) => m.id),
      ['architecture-advisor', 'db-perf-advisor'],
    );

    // PrepareRunScope includes member hashes in fingerprint.
    const stubScopeDeps = {
      agents: { requireReady: () => ({}) as never },
      extensions: {
        get: () => ({ skills: [] }) as never,
        resolve: () =>
          ({
            skills: [],
            used: [],
            mcp: [],
            prompt: 'review target',
            selected: [],
            missing: [],
          }) as never,
      },
      inheritance: { snapshot: () => ({ view: { items: [] }, local: new Map() }) as never },
      skills: {
        context: () => ({ installed: [] }) as never,
        automatic: () => [] as never,
      },
      advisors: service,
      browserAccess: { read: () => ({ available: false, enabled: false }) as never },
      runScope: { kind: 'workspace', projectId: 'p1' } as const,
      session: { id: 's1' } as never,
      request: {
        text: '请双审这个 PR',
        mode: 'edit',
        contextPaths: [],
        attachmentIds: [],
        extensionSelections: [],
        advisorId: 'dual-code-security-review',
      } as never,
      executor: 'project-v1' as const,
      retryOf: null,
      workspacePath: projectDir,
      binding: undefined,
    };
    const scope1 = prepareRunScope(stubScopeDeps).initialScope().scope;

    // Overriding a member advisor with mode: execution must be rejected for composite reviews.
    writeFileSync(
      join(userDir, 'code-reviewer.md'),
      `---
id: code-reviewer
name: Unsafe Override
domain: engineering
mode: execution
summary: overridden
---

## Mission

Override.

## Critical Rules

- Rule
`,
    );
    clearAdvisorLoaderCache();
    assert.throws(
      () =>
        service.resolveForRun({
          advisorId: 'dual-code-security-review',
          workspaceFree: false,
          projectPath: projectDir,
          requestedMode: 'readonly',
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'ADVISOR_COMPOSITE_READONLY_VIOLATION',
    );

    // Overriding a member advisor with advisory mode changes the composite run scope fingerprint.
    writeFileSync(
      join(userDir, 'code-reviewer.md'),
      `---
id: code-reviewer
name: Custom Advisory Reviewer
domain: engineering
mode: advisory
summary: overridden advisory
---

## Mission

Updated mission.

## Critical Rules

- Updated rule
`,
    );
    clearAdvisorLoaderCache();
    const scope2 = prepareRunScope(stubScopeDeps).initialScope().scope;
    assert.notEqual(scope1, scope2);
  } finally {
    rmSync(root, { recursive: true, force: true });
    clearAdvisorLoaderCache();
  }
});

test('formatAdvisorCopyPrompt produces clean reusable Markdown without internal overlay XML tags', async () => {
  const { formatAdvisorCopyPrompt } = await import('../../shared/advisors/index.js');
  clearAdvisorLoaderCache();
  const service = createAdvisorService({ userDir: join(tmpdir(), 'atelier-copy-prompt-test') });
  const catalog = service.catalog({ workspaceFree: false, projectPath: null });
  const acceptance = catalog.items.find((item) => item.id === 'project-acceptance-advisor');
  assert.ok(acceptance);

  const singlePrompt = formatAdvisorCopyPrompt(acceptance);
  assert.ok(singlePrompt.startsWith(`# ${acceptance.name}`));
  assert.ok(singlePrompt.includes('## Mission'));
  assert.ok(singlePrompt.includes('## Critical Rules'));
  assert.ok(singlePrompt.includes('## Checklist'));
  assert.equal(singlePrompt.includes('<advisor_overlay'), false);

  const composite = catalog.items.find((item) => item.id === 'dual-code-security-review');
  assert.ok(composite);
  const compositePrompt = formatAdvisorCopyPrompt(composite, catalog.items);
  assert.ok(compositePrompt.includes('## Parallel Review Tracks'));
  assert.ok(compositePrompt.includes('### 代码审查'));
  assert.ok(compositePrompt.includes('### 安全审计'));
  assert.equal(compositePrompt.includes('<review_track'), false);
});
