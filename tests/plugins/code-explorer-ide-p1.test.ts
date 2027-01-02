/**
 * @file 验证 Code Explorer IDE Batch P1 的三项增效能力：代码大纲（Outline）、AI 会话双向联动（选区引用与 AI 修改标注）及中英文双语跟随。
 * @implementation 覆盖 outline-utils 多语言提取、ai-link-utils 引用格式化、i18n 双语词典完整性、worker AI 修改追踪 IPC 与静态 CSS/契约守卫。
 * @updated 2026-12-26T03:42:00-06:00
 */
import assert from 'node:assert/strict';
import { createPluginAgentHooksDispatcher } from '../../server/modules/plugins/external/agent-hooks.js';
import type { PluginLifecycleService } from '../../server/modules/plugins/types.js';
import { fork } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { formatCodeReferenceForChat } from '../../examples/plugins/code-explorer-ide/src/client/ai-link-utils.js';
import {
  formatPluginMessage,
  PLUGIN_I18N_DICTIONARIES,
  resolvePluginLocale,
} from '../../examples/plugins/code-explorer-ide/src/client/i18n.js';
import {
  extractDocumentSymbols,
  mapLspDocumentSymbolsToOutline,
} from '../../examples/plugins/code-explorer-ide/src/client/outline-utils.js';
import { normalizeDocumentSymbols } from '../../server/modules/lsp/document-symbols.js';
import {
  extractTouchedPathsFromToolInput,
  mergeAiTouchedFiles,
} from '../../examples/plugins/code-explorer-ide/src/worker/ai-activity-utils.js';

const REPO_ROOT = process.cwd();
const PLUGIN_ROOT = resolve(REPO_ROOT, 'examples/plugins/code-explorer-ide');

test('extractDocumentSymbols extracts symbols accurately across TS/TSX, Python, Go, Rust, Markdown, and JSON', () => {
  const tsSource = [
    '/* comment with function fake() {} */',
    'export interface UserConfig {',
    '  id: string;',
    '}',
    'export type UserId = string;',
    'export enum Role { Admin, Guest }',
    'export class SessionManager {',
    '  async connect(url: string) {',
    '    if (url) return true;',
    '  }',
    '}',
    'export const buildClient = (id: string) => id;',
    'export async function startServer() {}',
  ].join('\n');

  const tsSyms = extractDocumentSymbols(tsSource, 'src/session.ts');
  assert.deepEqual(
    tsSyms.map((s) => `${s.kind}:${s.name}@${s.line}`),
    [
      'interface:UserConfig@2',
      'type:UserId@5',
      'enum:Role@6',
      'class:SessionManager@7',
      'method:connect@8',
      'function:buildClient@12',
      'function:startServer@13',
    ],
  );

  const pySyms = extractDocumentSymbols(
    'class Worker:\n    async def run(self):\n        pass\ndef main():\n    pass\n',
    'worker.py',
  );
  assert.deepEqual(
    pySyms.map((s) => `${s.kind}:${s.name}@${s.line}`),
    ['class:Worker@1', 'method:run@2', 'function:main@4'],
  );

  const goSyms = extractDocumentSymbols(
    'type Store interface {}\ntype Client struct {}\nfunc (c *Client) Fetch() {}\nfunc NewClient() {}\n',
    'client.go',
  );
  assert.deepEqual(
    goSyms.map((s) => `${s.kind}:${s.name}@${s.line}`),
    ['interface:Store@1', 'class:Client@2', 'method:Fetch@3', 'function:NewClient@4'],
  );

  const rsSyms = extractDocumentSymbols(
    'pub struct Engine {}\npub trait Runner {}\npub enum Mode {}\npub async fn start() {}\n',
    'lib.rs',
  );
  assert.deepEqual(
    rsSyms.map((s) => `${s.kind}:${s.name}@${s.line}`),
    ['class:Engine@1', 'interface:Runner@2', 'enum:Mode@3', 'function:start@4'],
  );

  const mdSyms = extractDocumentSymbols(
    '# Title\n```bash\n# not a heading\n```\n## Section One\n### Sub\n',
    'README.md',
  );
  assert.deepEqual(
    mdSyms.map((s) => `${s.name}@${s.line}:d${s.depth}`),
    ['Title@1:d0', 'Section One@5:d1', 'Sub@6:d2'],
  );

  const jsonSyms = extractDocumentSymbols(
    '{\n  "name": "app",\n  "version": "1.0.0"\n}\n',
    'package.json',
  );
  assert.deepEqual(
    jsonSyms.map((s) => `${s.name}@${s.line}`),
    ['name@2', 'version@3'],
  );
});

test('formatCodeReferenceForChat formats single lines, line ranges, fenced snippets, and nested backticks safely', () => {
  assert.equal(
    formatCodeReferenceForChat({ path: 'src/app.ts', startLine: 18 }),
    '`@src/app.ts:L18`',
  );

  const ranged = formatCodeReferenceForChat({
    path: '/src/app.ts',
    startLine: 11,
    endLine: 25,
    snippet: 'const x = 1;\nreturn x;',
    language: 'typescript',
  });
  assert.equal(ranged, '`@src/app.ts:L11-L25`\n```typescript\nconst x = 1;\nreturn x;\n```');

  const withTicks = formatCodeReferenceForChat({
    path: 'README.md',
    startLine: 1,
    endLine: 3,
    snippet: '```ts\nconst a = 1;\n```',
    language: 'markdown',
  });
  assert.ok(withTicks.includes('~~~~markdown\n'));
});

test('bilingual i18n resolves host locale accurately and keeps en/zh keys in 100% parity', () => {
  assert.equal(resolvePluginLocale('zh-CN'), 'zh');
  assert.equal(resolvePluginLocale('zh'), 'zh');
  assert.equal(resolvePluginLocale('en-US'), 'en');
  assert.equal(resolvePluginLocale(''), 'en');

  const enKeys = Object.keys(PLUGIN_I18N_DICTIONARIES.en).sort();
  const zhKeys = Object.keys(PLUGIN_I18N_DICTIONARIES.zh).sort();
  assert.deepEqual(zhKeys, enKeys);

  for (const key of enKeys) {
    const k = key as keyof typeof PLUGIN_I18N_DICTIONARIES.en;
    assert.ok(PLUGIN_I18N_DICTIONARIES.en[k].trim().length > 0, `Empty en message for ${key}`);
    assert.ok(PLUGIN_I18N_DICTIONARIES.zh[k].trim().length > 0, `Empty zh message for ${key}`);
  }

  assert.equal(
    formatPluginMessage('zh', 'editor.quoteRangeToChat', { start: 10, end: 22 }),
    '引用 L10-22',
  );
  assert.equal(
    formatPluginMessage('en', 'editor.quoteRangeToChat', { start: 10, end: 22 }),
    'Ask AI (L10-22)',
  );
});

test('ai-activity-utils extracts workspace-relative paths, ignores read-only tools and escapes, and merges newest-first', () => {
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Edit', { file_path: '/repo/src/app.ts' }, '/repo'),
    ['src/app.ts'],
  );
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Read', { file_path: '/repo/src/app.ts' }, '/repo'),
    [],
  );
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Write', { file_path: '/etc/passwd' }, '/repo'),
    [],
  );
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Write', { path: '../secret.txt' }, '/repo'),
    [],
  );
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Write', { path: 'src/bad\0.ts' }, '/repo'),
    [],
  );
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Write', { path: 'src/bad\n.ts' }, '/repo'),
    [],
  );
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Write', { path: 'src/bad\r.ts' }, '/repo'),
    [],
  );
  assert.deepEqual(
    extractTouchedPathsFromToolInput('Write', { path: 'src/bad\x1f.ts' }, '/repo'),
    [],
  );
  assert.deepEqual(extractTouchedPathsFromToolInput('Write', { path: '~/.bashrc' }, '/repo'), []);

  const merged = mergeAiTouchedFiles(
    [{ path: 'src/old.ts', toolName: 'Edit', runId: 'r1', at: 1 }],
    ['src/new.ts', 'src/old.ts'],
    { toolName: 'Write', runId: 'r2', at: 2 },
  );
  assert.deepEqual(
    merged.map((m) => m.path),
    ['src/new.ts', 'src/old.ts'],
  );
  assert.equal(merged[1]?.runId, 'r2');
});

test('worker tracks AI-modified files across beforeToolCall/afterToolCall and supports get/clear RPCs', async () => {
  const workerPath = join(PLUGIN_ROOT, 'worker/index.mjs');
  const child = fork(workerPath, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });

  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  const workerEvents: Array<{ event: string; payload?: unknown }> = [];

  child.on('message', (raw: unknown) => {
    const msg = raw as Record<string, unknown>;
    if (msg.kind === 'worker.event' && typeof msg.event === 'string') {
      workerEvents.push({ event: msg.event, payload: msg.payload });
      return;
    }
    if (typeof msg.id === 'string' && typeof msg.ok === 'boolean') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(String((msg.error as { message?: string })?.message || 'error')));
    }
  });

  let seq = 0;
  const callWorker = (method: string, params: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((resolvePromise, rejectPromise) => {
      const id = `req-${++seq}`;
      pending.set(id, {
        resolve: (v) => resolvePromise((v ?? {}) as Record<string, unknown>),
        reject: rejectPromise,
      });
      child.send({ id, method, params });
    });

  try {
    // 1. Successful Edit tool call records file
    await callWorker('hooks.beforeToolCall', {
      runId: 'run-1',
      toolName: 'Edit',
      toolInput: { file_path: 'src/index.ts' },
    });
    await callWorker('hooks.afterToolCall', {
      runId: 'run-1',
      toolName: 'Edit',
      ok: true,
    });

    // 2. Failed Write tool call does NOT record file
    await callWorker('hooks.beforeToolCall', {
      runId: 'run-1',
      toolName: 'Write',
      toolInput: { file_path: 'src/failed.ts' },
    });
    await callWorker('hooks.afterToolCall', {
      runId: 'run-1',
      toolName: 'Write',
      ok: false,
    });

    const listed = (await callWorker('activity.getAiTouchedFiles', {})) as {
      files: Array<{ path: string }>;
    };
    assert.deepEqual(
      listed.files.map((f) => f.path),
      ['src/index.ts'],
    );
    assert.ok(workerEvents.some((e) => e.event === 'workspace.aiTouched'));

    // 2b. Out-of-order concurrent tool calls keyed by toolCallId pair accurately
    await callWorker('hooks.beforeToolCall', {
      runId: 'run-2',
      toolCallId: 'call-fail',
      toolName: 'Edit',
      toolInput: { file_path: 'src/aborted.ts' },
    });
    await callWorker('hooks.beforeToolCall', {
      runId: 'run-2',
      toolCallId: 'call-ok',
      toolName: 'Edit',
      toolInput: { file_path: 'src/succeeded.ts' },
    });
    await callWorker('hooks.afterToolCall', {
      runId: 'run-2',
      toolCallId: 'call-ok',
      toolName: 'Edit',
      ok: true,
    });
    await callWorker('hooks.afterToolCall', {
      runId: 'run-2',
      toolCallId: 'call-fail',
      toolName: 'Edit',
      ok: false,
    });
    const afterOoo = (await callWorker('activity.getAiTouchedFiles', {})) as {
      files: Array<{ path: string }>;
    };
    assert.deepEqual(
      afterOoo.files.map((f) => f.path),
      ['src/succeeded.ts', 'src/index.ts'],
    );

    // 2c. Non-true outcomes ('stopped' / 'unknown') do NOT record files as AI-modified
    await callWorker('hooks.beforeToolCall', {
      runId: 'run-3',
      toolCallId: 'call-stopped',
      toolName: 'Edit',
      toolInput: { file_path: 'src/stopped.ts' },
    });
    await callWorker('hooks.afterToolCall', {
      runId: 'run-3',
      toolCallId: 'call-stopped',
      toolName: 'Edit',
      ok: 'stopped',
    });
    await callWorker('hooks.beforeToolCall', {
      runId: 'run-3',
      toolCallId: 'call-unknown',
      toolName: 'Write',
      toolInput: { file_path: 'src/unknown.ts' },
    });
    await callWorker('hooks.afterToolCall', {
      runId: 'run-3',
      toolCallId: 'call-unknown',
      toolName: 'Write',
      ok: 'unknown',
    });
    const afterNonTrue = (await callWorker('activity.getAiTouchedFiles', {})) as {
      files: Array<{ path: string }>;
    };
    assert.deepEqual(
      afterNonTrue.files.map((f) => f.path),
      ['src/succeeded.ts', 'src/index.ts'],
    );

    // 2d. hooks.onRunCompleted purges leftover pendingAiToolPaths for that runId
    await callWorker('hooks.beforeToolCall', {
      runId: 'run-stale',
      toolCallId: 'call-orphan',
      toolName: 'Edit',
      toolInput: { file_path: 'src/orphan.ts' },
    });
    await callWorker('hooks.onRunCompleted', { runId: 'run-stale', status: 'completed' });
    await callWorker('hooks.afterToolCall', {
      runId: 'run-stale',
      toolCallId: 'call-orphan',
      toolName: 'Edit',
      ok: true,
    });
    const afterPurge = (await callWorker('activity.getAiTouchedFiles', {})) as {
      files: Array<{ path: string }>;
    };
    assert.deepEqual(
      afterPurge.files.map((f) => f.path),
      ['src/succeeded.ts', 'src/index.ts'],
    );

    // 3. Clear resets list
    await callWorker('activity.clearAiTouchedFiles', {});
    const afterClear = (await callWorker('activity.getAiTouchedFiles', {})) as {
      files: Array<{ path: string }>;
    };
    assert.deepEqual(afterClear.files, []);
  } finally {
    child.kill();
  }
});

test('P1 static contract: CSS tokens, zero native dialogs, OutlinePanel & Quote-to-Chat wiring', () => {
  const outlineSrc = readFileSync(join(PLUGIN_ROOT, 'src/client/OutlinePanel.tsx'), 'utf-8');
  assert.equal(/\bwindow\.(prompt|confirm|alert)\b/.test(outlineSrc), false);

  const codeViewerDir = join(PLUGIN_ROOT, 'src/client/code-viewer');
  const codeViewerSrc = [
    readFileSync(join(PLUGIN_ROOT, 'src/client/CodeViewerSurface.tsx'), 'utf-8'),
    ...readdirSync(codeViewerDir)
      .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
      .sort()
      .map((f) => readFileSync(join(codeViewerDir, f), 'utf-8')),
  ].join('\n');
  assert.ok(codeViewerSrc.includes('handleQuoteToChat'));
  assert.ok(codeViewerSrc.includes('onSelectionChange={setSelection}'));

  const bridgeSrc = readFileSync(
    resolve(REPO_ROOT, 'frontend/src/app/workspace/use-workbench-plugin-bridge.ts'),
    'utf-8',
  );
  assert.ok(bridgeSrc.includes('workbenchNavigationStore.returnToChat()'));

  const css = readdirSync(join(PLUGIN_ROOT, 'src/client/styles'))
    .filter((f) => f.endsWith('.css'))
    .sort()
    .map((f) => readFileSync(join(PLUGIN_ROOT, 'src/client/styles', f), 'utf-8'))
    .join('\n');
  const definedVars = new Set(Array.from(css.matchAll(/(--ce-[a-z0-9-]+)\s*:/gi), (m) => m[1]));
  const usedVars = new Set(Array.from(css.matchAll(/var\((--ce-[a-z0-9-]+)\)/gi), (m) => m[1]));
  for (const v of usedVars) {
    assert.ok(definedVars.has(v), `Undefined CSS token referenced in styles.css: ${v}`);
  }
});

test('host createPluginAgentHooksDispatcher forwards workspacePath and toolCallId to worker', async () => {
  const calls: Array<{ pluginId: string; method: string; params: Record<string, unknown> }> = [];
  const fakeLifecycle = {
    readPreferences: () => ({ allowTrustedHostPlugins: true }),
    listInstalled: () => [
      {
        id: 'community.code-explorer-ide',
        trustLevel: 'trusted-host',
        packageDigest: 'sha256:test',
        trustedApprovedDigest: 'sha256:test',
        grantedPermissions: ['backend-worker'],
        manifest: {
          serverEntry: 'worker/index.mjs',
          contributes: {
            agentHooks: [
              { hook: 'beforeToolCall', method: 'hooks.beforeToolCall', policy: 'fail-open' },
              { hook: 'afterToolCall', method: 'hooks.afterToolCall', policy: 'fail-open' },
            ],
          },
        },
      },
    ],
    isEnabled: () => true,
  } as unknown as PluginLifecycleService;

  const dispatcher = createPluginAgentHooksDispatcher({
    lifecycle: fakeLifecycle,
    workerHost: {
      call: async (pluginId, method, params) => {
        calls.push({ pluginId, method, params: params as Record<string, unknown> });
        return { action: 'allow' };
      },
    },
  });

  const ctx = {
    runId: 'run-host-1',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    workspacePath: '/abs/repo',
    mode: 'edit' as const,
  };

  const decision = await dispatcher.runBeforeToolCall(ctx, {
    toolName: 'Edit',
    toolInput: { file_path: '/abs/repo/src/app.ts' },
    toolCallId: 'toolu_123',
  });
  assert.equal(decision.action, 'allow');

  dispatcher.dispatchAfterToolCall(ctx, {
    toolName: 'Edit',
    ok: true,
    outputPreview: 'ok',
    toolCallId: 'toolu_123',
  });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.method, 'hooks.beforeToolCall');
  assert.equal(calls[0]?.params.workspacePath, '/abs/repo');
  assert.equal(calls[0]?.params.toolCallId, 'toolu_123');
  assert.equal(calls[1]?.method, 'hooks.afterToolCall');
  assert.equal(calls[1]?.params.workspacePath, '/abs/repo');
  assert.equal(calls[1]?.params.toolCallId, 'toolu_123');
});

test('normalizeDocumentSymbols and mapLspDocumentSymbolsToOutline handle hierarchical and flat LSP symbols', () => {
  const hierarchical = normalizeDocumentSymbols([
    {
      name: 'UserService',
      kind: 5,
      range: { start: { line: 4, character: 0 }, end: { line: 30, character: 1 } },
      selectionRange: { start: { line: 4, character: 6 }, end: { line: 4, character: 17 } },
      children: [
        {
          name: 'loadUser',
          detail: '(id: string)',
          kind: 6,
          range: { start: { line: 8, character: 2 }, end: { line: 15, character: 3 } },
          selectionRange: { start: { line: 8, character: 8 }, end: { line: 8, character: 16 } },
        },
      ],
    },
  ]);

  assert.equal(hierarchical.length, 2);
  assert.equal(hierarchical[0]?.name, 'UserService');
  assert.equal(hierarchical[0]?.line, 5);
  assert.equal(hierarchical[0]?.column, 7);
  assert.equal(hierarchical[0]?.depth, 0);
  assert.equal(hierarchical[1]?.name, 'loadUser');
  assert.equal(hierarchical[1]?.line, 9);
  assert.equal(hierarchical[1]?.depth, 1);

  const flat = normalizeDocumentSymbols([
    {
      name: 'helperFn',
      kind: 12,
      location: {
        uri: 'file:///repo/src/a.ts',
        range: { start: { line: 1, character: 0 }, end: { line: 3, character: 1 } },
      },
    },
  ]);
  assert.equal(flat.length, 1);
  assert.equal(flat[0]?.name, 'helperFn');
  assert.equal(flat[0]?.line, 2);

  const mapped = mapLspDocumentSymbolsToOutline([...hierarchical, ...flat]);
  assert.deepEqual(
    mapped.map((m) => ({ name: m.name, kind: m.kind, depth: m.depth })),
    [
      { name: 'UserService', kind: 'class', depth: 0 },
      { name: 'loadUser', kind: 'method', depth: 1 },
      { name: 'helperFn', kind: 'function', depth: 0 },
    ],
  );
});
