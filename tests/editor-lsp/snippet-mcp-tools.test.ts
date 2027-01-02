/**
 * @file 验证代码片段 5 个按需 MCP 工具的挂载门控、requireManual 零信任审批、writeProject 写租约、诊断阻断与敏感信息脱敏。
 * @implementation 使用隔离临时目录上的真实 SnippetService 配合最小化 MCP 宿主桩，完整覆盖正向与失败路径。
 * @updated 2026-12-30T15:42:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { createSnippetService } from '#server/modules/editor-extensions/index.js';
import {
  SNIPPET_ARCHITECT_ADVISOR_ID,
  registerSnippetTools,
  shouldRegisterSnippetTools,
  type SnippetToolHost,
} from '#server/modules/runs/mcp-tools/snippet-tools.js';
import type { ToolRegistration } from '#server/modules/runs/mcp-tools/types.js';
import type { RequestedOperation } from '#server/infra/agent/permissions.js';

type HandlerFn = (args: Record<string, unknown>, id: string) => Promise<unknown>;

function createMockRegistrar() {
  const handlers = new Map<string, HandlerFn>();
  const registration: ToolRegistration = {
    path: z.string().min(1).max(1000),
    reason: z.string().min(1).max(1000),
    mcpTools: [],
    custom: ((name: string, _desc: string, _schema: z.ZodRawShape, handler: HandlerFn) => {
      handlers.set(name, handler);
      return { name } as unknown as ToolRegistration['mcpTools'][number];
    }) as unknown as ToolRegistration['custom'],
  };
  return { handlers, registration };
}

test('shouldRegisterSnippetTools mounts only on explicit snippet intent or session continuation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-snippet-mcp-'));
  try {
    const snippets = createSnippetService({
      dataDir: root,
      resolveProjectRoot: () => root,
    });

    const baseHost: SnippetToolHost = {
      run: { prompt: 'Help me fix this CSS flexbox layout' } as SnippetToolHost['run'],
      projectId: 'p1',
      allowed: () => true,
      verifyCurrent: () => {},
      toolSignal: () => new AbortController().signal,
      approve: async () => undefined,
      writeProject: async (fn) => fn(),
      snippets,
    };

    assert.equal(shouldRegisterSnippetTools(baseHost), false);

    assert.equal(
      shouldRegisterSnippetTools({
        ...baseHost,
        run: { prompt: '帮我加一个 Nginx 反向代理代码片段' } as SnippetToolHost['run'],
      }),
      true,
    );

    assert.equal(
      shouldRegisterSnippetTools({
        ...baseHost,
        run: { prompt: '继续刚才的操作' } as SnippetToolHost['run'],
        listSessionUiTools: () => [{ name: 'mcp__atelier__snippet_list_packs' }] as never,
      }),
      true,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('snippet MCP tools enforce requireManual approval, writeProject lease, diagnostic gate, and secret redaction', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-snippet-mcp-exec-'));
  const dataDir = join(root, 'data');
  const projectDir = join(root, 'project');
  await mkdir(dataDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });

  try {
    const snippets = createSnippetService({
      dataDir,
      resolveProjectRoot: (id) => (id === 'p1' ? projectDir : null),
    });

    const approvals: RequestedOperation[] = [];
    let writeLeaseCount = 0;
    let verifyCount = 0;

    const host: SnippetToolHost = {
      run: { prompt: 'Create a TypeScript snippet pack', mode: 'edit' } as SnippetToolHost['run'],
      projectId: 'p1',
      allowed: () => true,
      verifyCurrent: () => {
        verifyCount++;
      },
      toolSignal: () => new AbortController().signal,
      approve: async (op) => {
        approvals.push(op);
      },
      writeProject: async (fn) => {
        writeLeaseCount++;
        return fn();
      },
      snippets,
    };

    const { handlers, registration } = createMockRegistrar();
    registerSnippetTools(host, registration);
    assert.deepEqual([...handlers.keys()].sort(), [
      'snippet_delete',
      'snippet_get_pack',
      'snippet_list_packs',
      'snippet_patch_items',
      'snippet_upsert',
      'snippet_validate',
    ]);

    // 1. snippet_list_packs
    const listRes = (await handlers.get('snippet_list_packs')?.({}, 't1')) as {
      count: number;
    };
    assert.ok(listRes.count >= 5);

    // 2. snippet_upsert rejects error-level diagnostics (unescaped JS ${res.status}) BEFORE approval
    const upsertHandler = handlers.get('snippet_upsert');
    assert.ok(upsertHandler);
    await assert.rejects(
      () =>
        upsertHandler(
          {
            scope: 'project',
            expectedSha256: null,
            reason: 'add fetch helper',
            pack: {
              schemaVersion: 2,
              id: 'bad-pack',
              name: 'Bad Pack',
              languages: ['typescript'],
              enabled: true,
              snippets: [
                {
                  id: 'bad.fetch',
                  prefix: 'bfetch',
                  body: 'throw new Error(`HTTP ${res.status}`);',
                },
              ],
            },
          },
          't2',
        ),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: string }).code === 'SNIPPET_VALIDATION_FAILED',
    );
    assert.equal(approvals.length, 0, 'invalid snippet must be blocked before manual approval');

    // 3. Valid snippet_upsert triggers requireManual: true + writeProject lease + redacts secret in reason
    const upsertRes = (await handlers.get('snippet_upsert')?.(
      {
        scope: 'project',
        expectedSha256: null,
        reason: 'Using token sk-1234567890abcdefghijklmnop123456',
        pack: {
          schemaVersion: 2,
          id: 'good-pack',
          name: 'Good Pack',
          languages: ['typescript'],
          enabled: true,
          snippets: [
            {
              id: 'good.fetch',
              prefix: 'gfetch',
              body: 'const res = await fetch(${1:url});',
            },
          ],
        },
      },
      't3',
    )) as { saved: boolean; sha256: string };

    assert.equal(upsertRes.saved, true);
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0]?.requireManual, true);
    assert.doesNotMatch(
      approvals[0]?.reason ?? '',
      /sk-1234567890abcdefghijklmnop123456/,
      'secrets must be redacted from approval reason',
    );
    assert.equal(writeLeaseCount, 1);
    assert.ok(verifyCount >= 3);

    // 4. snippet_delete triggers requireManual: true + writeProject lease
    const delRes = (await handlers.get('snippet_delete')?.(
      {
        scope: 'project',
        packId: 'good-pack',
        expectedSha256: upsertRes.sha256,
        reason: 'cleanup test pack',
      },
      't4',
    )) as { deleted: boolean };
    assert.equal(delRes.deleted, true);
    assert.equal(approvals.length, 2);
    assert.equal(approvals[1]?.requireManual, true);
    assert.equal(writeLeaseCount, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('shouldRegisterSnippetTools mounts unconditionally for snippet-architect advisor and supports includeBodies=false + snippet_patch_items', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-snippet-mcp-patch-'));
  const dataDir = join(root, 'data');
  const projectDir = join(root, 'project');
  await mkdir(dataDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });
  try {
    const service = createSnippetService({
      dataDir,
      resolveProjectRoot: (id) => (id === 'proj-1' ? projectDir : null),
    });

    const advisorHost = {
      run: {
        id: 'r-adv',
        prompt: 'Add a useQuery helper for this repo',
        mode: 'edit',
        advisor: {
          id: SNIPPET_ARCHITECT_ADVISOR_ID,
          name: '代码片段工坊专家',
          mode: 'execution',
          hash: 'h1',
        },
      } as never,
      getCurrentRun: () => ({ id: 'r-adv', mode: 'edit' }) as never,
      projectId: 'proj-1',
      allowed: () => true,
      verifyCurrent: () => {},
      toolSignal: () => new AbortController().signal,
      approve: async () => {},
      writeProject: async <T>(fn: () => Promise<T>) => fn(),
      listSessionUiTools: () => [],
      snippets: service,
    };

    assert.equal(shouldRegisterSnippetTools(advisorHost), true);

    const handlers = new Map<
      string,
      (args: Record<string, unknown>, id: string) => Promise<unknown>
    >();
    const registration = {
      mcpTools: [] as unknown[],
      reason: z.string().min(1),
      custom: (name: string, _desc: string, _schema: unknown, handler: never) => {
        handlers.set(name, handler);
        return { name };
      },
    };
    registerSnippetTools(advisorHost, registration as never);

    // Seed initial pack with 2 items
    const created = (await handlers.get('snippet_upsert')?.(
      {
        scope: 'project',
        expectedSha256: null,
        reason: 'seed pack',
        pack: {
          schemaVersion: 2,
          id: 'hooks',
          name: 'Hooks',
          languages: ['typescript'],
          enabled: true,
          snippets: [
            { id: 'h.one', prefix: 'h1', detail: 'Hook 1', body: 'const a = $1;' },
            { id: 'h.two', prefix: 'h2', detail: 'Hook 2', body: 'const b = $1;' },
          ],
        },
      },
      'p1',
    )) as { saved: boolean; sha256: string };
    assert.equal(created.saved, true);

    // Compact read without bodies
    const compact = (await handlers.get('snippet_get_pack')?.(
      { layer: 'project', packId: 'hooks', includeBodies: false },
      'p2',
    )) as { sha256: string; pack: { snippets: Array<Record<string, unknown>> } };
    assert.equal(compact.pack.snippets.length, 2);
    assert.equal('body' in (compact.pack.snippets[0] ?? {}), false);

    // Surgical patch: remove h.one, add h.three, keep h.two untouched
    const patched = (await handlers.get('snippet_patch_items')?.(
      {
        scope: 'project',
        packId: 'hooks',
        expectedSha256: compact.sha256,
        removeIds: ['h.one'],
        upsert: [{ id: 'h.three', prefix: 'h3', detail: 'Hook 3', body: 'const c = $1;' }],
        reason: 'replace h1 with h3',
      },
      'p3',
    )) as { saved: boolean; snippetCount: number };
    assert.equal(patched.saved, true);
    assert.equal(patched.snippetCount, 2);

    const after = await service.getPack('project', 'hooks', 'proj-1');
    assert.deepEqual(
      after.pack.snippets.map((s) => s.id),
      ['h.two', 'h.three'],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
