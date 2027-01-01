/**
 * @file 注册单条编辑器诊断的版本检查、复查与投递入口。
 * @implementation 解析严格请求，客户端断开时取消未接收操作，提交返回原生运行或队列回执。
 * @updated 2027-01-01T03:19:00+08:00
 */
import {
  diagnosticFileQuery,
  diagnosticFileResult,
  diagnosticHandoffSchema,
} from '#shared/sessions/interop/diagnostic-handoff.js';
import type { createDiagnosticHandoff } from '#server/modules/message-queue/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createDiagnosticRoutes(
  service: ReturnType<typeof createDiagnosticHandoff>,
): RouteHandler {
  return async ({ method, url, req, res }) => {
    if (url.pathname !== '/api/interop/diagnostic-handoff') return false;
    const abort = new AbortController();
    const close = () => abort.abort();
    res.once('close', close);
    try {
      if (method === 'GET') {
        const { projectId, path, verify } = diagnosticFileQuery.parse(
          Object.fromEntries(url.searchParams),
        );
        return json(
          res,
          diagnosticFileResult.parse(
            await service.inspect(projectId, path, verify === '1', abort.signal),
          ),
        );
      }
      if (method === 'POST') {
        const input = diagnosticHandoffSchema.parse(await body(req));
        return json(res, await service.submit(input, abort.signal), 202);
      }
      return false;
    } finally {
      res.off('close', close);
    }
  };
}
