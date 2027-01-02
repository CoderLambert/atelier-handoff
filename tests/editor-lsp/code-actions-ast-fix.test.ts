/**
 * @file 验证无状态 AST 行内 AI 修复（context-builder、dry-run-gate、ast-fix-runner 与 HTTP SSE 路由）。
 * @implementation 覆盖路径穿越/敏感文件/保留前缀 400、二次微调 400、256 KB 413、逆序非重叠补丁无漂移、虚拟兄弟 URI Dry-Run 自愈 1 次、自愈失败降级 degraded 与超时 504。
 * @updated 2026-12-27T10:55:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import {
  AST_FIX_ERROR_CODES,
  AST_FIX_MAX_CONTENT_BYTES,
  astFixSseEventSchema,
  type AstFixRequest,
  type AstFixSseEvent,
} from '#shared/code-actions/ast-fix.js';
import { AppError } from '#shared/errors.js';
import type { LspDiagnostic, LspTextEdit } from '#shared/lsp/index.js';
import { createAstFixRoutes } from '#server/http/code-actions/ast-fix-routes.js';
import {
  applyInlineDiffEdits,
  computeInlineDiffLines,
} from '../../frontend/src/components/code/monaco-inline-diff-logic.js';
import {
  applyNonOverlappingTextEdits,
  buildAstFixContext,
  validateAstFixFilePath,
  runAstFixSession,
} from '#server/modules/code-actions/index.js';

function makeDiagnostic(overrides: Partial<LspDiagnostic> = {}): LspDiagnostic {
  return {
    path: 'src/demo.ts',
    line: 4,
    column: 3,
    endLine: 4,
    endColumn: 20,
    severity: 'error',
    code: 'no-window-dialog',
    source: 'ast-grep',
    message: 'Avoid blocking window.alert() in runtime UI.',
    ...overrides,
  };
}

function createJsonReq(payload: unknown): IncomingMessage {
  const buf = Buffer.from(JSON.stringify(payload), 'utf8');
  const stream = Readable.from([buf]) as unknown as IncomingMessage;
  stream.headers = { 'content-type': 'application/json' };
  return stream;
}

function createSseMockRes(): {
  readonly res: ServerResponse;
  statusCode: number;
  readonly chunks: string[];
  ended: boolean;
} {
  const state = { statusCode: 200, chunks: [] as string[], ended: false };
  const res = {
    writeHead(status: number) {
      state.statusCode = status;
      return res;
    },
    write(chunk: string | Buffer) {
      state.chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) {
        state.chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      }
      state.ended = true;
      return res;
    },
    on() {
      return res;
    },
    once() {
      return res;
    },
    off() {
      return res;
    },
  } as unknown as ServerResponse;
  return {
    res,
    get statusCode() {
      return state.statusCode;
    },
    get chunks() {
      return state.chunks;
    },
    get ended() {
      return state.ended;
    },
  };
}

function parseSseEvents(chunks: readonly string[]): AstFixSseEvent[] {
  const raw = chunks.join('');
  const events: AstFixSseEvent[] = [];
  for (const frame of raw.split('\n\n')) {
    const dataLine = frame.split('\n').find((line) => line.startsWith('data:'));
    if (!dataLine) continue;
    const jsonText = dataLine.slice(5).trim();
    if (!jsonText) continue;
    events.push(astFixSseEventSchema.parse(JSON.parse(jsonText)));
  }
  return events;
}

test('buildAstFixContext rejects traversal, sensitive files, and reserved dry-run prefix with 400 AST_FIX_INVALID_PATH', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'ast-fix-ctx-'));
  try {
    await mkdir(join(projectRoot, 'src'), { recursive: true });
    await writeFile(join(projectRoot, 'src', 'demo.ts'), 'export const x = 1;\n');
    await writeFile(join(projectRoot, '.env'), 'SECRET=1\n');

    const badPaths = [
      '../outside.ts',
      '/etc/passwd',
      '.env',
      'config/.env.local',
      'certs/server.pem',
      'src/.__atelier_ast_dryrun_123.ts',
    ];

    for (const filePath of badPaths) {
      await assert.rejects(
        () =>
          buildAstFixContext({
            projectId: 'p1',
            projectRoot,
            request: {
              filePath,
              documentVersion: 1,
              content: 'export const x = 1;\n',
              diagnostic: makeDiagnostic({ path: filePath }),
              refineRound: 0,
            },
          }),
        (err: unknown) =>
          err instanceof AppError &&
          err.status === 400 &&
          err.code === AST_FIX_ERROR_CODES.INVALID_PATH,
        `Expected AST_FIX_INVALID_PATH for ${filePath}`,
      );
    }
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('applyNonOverlappingTextEdits applies multi-line edits in reverse order without coordinate drift and rejects overlap', () => {
  const source = [
    'import { a } from "./a";',
    'export function demo() {',
    '  const x = 1;',
    '  window.alert("hi");',
    '  return x;',
    '}',
  ].join('\n');

  const edits: LspTextEdit[] = [
    {
      range: { line: 1, column: 1, endLine: 1, endColumn: 25 },
      newText: 'import { a } from "./a";\nimport { toast } from "./toast";',
    },
    {
      range: { line: 4, column: 3, endLine: 4, endColumn: 22 },
      newText: 'toast.info("hi");',
    },
  ];

  const applied = applyNonOverlappingTextEdits(source, edits);
  assert.ok(applied.includes('import { toast } from "./toast";'));
  assert.ok(applied.includes('  toast.info("hi");'));
  assert.ok(!applied.includes('window.alert'));

  assert.throws(
    () =>
      applyNonOverlappingTextEdits(source, [
        { range: { line: 4, column: 3, endLine: 4, endColumn: 15 }, newText: 'a' },
        { range: { line: 4, column: 10, endLine: 4, endColumn: 20 }, newText: 'b' },
      ]),
    /overlap/i,
  );
});

test('runAstFixSession uses virtual sibling URI for TS dry-run, self-heals once on TS error, and degrades when retry fails', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'ast-fix-runner-'));
  try {
    await mkdir(join(projectRoot, 'src'), { recursive: true });
    const original = [
      'export function notify(msg: string) {',
      '  window.alert(msg);',
      '}',
      '',
    ].join('\n');
    await writeFile(join(projectRoot, 'src', 'demo.ts'), original);

    const request: AstFixRequest = {
      filePath: 'src/demo.ts',
      documentVersion: 7,
      content: original,
      diagnostic: makeDiagnostic({
        path: 'src/demo.ts',
        line: 2,
        column: 3,
        endLine: 2,
        endColumn: 21,
      }),
      refineRound: 0,
    };

    let attempt = 0;
    const checkedVirtualPaths: string[] = [];
    const events1: AstFixSseEvent[] = [];
    await runAstFixSession({
      projectId: 'p1',
      projectRoot,
      request,
      emit: (ev) => events1.push(ev),
      generateEdits: async () => {
        attempt += 1;
        return {
          edits: [
            {
              range: { line: 2, column: 3, endLine: 2, endColumn: 21 },
              newText: attempt === 1 ? 'unknownToast(msg);' : 'console.info(msg);',
            },
          ],
        };
      },
      scanAst: async () => [],
      checkVirtualTsErrors: async ({ virtualPath, candidateContent }) => {
        checkedVirtualPaths.push(virtualPath);
        if (candidateContent.includes('unknownToast')) {
          return ['TS2304: Cannot find name unknownToast'];
        }
        return [];
      },
    });

    assert.equal(attempt, 2);
    assert.ok(checkedVirtualPaths.every((p) => p.startsWith('src/.__atelier_ast_dryrun_')));
    assert.ok(checkedVirtualPaths.every((p) => p.endsWith('.ts')));
    const proposal = events1.find((e) => e.type === 'proposal');
    assert.ok(proposal && proposal.type === 'proposal');
    assert.equal(proposal.documentVersion, 7);
    assert.equal(proposal.dryRun.astRemaining, 0);
    assert.equal(proposal.dryRun.newTsErrors, 0);
    assert.equal(events1.at(-1)?.type, 'done');

    const events2: AstFixSseEvent[] = [];
    await runAstFixSession({
      projectId: 'p1',
      projectRoot,
      request,
      emit: (ev) => events2.push(ev),
      generateEdits: async () => ({
        edits: [
          {
            range: { line: 2, column: 3, endLine: 2, endColumn: 21 },
            newText: 'stillBroken(msg);',
          },
        ],
      }),
      scanAst: async () => [],
      checkVirtualTsErrors: async () => ['TS2304: Cannot find name stillBroken'],
    });
    const degraded = events2.find((e) => e.type === 'degraded');
    assert.ok(degraded && degraded.type === 'degraded');
    assert.equal(degraded.reason, 'DRY_RUN_FAILED');
    assert.ok(degraded.remainingErrors.some((m) => m.includes('stillBroken')));
    assert.equal(events2.at(-1)?.type, 'done');

    await assert.rejects(
      () =>
        runAstFixSession({
          projectId: 'p1',
          projectRoot,
          request,
          timeoutMs: 30,
          emit: () => {},
          generateEdits: async ({ signal }) => {
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(resolve, 200);
              signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  reject(signal.reason ?? new Error('aborted'));
                },
                { once: true },
              );
            });
            return { edits: [] };
          },
          scanAst: async () => [],
          checkVirtualTsErrors: async () => [],
        }),
      (err: unknown) =>
        err instanceof AppError && err.status === 504 && err.code === AST_FIX_ERROR_CODES.TIMEOUT,
    );
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('POST /api/projects/:id/ast-fix enforces 400 refine limit, 413 >256KB, and streams valid SSE proposal', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'ast-fix-route-'));
  try {
    await mkdir(join(projectRoot, 'src'), { recursive: true });
    const content = 'export function demo() {\n  window.alert("x");\n}\n';
    await writeFile(join(projectRoot, 'src', 'demo.ts'), content);

    const handler = createAstFixRoutes({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      isShuttingDown: () => false,
      runSession: async ({ request, emit }) => {
        emit({ type: 'status', stage: 'context', message: 'Building context' });
        emit({
          type: 'proposal',
          documentVersion: request.documentVersion,
          refineRound: request.refineRound,
          edits: [
            {
              range: { line: 2, column: 3, endLine: 2, endColumn: 21 },
              newText: 'console.info("x");',
            },
          ],
          previewBefore: '  window.alert("x");',
          previewAfter: '  console.info("x");',
          dryRun: { astRemaining: 0, newTsErrors: 0 },
          steps: [{ id: 'dry-run', label: 'Dry-Run passed', durationMs: 12, status: 'ok' }],
        });
        emit({ type: 'done' });
      },
    });

    const invoke = async (payload: unknown) => {
      const mock = createSseMockRes();
      const handled = await handler({
        req: createJsonReq(payload),
        res: mock.res,
        url: new URL('http://localhost/api/projects/p1/ast-fix'),
        parts: ['api', 'projects', 'p1', 'ast-fix'],
        method: 'POST',
      });
      return { handled, mock };
    };

    await assert.rejects(
      () =>
        invoke({
          filePath: 'src/demo.ts',
          documentVersion: 1,
          content,
          diagnostic: makeDiagnostic({ line: 2 }),
          refineInstruction: 'Second tweak',
          refineRound: 2,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.status === 400 &&
        err.code === AST_FIX_ERROR_CODES.REFINE_LIMIT_REACHED,
    );

    await assert.rejects(
      () =>
        invoke({
          filePath: 'src/demo.ts',
          documentVersion: 1,
          content: 'a'.repeat(AST_FIX_MAX_CONTENT_BYTES + 10),
          diagnostic: makeDiagnostic({ line: 2 }),
          refineRound: 0,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.status === 413 &&
        err.code === AST_FIX_ERROR_CODES.FILE_TOO_LARGE,
    );

    const ok = await invoke({
      filePath: 'src/demo.ts',
      documentVersion: 3,
      content,
      diagnostic: makeDiagnostic({ line: 2 }),
      refineRound: 0,
    });
    assert.equal(ok.handled, true);
    assert.equal(ok.mock.statusCode, 200);
    assert.equal(ok.mock.ended, true);
    const events = parseSseEvents(ok.mock.chunks);
    assert.equal(events[0]?.type, 'status');
    assert.equal(events[1]?.type, 'proposal');
    assert.equal(events[2]?.type, 'done');
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('computeInlineDiffLines classifies removed, added, and context lines cleanly', () => {
  const rows = computeInlineDiffLines(
    'const x = 1;\nwindow.alert("hi");\nreturn x;\n',
    'const x = 1;\nnotify("hi");\nreturn x;\n',
  );
  assert.deepEqual(
    rows.map((r) => [r.kind, r.text]),
    [
      ['context', 'const x = 1;'],
      ['removed', 'window.alert("hi");'],
      ['added', 'notify("hi");'],
      ['context', 'return x;'],
    ],
  );
});

test('applyInlineDiffEdits enforces documentVersion conflict guard and single undo stop', () => {
  const calls: string[] = [];
  let currentVersion = 7;
  const fakeEditor = {
    getModel: () => ({
      isDisposed: () => false,
      getVersionId: () => currentVersion,
    }),
    pushUndoStop: () => {
      calls.push('undoStop');
    },
    executeEdits: (source: string | null, edits: readonly unknown[]) => {
      calls.push(`executeEdits:${source}:${edits.length}`);
      return true;
    },
  };

  const edits = [
    {
      range: { line: 2, column: 1, endLine: 2, endColumn: 20 },
      newText: 'notify("hi");',
    },
  ];

  // Mismatched versionId -> conflict, zero executeEdits
  const conflictRes = applyInlineDiffEdits(fakeEditor, {
    documentVersion: 6,
    edits,
    conflict: false,
  });
  assert.deepEqual(conflictRes, { status: 'conflict', appliedCount: 0 });
  assert.deepEqual(calls, []);

  // Explicit preview.conflict flag -> conflict, zero executeEdits
  const flaggedRes = applyInlineDiffEdits(fakeEditor, {
    documentVersion: 7,
    edits,
    conflict: true,
  });
  assert.deepEqual(flaggedRes, { status: 'conflict', appliedCount: 0 });
  assert.deepEqual(calls, []);

  // Matching versionId -> single atomic undo stop + executeEdits
  const appliedRes = applyInlineDiffEdits(fakeEditor, {
    documentVersion: 7,
    edits,
    conflict: false,
  });
  assert.deepEqual(appliedRes, { status: 'applied', appliedCount: 1 });
  assert.deepEqual(calls, ['undoStop', 'executeEdits:atelier.ast-fix:1', 'undoStop']);
});

test('validateAstFixFilePath blocks repo credential directories and symlink escape outside root', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-ast-fix-sec-'));
  const outsideDir = await mkdtemp(join(tmpdir(), 'atelier-ast-fix-outside-'));
  try {
    await writeFile(join(outsideDir, 'secret.ts'), 'export const s = 1;\n', 'utf8');
    await mkdir(join(projectRoot, 'src'), { recursive: true });
    await symlink(join(outsideDir, 'secret.ts'), join(projectRoot, 'src', 'escape.ts'));

    for (const credPath of ['.aws/config', '.ssh/config', '.claude/settings.json', '.pypirc']) {
      await assert.rejects(
        () => validateAstFixFilePath(projectRoot, credPath),
        (err: unknown) =>
          err instanceof AppError &&
          err.status === 400 &&
          err.code === AST_FIX_ERROR_CODES.INVALID_PATH,
        `Expected credential path ${credPath} to be rejected`,
      );
    }

    await assert.rejects(
      () => validateAstFixFilePath(projectRoot, 'src/escape.ts'),
      (err: unknown) =>
        err instanceof AppError &&
        err.status === 400 &&
        err.code === AST_FIX_ERROR_CODES.INVALID_PATH,
    );
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
    await rm(outsideDir, { recursive: true, force: true });
  }
});

test('applyNonOverlappingTextEdits rejects out-of-bounds line or column coordinates instead of clamping', () => {
  const content = 'const a = 1;\nconst b = 2;\n';
  assert.throws(
    () =>
      applyNonOverlappingTextEdits(content, [
        { range: { line: 99, column: 1, endLine: 99, endColumn: 2 }, newText: 'x' },
      ]),
    /out of bounds/i,
  );
  assert.throws(
    () =>
      applyNonOverlappingTextEdits(content, [
        { range: { line: 1, column: 1, endLine: 1, endColumn: 500 }, newText: 'x' },
      ]),
    /out of bounds/i,
  );
});
