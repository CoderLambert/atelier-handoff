/**
 * @file 统一构建 examples/plugins 下采用现代 TypeScript + JSX 源码（src/client 与 src/worker）的官方插件产物。
 * @implementation 使用 esbuild 将 src/client/index.tsx 编译为前端 ESM 产物 dist/client/index.mjs（external 宿主单实例 react / react-dom / react/jsx-runtime，启用 minifySyntax 与 minifyWhitespace 压缩体积），并将可选的 src/worker/index.ts 自包含打包为后端 worker/index.mjs（platform: node, format: esm, bundle: true, 零运行时 node_modules）；支持 --watch 开发监听与 --check 产物一致性校验。构建选项显式固定 absWorkingDir 为仓根并在落盘前对模块路径注释做跨环境规范化（scripts/build-plugins-normalize.mts），保证产物与构建 cwd 及依赖物理位置无关（决策见 docs/decisions/2026-12-23-plugin-bundle-path-canonicalization.md）。
 * @updated 2026-12-27T05:31:00-08:00
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { parseAndValidatePluginManifest } from '../server/modules/plugins/external/package-validator.js';
import { canonicalizeBundleModuleComments } from './build-plugins-normalize.mjs';

const PLUGIN_BUNDLE_WARN_BYTES = 1024 * 1024;

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGINS_ROOT = join(REPO_ROOT, 'examples', 'plugins');

const CLIENT_EXTERNALS = ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'];
const CLIENT_ENTRY_CANDIDATES = [
  'src/client/index.tsx',
  'src/client/index.ts',
  'src/client/index.jsx',
  'src/client/index.mjs',
];
const WORKER_ENTRY_CANDIDATES = [
  'src/worker/index.ts',
  'src/worker/index.mts',
  'src/worker/index.js',
  'src/worker/index.mjs',
];

export type PluginBuildKind = 'client' | 'worker';

export interface PluginBuildTarget {
  readonly name: string;
  readonly kind: PluginBuildKind;
  readonly pluginDir: string;
  readonly entryPoint: string;
  readonly outFile: string;
}

async function discoverTargets(filterName?: string): Promise<PluginBuildTarget[]> {
  if (!existsSync(PLUGINS_ROOT)) return [];
  const entries = await readdir(PLUGINS_ROOT, { withFileTypes: true });
  const targets: PluginBuildTarget[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (filterName && entry.name !== filterName) continue;
    const pluginDir = join(PLUGINS_ROOT, entry.name);

    const clientEntry = CLIENT_ENTRY_CANDIDATES.map((rel) => join(pluginDir, rel)).find((abs) =>
      existsSync(abs),
    );
    if (clientEntry) {
      targets.push({
        name: entry.name,
        kind: 'client',
        pluginDir,
        entryPoint: clientEntry,
        outFile: join(pluginDir, 'dist', 'client', 'index.mjs'),
      });
    }

    const workerEntry = WORKER_ENTRY_CANDIDATES.map((rel) => join(pluginDir, rel)).find((abs) =>
      existsSync(abs),
    );
    if (workerEntry) {
      targets.push({
        name: entry.name,
        kind: 'worker',
        pluginDir,
        entryPoint: workerEntry,
        outFile: join(pluginDir, 'worker', 'index.mjs'),
      });
    }
  }
  targets.sort((a, b) => a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind));
  return targets;
}

function createBuildOptions(target: PluginBuildTarget): esbuild.BuildOptions {
  if (target.kind === 'worker') {
    return {
      entryPoints: [target.entryPoint],
      outfile: target.outFile,
      absWorkingDir: REPO_ROOT,
      tsconfig: join(PLUGINS_ROOT, 'tsconfig.json'),
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node24',
      mainFields: ['module', 'main'],
      treeShaking: true,
      legalComments: 'none',
      banner: {
        js: [
          '// Built by scripts/build-plugins.mts from src/worker — do not edit worker/index.mjs directly.',
          `import { createRequire as __atelierCreateRequire } from 'node:module';`,
          `const require = __atelierCreateRequire(import.meta.url);`,
        ].join('\n'),
      },
    };
  }
  return {
    entryPoints: [target.entryPoint],
    outfile: target.outFile,
    absWorkingDir: REPO_ROOT,
    tsconfig: join(PLUGINS_ROOT, 'tsconfig.json'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    external: CLIENT_EXTERNALS,
    loader: { '.css': 'text' },
    treeShaking: true,
    minifySyntax: true,
    minifyWhitespace: true,
    legalComments: 'none',
    banner: {
      js: '// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.',
    },
  };
}

async function validateAllExamplePluginManifests(filterName?: string): Promise<number> {
  if (!existsSync(PLUGINS_ROOT)) return 0;
  const entries = await readdir(PLUGINS_ROOT, { withFileTypes: true });
  let errorCount = 0;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (filterName && entry.name !== filterName) continue;
    const pluginDir = join(PLUGINS_ROOT, entry.name);
    const manifestPath = join(pluginDir, 'atelier-plugin.json');
    if (!existsSync(manifestPath)) continue;
    try {
      const rawManifest = await readFile(manifestPath, 'utf8');
      const fileEntries = await readdir(pluginDir, { withFileTypes: true, recursive: true });
      const filePaths = new Set<string>();
      for (const fileEntry of fileEntries) {
        if (!fileEntry.isFile()) continue;
        const abs = join(fileEntry.parentPath, fileEntry.name);
        filePaths.add(relative(pluginDir, abs).replaceAll('\\', '/'));
      }
      const manifest = parseAndValidatePluginManifest(rawManifest, filePaths);
      const declaredEntries = [
        manifest.trustLevel !== 'trusted-host' || !manifest.uiBundle ? manifest.uiEntry : undefined,
        manifest.uiBundle,
        manifest.serverEntry,
      ].filter((value): value is string => Boolean(value));
      for (const relEntry of declaredEntries) {
        if (!existsSync(join(pluginDir, relEntry))) {
          console.error(
            `[build:plugins] ${entry.name}: declared entry "${relEntry}" does not exist on disk.`,
          );
          errorCount += 1;
        }
      }
      console.log(`[build:plugins] manifest ok ${entry.name} (${manifest.id}@${manifest.version})`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[build:plugins] manifest invalid ${entry.name}: ${message}`);
      errorCount += 1;
    }
  }
  return errorCount;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const watchMode = args.includes('--watch');
  const checkMode = args.includes('--check');
  const filterArg = args.find((arg) => !arg.startsWith('--'));

  const targets = await discoverTargets(filterArg);
  if (targets.length === 0 && !checkMode) {
    console.log(
      filterArg
        ? `No modern plugin source found matching "${filterArg}".`
        : 'No modern plugin sources found under examples/plugins/*/src/{client,worker}.',
    );
    return;
  }

  if (watchMode) {
    const contexts = await Promise.all(
      targets.map(async (target) => {
        await mkdir(dirname(target.outFile), { recursive: true });
        const ctx = await esbuild.context(createBuildOptions(target));
        await ctx.watch();
        const relOut = relative(target.pluginDir, target.outFile);
        console.log(`[build:plugins] watching ${target.name} (${target.kind}) -> ${relOut}`);
        return ctx;
      }),
    );
    const cleanup = async () => {
      await Promise.all(contexts.map((ctx) => ctx.dispose()));
      process.exit(0);
    };
    process.on('SIGINT', () => void cleanup());
    process.on('SIGTERM', () => void cleanup());
    return;
  }

  let driftCount = 0;
  for (const target of targets) {
    const relOut = relative(target.pluginDir, target.outFile);
    if (checkMode) {
      const result = await esbuild.build({
        ...createBuildOptions(target),
        write: false,
      });
      const expected = canonicalizeBundleModuleComments(result.outputFiles?.[0]?.text ?? '');
      const actual = existsSync(target.outFile) ? await readFile(target.outFile, 'utf8') : '';
      const bytes = Buffer.byteLength(expected);
      if (actual !== expected) {
        console.error(
          `[build:plugins] ${target.name} (${target.kind}): ${relOut} is out of date. Run "npm run build:plugins".`,
        );
        driftCount += 1;
      } else {
        console.log(`[build:plugins] ok ${target.name} (${target.kind}: ${relOut}, ${bytes} B)`);
      }
      if (bytes > PLUGIN_BUNDLE_WARN_BYTES) {
        console.warn(
          `[build:plugins] WARN ${target.name} (${target.kind}): ${relOut} is ${(bytes / (1024 * 1024)).toFixed(2)} MB (> 1.00 MB soft threshold).`,
        );
      }
      continue;
    }

    await mkdir(dirname(target.outFile), { recursive: true });
    const result = await esbuild.build({ ...createBuildOptions(target), write: false });
    const built = canonicalizeBundleModuleComments(result.outputFiles?.[0]?.text ?? '');
    await writeFile(target.outFile, built);
    console.log(
      `[build:plugins] built ${target.name} (${target.kind}) -> ${relOut} (${(Buffer.byteLength(built) / 1024).toFixed(1)} KB)`,
    );
  }

  if (checkMode) {
    driftCount += await validateAllExamplePluginManifests(filterArg);
  }

  if (driftCount > 0) {
    process.exitCode = 1;
  }
}

await main();
