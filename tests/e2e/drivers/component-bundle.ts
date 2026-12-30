/**
 * @file 为 L2 组件浏览器测试提供统一的 esbuild 打包与本地回环挂载驱动。
 * @implementation 复用于 Playwright project: component，统一封装 frontend/tsconfig.json 打包、共享 Vendor Import Map 加速（含 CJS require 静态 ESM 代理桥接）、compile/mount 解耦、127.0.0.1 临时 HTTP/WS 服务及页面错误收集。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { build, type Format, type Loader, type Plugin } from 'esbuild';
import {
  ensureComponentVendorBundle,
  type ComponentVendorBundle,
} from '#e2e/component/vendor-cache.js';
import { REPO_ROOT } from '#e2e/drivers/env.js';

export const FRONTEND_ROOT = path.join(REPO_ROOT, 'frontend');

export type ComponentRouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) => void | Promise<void>;

interface CompileComponentBundleOptions {
  readonly entryCode: string;
  readonly loader?: Loader;
  readonly format?: Format;
  readonly esbuildPlugins?: readonly Plugin[];
  readonly useSharedVendor?: boolean;
}

interface CompiledComponentBundle {
  readonly bundleText: string;
  readonly format: Format;
  readonly vendor: ComponentVendorBundle | null;
}

export interface MountComponentBundleOptions {
  readonly entryCode?: string;
  readonly compiledBundle?: CompiledComponentBundle;
  readonly loader?: Loader;
  readonly format?: Format;
  readonly htmlLang?: string;
  readonly headHtml?: string;
  readonly bodyHtml?: string;
  readonly initialPath?: string;
  readonly esbuildPlugins?: readonly Plugin[];
  readonly useSharedVendor?: boolean;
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

function createVendorExternalProxyPlugin(externalSpecifiers: readonly string[]): Plugin {
  const externalSet = new Set(externalSpecifiers);
  const proxyNamespace = 'atelier-vendor-proxy';

  return {
    name: 'atelier-vendor-external-proxy',
    setup(buildApi) {
      buildApi.onResolve({ filter: /.*/ }, (args) => {
        if (!externalSet.has(args.path)) {
          return undefined;
        }
        if (args.namespace === proxyNamespace) {
          return { path: args.path, external: true };
        }
        // Static ESM imports can be marked external directly; CJS require() calls go through
        // a tiny ESM proxy so esbuild hoists a static import instead of emitting __require().
        if (args.kind === 'require-call' || args.kind === 'require-resolve') {
          return { path: args.path, namespace: proxyNamespace };
        }
        return { path: args.path, external: true };
      });

      buildApi.onLoad({ filter: /.*/, namespace: proxyNamespace }, (args) => {
        const spec = JSON.stringify(args.path);
        return {
          loader: 'js',
          contents: [
            `import * as __ns from ${spec};`,
            'const __val = (__ns && typeof __ns === "object" && "default" in __ns && __ns.default) ? __ns.default : __ns;',
            'export default __val;',
            `export * from ${spec};`,
          ].join('\n'),
        };
      });
    },
  };
}

async function compileComponentBundle(
  options: CompileComponentBundleOptions,
): Promise<CompiledComponentBundle> {
  const loader = options.loader ?? 'tsx';
  const format = options.format ?? 'esm';
  const hasPlugins = Boolean(options.esbuildPlugins && options.esbuildPlugins.length > 0);
  const shouldUseVendor =
    format === 'esm' &&
    process.env.ATELIER_E2E_DISABLE_VENDOR_CACHE !== '1' &&
    (options.useSharedVendor ?? !hasPlugins);

  const vendor = shouldUseVendor ? await ensureComponentVendorBundle() : null;
  const plugins: Plugin[] = [];
  if (options.esbuildPlugins) {
    plugins.push(...options.esbuildPlugins);
  }
  if (vendor) {
    plugins.push(createVendorExternalProxyPlugin(vendor.externalSpecifiers));
  }

  const compiled = await build({
    absWorkingDir: FRONTEND_ROOT,
    stdin: {
      resolveDir: FRONTEND_ROOT,
      loader,
      contents: options.entryCode,
    },
    tsconfig: path.join(FRONTEND_ROOT, 'tsconfig.json'),
    bundle: true,
    write: false,
    format,
    platform: 'browser',
    loader: { '.css': 'empty' },
    plugins: plugins.length > 0 ? plugins : undefined,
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
  return {
    bundleText,
    format,
    vendor,
  };
}

export async function mountComponentBundle(
  page: Page,
  options: MountComponentBundleOptions,
): Promise<MountedComponentHandle> {
  const serveHttp = options.serveHttp !== false;
  const requestedFormat = options.format ?? (serveHttp ? 'esm' : 'iife');
  const langAttr = options.htmlLang ? ` lang="${options.htmlLang}"` : '';
  const headHtml = options.headHtml ?? '';
  const bodyHtml = options.bodyHtml ?? '<div id="app"></div>';

  let compiled: CompiledComponentBundle;
  if (options.compiledBundle) {
    compiled = options.compiledBundle;
  } else {
    if (!options.entryCode) {
      throw new Error('mountComponentBundle requires either entryCode or compiledBundle.');
    }
    compiled = await compileComponentBundle({
      entryCode: options.entryCode,
      loader: options.loader,
      format: requestedFormat,
      esbuildPlugins: options.esbuildPlugins,
      useSharedVendor: serveHttp ? options.useSharedVendor : false,
    });
  }

  const { bundleText, format, vendor } = compiled;

  const pageErrors: string[] = [];
  const onPageError = (error: Error): void => {
    pageErrors.push(error.message);
    process.stderr.write(`[component-bundle:pageerror] ${error.message}\n`);
  };
  page.on('pageerror', onPageError);

  if (!serveHttp) {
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

  const importMapTag = vendor ? `<script type="importmap">${vendor.importMapJson}</script>` : '';
  const scriptTag =
    format === 'esm'
      ? '<script type="module" src="/bundle.js"></script>'
      : '<script src="/bundle.js"></script>';
  const indexHtml = `<!doctype html><html${langAttr}><head><meta charset="utf-8">${importMapTag}${headHtml}</head><body>${bodyHtml}${scriptTag}</body></html>`;

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (vendor && url.pathname.startsWith('/__vendor__/')) {
          const asset = vendor.readAsset(url.pathname);
          if (asset) {
            res.writeHead(200, {
              'content-type': 'application/javascript; charset=utf-8',
              'cache-control': 'public, max-age=3600',
              'content-length': asset.byteLength,
            });
            res.end(asset);
            return;
          }
          sendJsonResponse(res, 404, { ok: false, path: url.pathname });
          return;
        }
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
