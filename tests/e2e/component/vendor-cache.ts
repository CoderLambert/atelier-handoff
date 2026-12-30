/**
 * @file 为 L2 组件浏览器测试提供共享 Vendor ESM 预编译与 Import Map 缓存。
 * @implementation 按依赖锁文件哈希将 React、Radix UI、React Query、Lucide、i18next、Redux、Zod 等高频前端依赖一次性预编译为共享 ESM chunk（启用 code splitting 确保单一 React 实例），并生成浏览器 importmap 与安全静态资源解析器，显著压缩单测 esbuild 冷编译耗时。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build, type Plugin } from 'esbuild';
import { REPO_ROOT } from '#e2e/drivers/env.js';

const VENDOR_CACHE_SCHEMA_VERSION = 'v1';
const VENDOR_URL_PREFIX = '/__vendor__/';

const CJS_VENDOR_PACKAGES = [
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
] as const;

const ESM_VENDOR_PACKAGES = [
  '@radix-ui/react-dialog',
  '@radix-ui/react-dropdown-menu',
  '@radix-ui/react-popover',
  '@radix-ui/react-select',
  '@radix-ui/react-slot',
  '@radix-ui/react-tooltip',
  '@reduxjs/toolkit',
  '@tanstack/react-query',
  'i18next',
  'lucide-react',
  'react-i18next',
  'react-redux',
  'zod',
] as const;

const ALL_VENDOR_PACKAGES: readonly string[] = [...CJS_VENDOR_PACKAGES, ...ESM_VENDOR_PACKAGES];

interface VendorManifest {
  readonly schemaVersion: string;
  readonly imports: Record<string, string>;
}

export interface ComponentVendorBundle {
  readonly cacheDir: string;
  readonly importMapJson: string;
  readonly externalSpecifiers: readonly string[];
  readonly readAsset: (pathname: string) => Buffer | null;
}

const JS_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function toEntrySlug(specifier: string): string {
  return specifier.replace(/^@/, 'at_').replace(/[^A-Za-z0-9_-]/g, '__');
}

function computeVendorHash(): string {
  const hash = createHash('sha256');
  hash.update(VENDOR_CACHE_SCHEMA_VERSION);
  hash.update(ALL_VENDOR_PACKAGES.join(','));
  const lockPath = path.join(REPO_ROOT, 'package-lock.json');
  const pkgPath = path.join(REPO_ROOT, 'package.json');
  if (existsSync(lockPath)) {
    hash.update(readFileSync(lockPath));
  } else if (existsSync(pkgPath)) {
    hash.update(readFileSync(pkgPath));
  }
  return hash.digest('hex').slice(0, 16);
}

function buildCjsReexportSource(specifier: string, repoRequire: NodeRequire): string {
  const loaded = repoRequire(specifier) as Record<string, unknown>;
  const namedExports = Object.keys(loaded).filter(
    (key) => key !== 'default' && key !== '__esModule' && JS_IDENTIFIER_RE.test(key),
  );
  const lines = [
    `import * as __ns from ${JSON.stringify(specifier)};`,
    'const __resolved = (__ns && typeof __ns === "object" && "default" in __ns && __ns.default) ? __ns.default : __ns;',
    'export default __resolved;',
  ];
  if (namedExports.length > 0) {
    lines.push(`export const { ${namedExports.join(', ')} } = __resolved;`);
  }
  return lines.join('\n');
}

function buildEsmReexportSource(specifier: string, repoRequire: NodeRequire): string {
  const lines = [`export * from ${JSON.stringify(specifier)};`];
  let hasDefault = false;
  try {
    const loaded = repoRequire(specifier) as Record<string, unknown>;
    hasDefault =
      loaded !== null &&
      typeof loaded === 'object' &&
      ('default' in loaded || specifier === 'i18next');
  } catch {
    hasDefault = specifier === 'i18next';
  }
  if (hasDefault) {
    lines.push(`import __defaultExport from ${JSON.stringify(specifier)};`);
    lines.push('export default __defaultExport;');
  }
  return lines.join('\n');
}

let cachedBundlePromise: Promise<ComponentVendorBundle> | null = null;

async function buildVendorBundleOnDisk(cacheDir: string): Promise<VendorManifest> {
  const manifestPath = path.join(cacheDir, 'manifest.json');
  if (existsSync(manifestPath)) {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as VendorManifest;
    if (parsed.schemaVersion === VENDOR_CACHE_SCHEMA_VERSION) {
      return parsed;
    }
  }

  const parentDir = path.dirname(cacheDir);
  mkdirSync(parentDir, { recursive: true });
  const stagingDir = `${cacheDir}.tmp-${String(process.pid)}-${String(Date.now())}`;
  mkdirSync(stagingDir, { recursive: true });

  const repoRequire = createRequire(path.join(REPO_ROOT, 'package.json'));
  const virtualSources = new Map<string, string>();
  const entryPoints: Record<string, string> = {};
  const imports: Record<string, string> = {};

  for (const specifier of CJS_VENDOR_PACKAGES) {
    const slug = toEntrySlug(specifier);
    const virtualId = `virtual-vendor:${slug}`;
    virtualSources.set(virtualId, buildCjsReexportSource(specifier, repoRequire));
    entryPoints[slug] = virtualId;
    imports[specifier] = `${VENDOR_URL_PREFIX}${slug}.js`;
  }

  for (const specifier of ESM_VENDOR_PACKAGES) {
    const slug = toEntrySlug(specifier);
    const virtualId = `virtual-vendor:${slug}`;
    virtualSources.set(virtualId, buildEsmReexportSource(specifier, repoRequire));
    entryPoints[slug] = virtualId;
    imports[specifier] = `${VENDOR_URL_PREFIX}${slug}.js`;
  }

  const virtualEntryPlugin: Plugin = {
    name: 'atelier-component-vendor-entries',
    setup(buildApi) {
      buildApi.onResolve({ filter: /^virtual-vendor:/ }, (args) => ({
        path: args.path,
        namespace: 'atelier-vendor',
      }));
      buildApi.onLoad({ filter: /.*/, namespace: 'atelier-vendor' }, (args) => {
        const contents = virtualSources.get(args.path);
        if (!contents) {
          throw new Error(`Unknown virtual vendor entry: ${args.path}`);
        }
        return {
          contents,
          loader: 'js',
          resolveDir: REPO_ROOT,
        };
      });
    },
  };

  try {
    await build({
      absWorkingDir: REPO_ROOT,
      entryPoints,
      outdir: stagingDir,
      bundle: true,
      splitting: true,
      format: 'esm',
      platform: 'browser',
      target: ['es2022'],
      minify: false,
      define: {
        'process.env.NODE_ENV': '"development"',
      },
      plugins: [virtualEntryPlugin],
    });

    const manifest: VendorManifest = {
      schemaVersion: VENDOR_CACHE_SCHEMA_VERSION,
      imports,
    };
    writeFileSync(path.join(stagingDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

    if (!existsSync(cacheDir)) {
      try {
        renameSync(stagingDir, cacheDir);
      } catch {
        // Another worker finished populating cacheDir concurrently.
        rmSync(stagingDir, { recursive: true, force: true });
      }
    } else {
      rmSync(stagingDir, { recursive: true, force: true });
    }

    return JSON.parse(readFileSync(manifestPath, 'utf8')) as VendorManifest;
  } catch (error) {
    rmSync(stagingDir, { recursive: true, force: true });
    throw error;
  }
}

export async function ensureComponentVendorBundle(): Promise<ComponentVendorBundle> {
  if (cachedBundlePromise) {
    return cachedBundlePromise;
  }

  cachedBundlePromise = (async () => {
    const hash = computeVendorHash();
    const cacheDir = path.join(REPO_ROOT, 'test-results', '.component-vendor-cache', hash);
    const manifest = await buildVendorBundleOnDisk(cacheDir);
    const importMapJson = JSON.stringify({ imports: manifest.imports });
    const assetCache = new Map<string, Buffer>();

    return {
      cacheDir,
      importMapJson,
      externalSpecifiers: ALL_VENDOR_PACKAGES,
      readAsset(pathname: string): Buffer | null {
        if (!pathname.startsWith(VENDOR_URL_PREFIX)) {
          return null;
        }
        const rel = pathname.slice(VENDOR_URL_PREFIX.length);
        if (!rel || rel.includes('..') || rel.includes('\\') || rel.startsWith('/')) {
          return null;
        }
        const cached = assetCache.get(rel);
        if (cached) {
          return cached;
        }
        const absPath = path.resolve(cacheDir, rel);
        if (!absPath.startsWith(`${cacheDir}${path.sep}`) || !existsSync(absPath)) {
          return null;
        }
        const buf = readFileSync(absPath);
        assetCache.set(rel, buf);
        return buf;
      },
    };
  })();

  try {
    return await cachedBundlePromise;
  } catch (error) {
    cachedBundlePromise = null;
    throw error;
  }
}
