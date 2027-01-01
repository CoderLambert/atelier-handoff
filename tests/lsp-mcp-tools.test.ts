/**
 * @file 验证 Agent 只读 LSP 工具的注册契约和项目安全边界。
 * @implementation 真实 TS7 项目覆盖五个只读工具的注解、诊断过滤和位置解析，结合替身验证取消、权限与引用上限。
 * @updated 2027-01-01T02:40:18+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import type { LspLocation } from '#shared/lsp/index.js';
import { createLspManager } from '#server/modules/lsp/index.js';
import { registerLspTools, type LspToolHost } from '#server/modules/runs/mcp-tools/lsp-tools.js';
import type {
  CustomToolRegistrar,
  McpTools,
  ToolRegistration,
} from '#server/modules/runs/mcp-tools/types.js';

interface CapturedTool {
  readonly name: string;
  readonly description: string;
  readonly annotations?: Record<string, unknown>;
  readonly invoke: (args: Record<string, unknown>) => Promise<unknown>;
}

function createCapturingRegistrar(): {
  readonly captured: Map<string, CapturedTool>;
  readonly registration: ToolRegistration;
} {
  const captured = new Map<string, CapturedTool>();
  const mcpTools: McpTools = [];

  const custom: CustomToolRegistrar = (name, description, schema, handler, extras) => {
    const parser = z.strictObject(schema);
    captured.set(name, {
      name,
      description,
      annotations: extras?.annotations as Record<string, unknown> | undefined,
      invoke: async (rawArgs) => handler(parser.parse(rawArgs), `tool-${name}`),
    });
    return tool(name, description, schema, async () => ({ content: [] }), extras);
  };

  return {
    captured,
    registration: {
      custom,
      path: z.string().min(1).max(1000),
      reason: z.string().min(1).max(1000),
      mcpTools,
    },
  };
}

function makeMinimalHost(overrides: {
  lsp?: LspToolHost['lsp'];
  projectId: string | null;
  workingDirectory?: string;
  signal?: AbortSignal;
  verifyCurrent?: () => void;
}): LspToolHost {
  const ac = new AbortController();
  const signal = overrides.signal ?? ac.signal;
  return {
    projectId: overrides.projectId,
    workingDirectory: overrides.workingDirectory ?? '/test',
    lsp: overrides.lsp,
    verifyCurrent: overrides.verifyCurrent ?? (() => undefined),
    toolSignal: () => signal,
  };
}

async function withSampleTsProject<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'atelier-lsp-mcp-test-'));
  try {
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
        },
        include: ['src/**/*'],
      }),
      'utf8',
    );
    await writeFile(
      join(root, 'src', 'math.ts'),
      'export function addNumbers(a: number, b: number): number {\n  return a + b;\n}\n',
      'utf8',
    );
    await writeFile(
      join(root, 'src', 'app.ts'),
      [
        "import { addNumbers } from './math.js';",
        'export const sum = addNumbers(1, 2);',
        'export const broken: number = "oops";',
        '',
      ].join('\n'),
      'utf8',
    );
    return await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('registerLspTools skips registration when lsp or projectId is absent', () => {
  const { captured, registration } = createCapturingRegistrar();
  registerLspTools(makeMinimalHost({ projectId: null }), registration);
  assert.equal(captured.size, 0);

  registerLspTools(makeMinimalHost({ projectId: 'proj-1' }), registration);
  assert.equal(captured.size, 0);
});

test('Agent read-only LSP MCP tools execute against real TS7 native LSP with readOnlyHint annotations', async () => {
  await withSampleTsProject(async (root) => {
    const lsp = createLspManager({
      resolveProjectRoot: (id) => (id === 'proj-mcp' ? root : null),
    });
    const { captured, registration } = createCapturingRegistrar();
    registerLspTools(
      makeMinimalHost({ lsp, projectId: 'proj-mcp', workingDirectory: root }),
      registration,
    );

    try {
      assert.deepEqual([...captured.keys()].sort(), [
        'lsp_definition',
        'lsp_diagnostics',
        'lsp_document_symbols',
        'lsp_hover',
        'lsp_references',
      ]);
      for (const tool of captured.values()) {
        assert.equal(tool.annotations?.readOnlyHint, true);
        assert.equal(tool.annotations?.destructiveHint, false);
        assert.equal(tool.annotations?.idempotentHint, true);
      }

      const diagTool = captured.get('lsp_diagnostics');
      const defTool = captured.get('lsp_definition');
      const refTool = captured.get('lsp_references');
      assert.ok(diagTool && defTool && refTool);

      const diag = (await diagTool.invoke({ path: 'src/app.ts', waitMs: 8_000 })) as {
        diagnostics: Array<{ path: string; line: number; severity: string }>;
      };
      assert.ok(
        diag.diagnostics.some(
          (d) => d.path === 'src/app.ts' && d.line === 3 && d.severity === 'error',
        ),
      );

      // Project-wide query (omitted path) with severity & limit filtering.
      const projectWide = (await diagTool.invoke({ severity: 'error', limit: 1 })) as {
        total: number;
        diagnostics: Array<{ path: string; severity: string }>;
      };
      assert.ok(projectWide.total >= 1);
      assert.equal(projectWide.diagnostics.length, 1);
      assert.equal(projectWide.diagnostics[0]?.severity, 'error');

      const warningsOnly = (await diagTool.invoke({ severity: 'warning' })) as {
        diagnostics: Array<{ severity: string }>;
      };
      assert.equal(warningsOnly.diagnostics.length, 0);

      const def = (await defTool.invoke({ path: 'src/app.ts', line: 2, column: 22 })) as {
        locations: Array<{ path: string; line: number }>;
      };
      assert.ok(def.locations.some((l) => l.path === 'src/math.ts' && l.line === 1));

      const refs = (await refTool.invoke({ path: 'src/math.ts', line: 1, column: 18 })) as {
        total: number;
        truncated: boolean;
        locations: Array<{ path: string }>;
      };
      assert.equal(refs.truncated, false);
      assert.ok(refs.locations.some((l) => l.path === 'src/app.ts'));

      await assert.rejects(
        () => diagTool.invoke({ path: '../outside.ts' }),
        (err: unknown) => err instanceof AppError && err.status >= 400 && err.status < 500,
      );
    } finally {
      await lsp.disposeAll();
    }
  });
});

test('lsp_references caps at 100, verifyCurrent rejects stale runs, and AbortSignal propagates to lsp_diagnostics & lsp_definition', async () => {
  const manyLocations: LspLocation[] = Array.from({ length: 135 }, (_, idx) => ({
    path: `src/file-${idx}.ts`,
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: 5,
  }));
  let capturedDiagSignal: AbortSignal | undefined;
  let capturedDefSignal: AbortSignal | undefined;
  let capturedRefSignal: AbortSignal | undefined;
  const stubLsp: NonNullable<LspToolHost['lsp']> = {
    verifyWorktree: () => {},
    getHover: async () => null,
    getDocumentSymbols: async () => [],
    getReferences: async (
      _projectId: string,
      _path: string,
      _line: number,
      _col: number,
      _inc?: boolean,
      signal?: AbortSignal,
    ) => {
      capturedRefSignal = signal;
      return manyLocations;
    },
    getDefinition: async (
      _projectId: string,
      _path: string,
      _line: number,
      _col: number,
      signal?: AbortSignal,
    ) => {
      capturedDefSignal = signal;
      return [];
    },
    getDiagnostics: async (_projectId: string, opts?: { signal?: AbortSignal }) => {
      capturedDiagSignal = opts?.signal;
      return { projectId: 'proj-cap', total: 0, truncated: false, diagnostics: [] };
    },
  };

  const liveAc = new AbortController();
  const { captured, registration } = createCapturingRegistrar();
  registerLspTools(
    makeMinimalHost({ lsp: stubLsp, projectId: 'proj-cap', signal: liveAc.signal }),
    registration,
  );

  const diagTool = captured.get('lsp_diagnostics');
  const defTool = captured.get('lsp_definition');
  const refTool = captured.get('lsp_references');
  assert.ok(diagTool && defTool && refTool);

  await diagTool.invoke({ path: 'src/index.ts' });
  assert.equal(capturedDiagSignal, liveAc.signal);

  await defTool.invoke({ path: 'src/index.ts', line: 1, column: 1 });
  assert.equal(capturedDefSignal, liveAc.signal);

  const res = (await refTool.invoke({ path: 'src/index.ts', line: 1, column: 1 })) as {
    total: number;
    truncated: boolean;
    locations: LspLocation[];
  };
  assert.equal(capturedRefSignal, liveAc.signal);
  assert.equal(res.total, 135);
  assert.equal(res.truncated, true);
  assert.equal(res.locations.length, 100);

  // Stale run rejection via verifyCurrent()
  const { captured: staleCaptured, registration: staleReg } = createCapturingRegistrar();
  registerLspTools(
    makeMinimalHost({
      lsp: stubLsp,
      projectId: 'proj-cap',
      verifyCurrent: () => {
        throw new Error('run superseded');
      },
    }),
    staleReg,
  );
  const staleDiagTool = staleCaptured.get('lsp_diagnostics');
  assert.ok(staleDiagTool);
  await assert.rejects(() => staleDiagTool.invoke({}), /run superseded/);

  // Pre-aborted AbortSignal blocks lsp_diagnostics, lsp_definition, and lsp_references
  const ac = new AbortController();
  ac.abort(new Error('cancelled'));
  const { captured: abortedCaptured, registration: abortedReg } = createCapturingRegistrar();
  registerLspTools(
    makeMinimalHost({ lsp: stubLsp, projectId: 'proj-cap', signal: ac.signal }),
    abortedReg,
  );
  const abortedDiagTool = abortedCaptured.get('lsp_diagnostics');
  const abortedDefTool = abortedCaptured.get('lsp_definition');
  const abortedRefTool = abortedCaptured.get('lsp_references');
  assert.ok(abortedDiagTool && abortedDefTool && abortedRefTool);
  await assert.rejects(() => abortedDiagTool.invoke({}));
  await assert.rejects(() => abortedDefTool.invoke({ path: 'src/index.ts', line: 1, column: 1 }));
  await assert.rejects(() => abortedRefTool.invoke({ path: 'src/index.ts', line: 1, column: 1 }));
});
