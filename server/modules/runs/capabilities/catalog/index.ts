/**
 * @file 提供与 Claude SDK 无关的运行工具目录。
 * @implementation 只向可信派发层提供按公开名索引的处理器，将已校验的会话上下文和取消信号传入领域工具，保留投影失败诊断。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { runScopeKey } from '#shared/run/scope.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';
import { bindTool } from '../contract/binding.js';
import { collectRunDeclarations } from './assemble.js';
import type { CatalogTool, CatalogDiagnostic } from './types.js';

/** Only descriptors cross the transport. IA06 owns authorization, generation, ticket and receipt. */
export function buildRunToolCatalog(host: RunMcpToolHost): {
  tools: ReadonlyMap<string, CatalogTool>;
  diagnostics: readonly CatalogDiagnostic[];
} {
  const { declarations, scope, diagnostics } = collectRunDeclarations(host);
  const tools = new Map<string, CatalogTool>();
  const scopeKey = runScopeKey(scope);
  for (const {
    name,
    source,
    revision,
    access,
    description,
    publicDescription,
    schema,
    handler,
  } of declarations) {
    if (source.sourceKind === 'workbench' && host.hasActiveUiClient?.() === false) {
      diagnostics.push({ kind: 'disconnected', source });
      continue;
    }
    if (tools.has(name)) throw new Error('Duplicate public tool name');
    try {
      const binding = bindTool(
        {
          source,
          revision,
          access,
          description: publicDescription ?? description,
          publicName: name,
          scope: scope.kind,
          resultBudgetBytes: 64 * 1024,
        },
        schema,
        async (args, context) => {
          if (
            context.sessionId !== host.run.sessionId ||
            context.runId !== host.run.id ||
            runScopeKey(context.scope) !== scopeKey
          )
            throw new Error('Tool scope mismatch');
          const signal = AbortSignal.any([host.signal, context.signal]);
          return host.toolContext.run(signal, async () => {
            signal.throwIfAborted();
            await host.verifyDispatch();
            signal.throwIfAborted();
            const result = await handler(args, context.toolCallId, context.sdkPromptId, context);
            if (host.run.sideChat) {
              signal.throwIfAborted();
              await host.verifyDispatch();
            }
            return result;
          });
        },
      );
      tools.set(name, binding);
    } catch {
      diagnostics.push({ kind: 'unsupported', source });
    }
  }
  return { tools, diagnostics };
}
