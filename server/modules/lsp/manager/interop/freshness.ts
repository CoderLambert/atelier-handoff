/**
 * @file 只读工具的单文件诊断证据。
 * @implementation 用请求结算结果比对语言服务文档和磁盘快照，未核实的版本、超时或部分失败均不能证明已修复。
 * @updated 2027-01-01T02:36:00+08:00
 */
import { fingerprint } from '#server/infra/attachments/files.js';
import { AppError } from '#shared/errors.js';
import type { LspDiagnostic } from '#shared/lsp/index.js';
import { readProjectFileRawWithMeta } from '#server/modules/lsp/file-save.js';
import type { LspBackendClient } from '#server/modules/lsp/types.js';

export async function diagnosticEvidence(
  projectRoot: string,
  path: string,
  clients: readonly LspBackendClient[],
  settled: readonly PromiseSettledResult<readonly LspDiagnostic[]>[],
  expectedContentVersion?: string,
) {
  const { bytes } = await readProjectFileRawWithMeta(projectRoot, path);
  const contentVersion = fingerprint(bytes);
  const text = bytes.toString('utf8');
  const servers = clients.map((client, index) => {
    const result = settled[index];
    const document =
      result?.status === 'fulfilled' ? client.diagnosticSnapshot?.(path, result.value) : undefined;
    const status = () => {
      if (result?.status === 'rejected') {
        return result.reason instanceof AppError && result.reason.code === 'LSP_TIMEOUT'
          ? 'timeout'
          : 'unavailable';
      }
      if (client.state !== 'ready' || !document) return 'unavailable';
      if (document.pendingPush) return 'timeout';
      if (!document.current || document.dirty || document.text !== text) return 'stale';
      return 'fresh';
    };
    return {
      serverId: client.serverId,
      freshness: status(),
      documentVersion: document?.version ?? null,
      diagnosticVersion: document?.diagnosticVersion ?? null,
      clientVersion: document?.lastClientVersion ?? null,
      dirty: document?.dirty ?? false,
    };
  });
  const mismatch = expectedContentVersion && expectedContentVersion !== contentVersion;
  const freshness = mismatch
    ? 'stale'
    : (servers.find((s) => s.freshness !== 'fresh')?.freshness ??
      servers[0]?.freshness ??
      'unavailable');
  return { source: 'language-server', freshness, contentVersion, servers };
}
