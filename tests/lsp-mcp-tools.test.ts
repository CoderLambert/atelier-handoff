/**
 * @file 验证 Agent 只读 LSP MCP 工具（lsp_diagnostics / lsp_definition / lsp_references）契约与安全边界。
 * @implementation 覆盖真实 TS7 原生 LSP 工具调用、readOnlyHint 注解、100 条引用截断、无项目/取消守卫与路径越界拦截。
 * @updated 2026-12-20T08:42:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { LspLocation } from '#shared/lsp/index.js';
import { createLspManager, type LspManager } from '#server/modules/lsp/index.js';
import { registerLspTools } from '#server/modules/runs/mcp-tools/lsp-tools.js';
import type {
  CustomToolRegistrar,
  McpTools,
  RunMcpToolHost,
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
    return { name } as unknown as McpTools[number];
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
  lsp?: LspManager;
  projectId: string | null;
  signal?: AbortSignal;
}): RunMcpToolHost {
  const ac = new AbortController();
  const signal = overrides.signal ?? ac.signal;
  return {
    projectId: overrides.projectId,
    lsp: overrides.lsp,
    verifyCurrent: () => undefined,
    toolSignal: () => signal,
    signal,
  } as unknown as RunMcpToolHost;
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
    registerLspTools(makeMinimalHost({ lsp, projectId: 'proj-mcp' }), registration);

    try {
      assert.deepEqual([...captured.keys()].sort(), [
        'lsp_definition',
        'lsp_diagnostics',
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

test('lsp_references caps results at 100 and honors pre-aborted AbortSignal', async () => {
  const manyLocations: LspLocation[] = Array.from({ length: 135 }, (_, idx) => ({
    path: `src/file-${idx}.ts`,
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: 5,
  }));
  const stubLsp = {
    getReferences: async () => manyLocations,
  } as unknown as LspManager;

  const { captured, registration } = createCapturingRegistrar();
  registerLspTools(makeMinimalHost({ lsp: stubLsp, projectId: 'proj-cap' }), registration);

  const refTool = captured.get('lsp_references');
  assert.ok(refTool);
  const res = (await refTool.invoke({ path: 'src/index.ts', line: 1, column: 1 })) as {
    total: number;
    truncated: boolean;
    locations: LspLocation[];
  };
  assert.equal(res.total, 135);
  assert.equal(res.truncated, true);
  assert.equal(res.locations.length, 100);

  const ac = new AbortController();
  ac.abort(new Error('cancelled'));
  const { captured: abortedCaptured, registration: abortedReg } = createCapturingRegistrar();
  registerLspTools(
    makeMinimalHost({ lsp: stubLsp, projectId: 'proj-cap', signal: ac.signal }),
    abortedReg,
  );
  const abortedRefTool = abortedCaptured.get('lsp_references');
  assert.ok(abortedRefTool);
  await assert.rejects(() => abortedRefTool.invoke({ path: 'src/index.ts', line: 1, column: 1 }));
});
