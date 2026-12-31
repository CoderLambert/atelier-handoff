/**
 * @file 复现无响应、空诊断、缺版本及旧版本的推送式语言服务。
 * @implementation 通过标准 stdio 连接响应 didOpen，用文件名选择要推送的版本或静默等待超时。
 * @updated 2027-01-01T02:38:06+08:00
 */
import {
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
} from 'vscode-jsonrpc/node';
import {
  DidOpenTextDocumentNotification,
  ExitNotification,
  InitializeRequest,
  PublishDiagnosticsNotification,
  ShutdownRequest,
} from 'vscode-languageserver-protocol';

const connection = createMessageConnection(
  new StreamMessageReader(process.stdin),
  new StreamMessageWriter(process.stdout),
);
connection.onRequest(InitializeRequest.type, () => ({
  capabilities: { textDocumentSync: 1 as const },
}));
connection.onNotification(DidOpenTextDocumentNotification.type, async ({ textDocument }) => {
  const { uri, version } = textDocument;
  if (uri.endsWith('silent.ts')) return;
  await connection.sendNotification(PublishDiagnosticsNotification.type, {
    uri,
    diagnostics: [],
    version: uri.endsWith('unknown.ts')
      ? undefined
      : uri.endsWith('older.ts')
        ? version - 1
        : version,
  });
});
connection.onRequest(ShutdownRequest.type, () => undefined);
connection.onNotification(ExitNotification.type, () => process.exit(0));
connection.listen();
