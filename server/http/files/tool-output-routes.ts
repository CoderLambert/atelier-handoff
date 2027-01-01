/**
 * @file 提供工具输出分页、下载和 Read 图片预览。
 * @implementation 按工具 ID 读取归档，限制文本窗口并使用可信下载文件名，对成功的 Read 图片回执返回经校验的字节。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { toolOutputFilename } from '#shared/tools/tool-output-download.js';
import { isReadImageOutput } from '#shared/tools/tool-output-image.js';
import { AppError } from '#shared/errors.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import type { Store } from '#server/store.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';
import { decodeToolOutputImage } from '#server/infra/attachments/tool-output-image.js';

export function createToolOutputRoutes(
  store: Pick<Store, 'get'>,
  files: Pick<FileRecords, 'toolOutput'>,
): RouteHandler {
  return async ({ res, url, parts, method }) => {
    const [api, tools, id, action] = parts;
    if (
      api !== 'api' ||
      tools !== 'tools' ||
      id === undefined ||
      parts.length !== 4 ||
      action !== 'output' ||
      method !== 'GET'
    )
      return false;
    const view = url.searchParams.get('view');
    if (view === 'image') {
      if (!isReadImageOutput(store.get('tools', id)))
        throw new AppError('OUTPUT_UNAVAILABLE', '此工具输出没有可展示的图片。', 404);
      const { bytes, type } = decodeToolOutputImage(await files.toolOutput(id));
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': bytes.length,
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'Cache-Control': 'no-store',
      });
      res.end(bytes);
      return true;
    }
    const display = view === 'display';
    const text = await files.toolOutput(id, display);
    if (url.searchParams.get('download') === '1') {
      const filename = toolOutputFilename(display ? store.get('tools', id).bashLog : undefined);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'Cache-Control': 'no-store',
      });
      res.end(text);
      return true;
    }
    const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
    const limit = Math.max(
      1,
      Math.min(32000, Math.floor(Number(url.searchParams.get('limit')) || 16000)),
    );
    return json(res, {
      text: text.slice(offset, offset + limit),
      offset,
      total: text.length,
      nextOffset: offset + limit < text.length ? offset + limit : null,
    });
  };
}
