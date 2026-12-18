/**
 * @file 统一构建 examples/plugins 下采用现代 TypeScript + JSX 源码（src/client/index.tsx）的官方插件产物。
 * @implementation 使用 esbuild 将每个插件的 src/client/index.tsx 编译为标准 ESM 产物 dist/client/index.mjs（external 宿主单实例 react / react-dom / react/jsx-runtime，支持 .css 文本导入与 lucide-react 按需 Tree-shaking）；支持 --watch 开发监听与 --check 产物一致性校验。
 * @updated 2026-12-18T13:20:00+08:00
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGINS_ROOT = join(REPO_ROOT, 'examples', 'plugins');

const EXTERNALS = ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'];
const ENTRY_CANDIDATES = [
  'src/client/index.tsx',
  'src/client/index.ts',
  'src/client/index.jsx',
  'src/client/index.mjs',
];

export interface PluginBuildTarget {
  readonly name: string;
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
    const matched = ENTRY_CANDIDATES.map((rel) => join(pluginDir, rel)).find((abs) =>
      existsSync(abs),
    );
    if (!matched) continue;
    targets.push({
      name: entry.name,
      pluginDir,
      entryPoint: matched,
      outFile: join(pluginDir, 'dist', 'client', 'index.mjs'),
    });
  }
  targets.sort((a, b) => a.name.localeCompare(b.name));
  return targets;
}

function createBuildOptions(target: PluginBuildTarget): esbuild.BuildOptions {
  return {
    entryPoints: [target.entryPoint],
    outfile: target.outFile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    external: EXTERNALS,
    loader: { '.css': 'text' },
    treeShaking: true,
    legalComments: 'none',
    banner: {
      js: `// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.`,
    },
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const watchMode = args.includes('--watch');
  const checkMode = args.includes('--check');
  const filterArg = args.find((arg) => !arg.startsWith('--'));

  const targets = await discoverTargets(filterArg);
  if (targets.length === 0) {
    console.log(
      filterArg
        ? `No TSX/modern plugin source found matching "${filterArg}".`
        : 'No TSX/modern plugin sources found under examples/plugins/*/src/client.',
    );
    return;
  }

  if (watchMode) {
    const contexts = await Promise.all(
      targets.map(async (target) => {
        await mkdir(dirname(target.outFile), { recursive: true });
        const ctx = await esbuild.context(createBuildOptions(target));
        await ctx.watch();
        console.log(`[build:plugins] watching ${target.name} -> dist/client/index.mjs`);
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
    if (checkMode) {
      const result = await esbuild.build({
        ...createBuildOptions(target),
        write: false,
      });
      const expected = result.outputFiles?.[0]?.text ?? '';
      const actual = existsSync(target.outFile) ? await readFile(target.outFile, 'utf8') : '';
      if (actual !== expected) {
        console.error(
          `[build:plugins] ${target.name}: dist/client/index.mjs is out of date. Run "npm run build:plugins".`,
        );
        driftCount += 1;
      } else {
        console.log(`[build:plugins] ok ${target.name} (${Buffer.byteLength(expected)} B)`);
      }
      continue;
    }

    await mkdir(dirname(target.outFile), { recursive: true });
    await esbuild.build(createBuildOptions(target));
    const built = await readFile(target.outFile, 'utf8');
    console.log(
      `[build:plugins] built ${target.name} -> dist/client/index.mjs (${(Buffer.byteLength(built) / 1024).toFixed(1)} KB)`,
    );
  }

  if (driftCount > 0) {
    process.exitCode = 1;
  }
}

await main();
