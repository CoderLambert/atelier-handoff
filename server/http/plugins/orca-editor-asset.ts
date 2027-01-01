/**
 * @file Delivers the reviewed editor runtime in an opaque sandbox.
 * @implementation Limits SQLite module, worker and Wasm access to its pinned resources; other editors only receive inline scripts and local image data.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  readRegularFileNoFollowWithMode,
  resolveRealPath,
} from '#server/infra/platform/fs-safe.js';
import { assertEditorAsset } from '#server/modules/plugins/index.js';
import { ORCA_EDITOR_FRAME_SCRIPT } from '#shared/plugins/orca-editor-frame.js';
import type { OrcaEditorKind } from '#shared/plugins/orca-editors.js';

const main = 'editor/assets/editor-T5XXN4BM.js';
const worker = 'editor/assets/sqlite-worker-LFIHFUN6.js';
const wasm = 'editor/assets/sql-wasm.wasm';

export function orcaEditorCsp(kind: OrcaEditorKind, prefix: string) {
  const sqlite = kind === 'sqlite-browser';
  return [
    'sandbox allow-scripts',
    "default-src 'none'",
    "script-src 'unsafe-inline'" + (sqlite ? " 'wasm-unsafe-eval' " + prefix + main : ''),
    "style-src 'unsafe-inline'",
    'img-src blob: data:',
    'worker-src ' + (sqlite ? 'blob:' : "'none'"),
    "connect-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}

async function verifiedBytes(root: string, asset: string) {
  const path = join(root, asset);
  if ((await resolveRealPath(path)) !== path)
    throw new AppError('PLUGIN_ASSET_FORBIDDEN', 'Invalid reviewed editor resource', 403);
  const bytes = await readRegularFileNoFollowWithMode(path, {
    includeContent: true,
    maxBytes: 1024 * 1024,
  });
  if (!bytes) throw new AppError('ORCA_SOURCE_CHANGED', 'Missing reviewed editor resource', 409);
  assertEditorAsset('sqlite-browser', asset, bytes);
  return bytes;
}

async function sqliteWorkerBootstrap(root: string) {
  const [module, binary] = await Promise.all([
    verifiedBytes(root, worker),
    verifiedBytes(root, wasm),
  ]);
  // The opaque iframe cannot import the worker module over HTTP. Feed SQL.js
  // its supported wasmBinary option and run the verified standalone bundle as a classic blob worker.
  const locator = 'locateFile:()=>new URL("./sql-wasm.wasm",import.meta.url).href';
  const original = module.toString('utf8');
  if (!original.includes(locator))
    throw new AppError('ORCA_SOURCE_CHANGED', 'Unexpected SQLite module', 409);
  const script = original.replace(
    locator,
    () => 'wasmBinary:Uint8Array.fromBase64("' + binary.toString('base64') + '")',
  );
  const quoted = JSON.stringify(script).replaceAll('<', '\\u003c');
  return `(() => {
    const source = new URL('./assets/sqlite-worker-LFIHFUN6.js', location.href).href;
    const bootstrap = URL.createObjectURL(new Blob([${quoted}], {type:'text/javascript'}));
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        if (String(url) !== source || options?.type !== 'module') throw new Error('Unsupported editor worker');
        super(bootstrap);
      }
    };
    addEventListener('pagehide', () => URL.revokeObjectURL(bootstrap), {once:true});
  })();`;
}

export async function injectOrcaEditorFrame(kind: OrcaEditorKind, html: string, root: string) {
  const workerBootstrap = kind === 'sqlite-browser' ? await sqliteWorkerBootstrap(root) : '';
  return html.replace(
    '<head>',
    () => '<head><script>' + ORCA_EDITOR_FRAME_SCRIPT + '\n' + workerBootstrap + '</script>',
  );
}
