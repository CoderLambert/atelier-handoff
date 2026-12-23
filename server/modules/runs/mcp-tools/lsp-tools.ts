/**
 * @file 注册面向 Agent 的只读 LSP 语义诊断与代码导航 MCP 工具。
 * @implementation 暴露 lsp_diagnostics、lsp_definition、lsp_references 三个只读工具（带 readOnlyHint: true），强制绑定当前项目上下文、透传 AbortSignal 并限制返回条目上限，使 Agent 修改源码后能直接读取真实 TS/JS 编译器诊断与精确符号引用。
 * @updated 2026-12-22T20:52:00-08:00
 */
import { z } from 'zod';
import { lspSeveritySchema } from '#shared/lsp/index.js';
import type { LspManager } from '#server/modules/lsp/index.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

const READ_ONLY_LSP_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const MAX_AGENT_REFERENCES = 100;

export type LspToolHost = Pick<RunMcpToolHost, 'projectId' | 'verifyCurrent' | 'toolSignal'> & {
  readonly lsp?: Pick<LspManager, 'getDiagnostics' | 'getDefinition' | 'getReferences'>;
};

export function registerLspTools(host: LspToolHost, registration: ToolRegistration): void {
  const { lsp, projectId, verifyCurrent, toolSignal } = host;
  if (!lsp || !projectId) return;
  const { custom, mcpTools } = registration;

  mcpTools.push(
    custom(
      'lsp_diagnostics',
      'Read real language-server diagnostics (type errors, syntax errors, warnings) across all enabled built-in and custom stdio LSP servers for a specific file or the whole project. Use this after editing files in any LSP-backed language to verify zero errors.',
      {
        path: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .optional()
          .describe(
            'Optional workspace-relative file path (e.g. "src/app.ts"). Omit to read cached diagnostics across active language servers in the project.',
          ),
        severity: z
          .union([z.literal('all'), lspSeveritySchema])
          .optional()
          .describe('Filter by severity: "all" (default), "error", "warning", "info", or "hint".'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe('Maximum number of diagnostic items to return (default 50, max 200).'),
        waitMs: z
          .number()
          .int()
          .min(0)
          .max(15_000)
          .optional()
          .describe(
            'Max wait time in ms for fresh diagnostics when path is specified (default 3000).',
          ),
      },
      async (args) => {
        verifyCurrent();
        const signal = toolSignal();
        signal.throwIfAborted();
        return lsp.getDiagnostics(projectId, {
          ...(args.path ? { path: args.path } : {}),
          severity: args.severity ?? 'all',
          limit: args.limit ?? 50,
          ...(args.waitMs !== undefined ? { waitMs: args.waitMs } : {}),
          signal,
        });
      },
      { annotations: READ_ONLY_LSP_ANNOTATIONS },
    ),
    custom(
      'lsp_definition',
      'Resolve the exact semantic definition location(s) of a symbol at a 1-based line and column in any LSP-backed workspace-relative file.',
      {
        path: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .describe('Workspace-relative file path (e.g. "src/app.ts").'),
        line: z.number().int().min(1).describe('1-based line number.'),
        column: z.number().int().min(1).describe('1-based column number.'),
      },
      async (args) => {
        verifyCurrent();
        const signal = toolSignal();
        signal.throwIfAborted();
        const locations = await lsp.getDefinition(
          projectId,
          args.path,
          args.line,
          args.column,
          signal,
        );
        return {
          path: args.path,
          line: args.line,
          column: args.column,
          locations,
        };
      },
      { annotations: READ_ONLY_LSP_ANNOTATIONS },
    ),
    custom(
      'lsp_references',
      'Find exact semantic references to a TypeScript/JavaScript symbol across the workspace (capped at 100 locations), avoiding false positives from plain-text grep.',
      {
        path: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .describe('Workspace-relative file path (e.g. "src/math.ts").'),
        line: z.number().int().min(1).describe('1-based line number.'),
        column: z.number().int().min(1).describe('1-based column number.'),
        includeDeclaration: z
          .boolean()
          .optional()
          .describe('Include the symbol declaration itself (default true).'),
      },
      async (args) => {
        verifyCurrent();
        const signal = toolSignal();
        signal.throwIfAborted();
        const all = await lsp.getReferences(
          projectId,
          args.path,
          args.line,
          args.column,
          args.includeDeclaration ?? true,
          signal,
        );
        const truncated = all.length > MAX_AGENT_REFERENCES;
        return {
          path: args.path,
          line: args.line,
          column: args.column,
          total: all.length,
          truncated,
          locations: all.slice(0, MAX_AGENT_REFERENCES),
        };
      },
      { annotations: READ_ONLY_LSP_ANNOTATIONS },
    ),
  );
}
