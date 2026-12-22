/**
 * @file JSON / YAML 语言服务特例 Hook：安全响应非标准 vscode/content 客户端请求。
 * @implementation 通过 attachSessionBridge 在 JSON-RPC 握手前注册 vscode/content 处理器，返回空字符串避免离线 Schema 请求触发 MethodNotFound 异常。
 * @updated 2026-12-22T03:58:00-08:00
 */
import type { LspAdapterHook } from './types.js';

export const jsonYamlLspHook: LspAdapterHook = {
  attachSessionBridge({ connection }) {
    const disposable = connection.onRequest('vscode/content', () => '');
    return () => {
      disposable.dispose();
    };
  },
};
