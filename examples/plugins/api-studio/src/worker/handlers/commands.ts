/**
 * @file examples/plugins/api-studio/src/worker/handlers/commands.ts
 * @implementation 处理 API Studio 斜杠命令（/api-scan、/api-run）Worker RPC。
 * @updated 2026-12-26T10:15:00-06:00
 */

import { executeCollectionRun } from '../collection-runner.js';
import { runWorkspaceScan, workerState } from '../runtime-state.js';

export async function handleCommandsRpc(
  method: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'commands.apiScan': {
      const res = await runWorkspaceScan();
      const totalEndpoints = workerState.collections.reduce(
        (sum, c) => sum + c.endpoints.length,
        0,
      );
      const lines = [
        `Discovered spec files: ${res.discoveredFiles.length ? res.discoveredFiles.join(', ') : '(none)'}`,
        `Imported: +${res.added} new, ${res.updated} updated (${totalEndpoints} total endpoints across ${workerState.collections.length} workerState.collections)`,
      ];
      if (res.cliTools.length > 0) {
        lines.push(
          `External CLI configs: ${res.cliTools.map((t) => `${t.kind} (${t.configPath})`).join(', ')}`,
        );
      }
      if (res.errors.length > 0) {
        lines.push(`Parse errors: ${res.errors.map((e) => `${e.file}: ${e.message}`).join('; ')}`);
      }
      return {
        message: `API Studio scan · ${res.discoveredFiles.length} specs · ${totalEndpoints} endpoints`,
        detail: lines.join('\n'),
      };
    }

    case 'commands.apiRun': {
      const rawArgs = typeof input.args === 'string' ? input.args.trim() : '';
      const summary = await executeCollectionRun({
        collectionId: rawArgs || undefined,
        blockCloudMetadata: true,
      });
      const detailLines = summary.items.map((item) => {
        const statusStr = item.status !== null ? `HTTP ${item.status}` : 'ERR';
        const assertStr =
          item.assertionsTotal > 0
            ? ` · assertions ${item.assertionsPassed}/${item.assertionsTotal}`
            : '';
        const schemaStr =
          item.schemaValid === false
            ? ` · schema ${item.schemaViolations?.length ?? 0} issues`
            : item.schemaValid === true
              ? ' · schema OK'
              : '';
        return `[${item.passed ? 'PASS' : 'FAIL'}] ${item.method} ${item.url} · ${statusStr} · ${item.durationMs}ms${assertStr}${schemaStr}${item.error ? ` — ${item.error}` : ''}`;
      });
      return {
        message: `API Run (${summary.collectionName}) · ${summary.passed}/${summary.total} passed · ${summary.durationMs}ms`,
        detail: detailLines.join('\n') || '(no endpoints executed)',
      };
    }

    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}
