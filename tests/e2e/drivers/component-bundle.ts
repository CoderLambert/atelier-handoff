/**
 * @file 为 L2 组件浏览器测试提供统一的 esbuild 打包与本地回环挂载驱动。
 * @implementation 复用于 Playwright project: component，统一封装 frontend/tsconfig.json 打包、可选 esbuild 插件、127.0.0.1 临时 HTTP 服务（含可选 WebSocket 挂载与初始路径导航）及内联页面注入，并在发生 pageerror 时实时打印以加速排障。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { build, type Format, type Loader, type Plugin } from 'esbuild';
import { REPO_ROOT } from '#e2e/drivers/env.js';

export const FRONTEND_ROOT = path.join(REPO_ROOT, 'frontend');

type ComponentRouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) => void | Promise<void>;

export interface MountComponentBundleOptions {
  readonly entryCode: string;
  readonly loader?: Loader;
  readonly format?: Format;
  readonly htmlLang?: string;
  readonly headHtml?: string;
  readonly bodyHtml?: string;
  readonly initialPath?: string;
  readonly esbuildPlugins?: readonly Plugin[];
  readonly serveHttp?: boolean;
  readonly onRequest?: ComponentRouteHandler;
  readonly onServerCreated?: (server: Server) => void | Promise<void>;
  readonly onBeforeClose?: () => void | Promise<void>;
}

export interface MountedComponentHandle {
  readonly origin?: string;
  readonly pageErrors: readonly string[];
  readonly close: () => Promise<void>;
}

export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  if (chunks.length === 0) {
    return {};
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
}

export function sendJsonResponse(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body, 'utf8'),
  });
  res.end(body);
}

async function compileFrontendBundle(
  entryCode: string,
  loader: Loader,
  format: Format,
  esbuildPlugins?: readonly Plugin[],
): Promise<string> {
  const compiled = await build({
    absWorkingDir: FRONTEND_ROOT,
    stdin: {
      resolveDir: FRONTEND_ROOT,
      loader,
      contents: entryCode,
    },
    tsconfig: path.join(FRONTEND_ROOT, 'tsconfig.json'),
    bundle: true,
    write: false,
    format,
    platform: 'browser',
    loader: { '.css': 'empty' },
    plugins: esbuildPlugins ? [...esbuildPlugins] : undefined,
    alias: {
      '@atelier/markdown': path.join(REPO_ROOT, 'packages', 'markdown', 'src', 'index.tsx'),
      '@atelier/markdown/style.css': path.join(
        REPO_ROOT,
        'packages',
        'markdown',
        'src',
        'style.css',
      ),
      'monaco-editor/esm/vs/editor/editor.api': path.join(
        REPO_ROOT,
        'node_modules',
        'monaco-editor',
        'esm',
        'vs',
        'editor',
        'editor.api.js',
      ),
    },
  });

  const bundleText = compiled.outputFiles[0]?.text;
  if (!bundleText) {
    throw new Error('esbuild produced an empty component test bundle.');
  }
  return bundleText;
}

export async function mountComponentBundle(
  page: Page,
  options: MountComponentBundleOptions,
): Promise<MountedComponentHandle> {
  const loader = options.loader ?? 'tsx';
  const format = options.format ?? (options.serveHttp === false ? 'iife' : 'esm');
  const langAttr = options.htmlLang ? ` lang="${options.htmlLang}"` : '';
  const headHtml = options.headHtml ?? '';
  const bodyHtml = options.bodyHtml ?? '<div id="app"></div>';
  const bundleText = await compileFrontendBundle(
    options.entryCode,
    loader,
    format,
    options.esbuildPlugins,
  );

  const pageErrors: string[] = [];
  const onPageError = (error: Error): void => {
    pageErrors.push(error.message);
    process.stderr.write(`[component-bundle:pageerror] ${error.message}\n`);
  };
  page.on('pageerror', onPageError);

  if (options.serveHttp === false) {
    const html = `<!doctype html><html${langAttr}><head><meta charset="utf-8">${headHtml}</head><body>${bodyHtml}</body></html>`;
    await page.setContent(html);
    await page.addScriptTag({
      type: format === 'esm' ? 'module' : undefined,
      content: bundleText,
    });

    return {
      pageErrors,
      close: async () => {
        page.off('pageerror', onPageError);
        if (options.onBeforeClose) {
          await options.onBeforeClose();
        }
      },
    };
  }

  const scriptTag =
    format === 'esm'
      ? '<script type="module" src="/bundle.js"></script>'
      : '<script src="/bundle.js"></script>';
  const indexHtml = `<!doctype html><html${langAttr}><head><meta charset="utf-8">${headHtml}</head><body>${bodyHtml}${scriptTag}</body></html>`;

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/bundle.js') {
          res.writeHead(200, {
            'content-type': 'application/javascript; charset=utf-8',
            'content-length': Buffer.byteLength(bundleText, 'utf8'),
          });
          res.end(bundleText);
          return;
        }
        if (url.pathname === '/') {
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'content-length': Buffer.byteLength(indexHtml, 'utf8'),
          });
          res.end(indexHtml);
          return;
        }
        if (options.onRequest) {
          await options.onRequest(req, res, url);
          return;
        }
        sendJsonResponse(res, 404, { ok: false, path: url.pathname });
      } catch (error) {
        if (!res.headersSent) {
          const message = error instanceof Error ? error.message : String(error);
          sendJsonResponse(res, 500, { ok: false, error: 'component_harness_error', message });
        } else {
          res.end();
        }
      }
    })();
  });

  if (options.onServerCreated) {
    await options.onServerCreated(server);
  }

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind component harness server on loopback address.');
  }

  const origin = `http://127.0.0.1:${String(address.port)}`;
  await page.goto(`${origin}${options.initialPath ?? '/'}`);

  return {
    origin,
    pageErrors,
    close: async () => {
      page.off('pageerror', onPageError);
      if (options.onBeforeClose) {
        await options.onBeforeClose();
      }
      server.closeAllConnections();
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    },
  };
}
