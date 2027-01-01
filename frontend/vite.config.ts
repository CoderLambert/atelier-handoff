/**
 * @file 配置工作台前端开发服务器与构建。
 * @implementation 配置 React、Tailwind、模块别名、包体门禁和运行时代理，并注入当前构建元数据。分别约束动态虚拟列表和会话窗口分包。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const directory = fileURLToPath(new URL('.', import.meta.url));
const workspace = fileURLToPath(new URL('..', import.meta.url));

function readGitText(cwd: string, args: string[], fallback: string): string {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out || fallback;
  } catch {
    return fallback;
  }
}

function resolveBuildInfo(cwd: string) {
  let version = '0.0.0';
  try {
    const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as {
      version?: unknown;
    };
    if (typeof pkg.version === 'string' && pkg.version.trim()) version = pkg.version.trim();
  } catch {
    /* Fallback to default version. */
  }
  const envBranch = process.env.ATELIER_BUILD_BRANCH?.trim();
  const envCommit = process.env.ATELIER_BUILD_COMMIT?.trim();
  const envCommittedAt = process.env.ATELIER_BUILD_COMMITTED_AT?.trim();
  const envDirty = process.env.ATELIER_BUILD_DIRTY?.trim().toLowerCase();
  const branch = envBranch || readGitText(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'], 'unknown');
  const commit = envCommit || readGitText(cwd, ['rev-parse', '--short', 'HEAD'], 'unknown');
  const committedAt = envCommittedAt || readGitText(cwd, ['log', '-1', '--format=%cI'], '');
  const dirty =
    envDirty === '1' || envDirty === 'true'
      ? true
      : envDirty === '0' || envDirty === 'false'
        ? false
        : readGitText(cwd, ['status', '--porcelain'], '').length > 0;
  return {
    version,
    branch,
    commit,
    committedAt,
    dirty,
    builtAt: new Date().toISOString(),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, workspace, 'ATELIER_');
  const backendPort = Number(process.env.ATELIER_PORT ?? env.ATELIER_PORT ?? '4317');
  const buildInfo = resolveBuildInfo(workspace);
  return {
    root: directory,
    envDir: workspace,
    define: {
      __ATELIER_BUILD_INFO__: JSON.stringify(buildInfo),
    },
    plugins: [
      react({ compiler: true }),
      tailwindcss(),
      {
        name: 'atelier-bundle-guardrails',
        generateBundle(_options, bundle) {
          const chunkLimits: Record<string, number> = {
            index: 480 * 1024,
            workspace: 420 * 1024, // Includes React Compiler auto-memoization overhead (~100 kB raw)
            chat: 520 * 1024, // Includes React Compiler auto-memoization overhead (~85 kB raw)
            terminal: 250 * 1024,
            'code-editor-monaco': 350 * 1024,
            'session-transcript': 56 * 1024,
            'vendor-tanstack-virtual': 64 * 1024,
          };
          const cssLimits: Record<string, number> = {
            index: 160 * 1024,
            workspace: 30 * 1024,
          };
          const seenChunks = new Set<string>();
          for (const item of Object.values(bundle)) {
            if (item.type === 'chunk') {
              const limit = chunkLimits[item.name];
              if (!limit) continue;
              seenChunks.add(item.name);
              const size = Buffer.byteLength(item.code, 'utf8');
              if (size > limit) {
                this.error(
                  `Chunk "${item.name}" (${(size / 1024).toFixed(1)} kB) exceeds the ${(limit / 1024).toFixed(0)} kB budget. Check for accidental static imports of lazy panels or heavy libraries.`,
                );
              }
            } else if (item.type === 'asset' && item.fileName.endsWith('.css')) {
              const match = /^(?:assets\/)?([a-z0-9-]+)-[A-Za-z0-9_-]+\.css$/.exec(item.fileName);
              const base = match?.[1];
              const limit = base ? cssLimits[base] : undefined;
              if (!limit) continue;
              const size =
                typeof item.source === 'string'
                  ? Buffer.byteLength(item.source, 'utf8')
                  : item.source.byteLength;
              if (size > limit) {
                this.error(
                  `Stylesheet "${item.fileName}" (${(size / 1024).toFixed(1)} kB) exceeds the ${(limit / 1024).toFixed(0)} kB budget. Keep feature stylesheets inside lazy chunks.`,
                );
              }
            }
          }
          for (const name of Object.keys(chunkLimits)) {
            if (!seenChunks.has(name)) {
              this.error(
                `Expected chunk "${name}" was not emitted in bundle; verify codeSplitting and guardrail targets.`,
              );
            }
          }
          // Enforce that the initial entry chunk never statically pulls in lazy heavy vendor chunks.
          const chunksByFile = new Map<string, (typeof bundle)[string] & { type: 'chunk' }>();
          let entryChunk: ((typeof bundle)[string] & { type: 'chunk' }) | undefined;
          for (const item of Object.values(bundle)) {
            if (item.type === 'chunk') {
              chunksByFile.set(item.fileName, item);
              if (item.isEntry && item.name === 'index') entryChunk = item;
            }
          }
          if (entryChunk) {
            const forbiddenInitialChunks = new Set([
              'vendor-monaco-api',
              'vendor-monaco-contrib',
              'vendor-echarts',
              'vendor-xterm',
              'vendor-lexical',
            ]);
            const visited = new Set<string>();
            const queue = [entryChunk.fileName];
            while (queue.length > 0) {
              const file = queue.shift();
              if (!file || visited.has(file)) continue;
              visited.add(file);
              const chunk = chunksByFile.get(file);
              if (!chunk) continue;
              if (forbiddenInitialChunks.has(chunk.name)) {
                this.error(
                  `Entry chunk "index" statically imports lazy vendor chunk "${chunk.name}" (${chunk.fileName}). Check codeSplitting groups and preload-helper placement.`,
                );
              }
              for (const dep of chunk.imports) {
                if (!visited.has(dep)) queue.push(dep);
              }
            }
          }
        },
      },
    ],
    resolve: {
      tsconfigPaths: true,
      alias: [
        {
          find: /^monaco-vim$/,
          replacement: join(workspace, 'node_modules/monaco-vim/dist/index.mjs'),
        },
        {
          find: /^monaco-editor\/esm\/vs\/editor\/editor\.api$/,
          replacement: join(workspace, 'node_modules/monaco-editor/esm/vs/editor/editor.api.js'),
        },
        {
          find: /^monaco-editor\/esm\/vs\/editor\/common\/commands\/shiftCommand$/,
          replacement: join(
            workspace,
            'node_modules/monaco-editor/esm/vs/editor/common/commands/shiftCommand.js',
          ),
        },
      ],
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      // Match the production image policy when previewing Markdown files.
      headers: { 'Content-Security-Policy': "img-src 'self' data:" },
      fs: {
        allow: [
          directory,
          fileURLToPath(new URL('../shared', import.meta.url)),
          // Vite resolves the npm workspace symlink to the package's build directory.
          fileURLToPath(new URL('../packages/markdown/dist', import.meta.url)),
          fileURLToPath(new URL('../node_modules', import.meta.url)),
        ],
        deny: [
          '.env',
          '.env.*',
          '*.{crt,pem}',
          '**/.git/**',
          '**/.data/**',
          '**/.local/**',
          '**/.claude/**',
        ],
      },
      proxy: {
        '/api': { target: `http://127.0.0.1:${backendPort}`, changeOrigin: false, ws: true },
        '/plugin-assets': { target: `http://127.0.0.1:${backendPort}`, changeOrigin: false },
      },
    },
    build: {
      outDir: '../dist/client',
      emptyOutDir: true,
      // Initial-load and app feature chunks are strictly enforced by atelier-bundle-guardrails above;
      // remaining >500 kB chunks are monolithic lazy-loaded engines (Monaco editor.api, Shiki grammars, PPTX/Mermaid).
      chunkSizeWarningLimit: 3000,
      rolldownOptions: {
        onwarn(warning, defaultHandler) {
          if (warning.code === 'INEFFECTIVE_DYNAMIC_IMPORT') {
            throw new Error(`Build failed: ${warning.message}`);
          }
          defaultHandler(warning);
        },
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vite-preload',
                test: /vite[\\/]preload-helper/,
                priority: 20,
              },
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
              {
                name: 'session-transcript',
                includeDependenciesRecursively: false,
                test: /(?:shared[\\/]sessions[\\/]performance[\\/]|use-query[\\/]sessions[\\/](?:use-workspace-transcript|transcript-adapter|transcript-window|transcript-bodies|transcript-body-context)\.ts)/,
                priority: 10,
              },
              {
                name: 'vendor-tanstack-virtual',
                test: /node_modules[\\/]@tanstack[\\/](react-virtual|virtual-core)[\\/]/,
                priority: 10,
              },
              {
                name: 'vendor-tanstack',
                test: /node_modules[\\/]@tanstack[\\/]/,
              },
              {
                name: 'vendor-zod',
                test: /node_modules[\\/]zod[\\/]/,
              },
              {
                name: 'vendor-i18n',
                test: /node_modules[\\/](i18next|react-i18next)[\\/]/,
              },
              {
                name: 'i18n-catalogs',
                test: /shared[\\/]i18n[\\/]catalogs[\\/]/,
              },
              {
                name: 'vendor-state',
                test: /node_modules[\\/](@reduxjs|redux|react-redux|immer|reselect)[\\/]/,
              },
              {
                name: 'vendor-radix',
                test: /node_modules[\\/](@radix-ui|@floating-ui)[\\/]/,
              },
              {
                name: 'vendor-xterm',
                test: /node_modules[\\/]@xterm[\\/]/,
              },
              {
                name: 'vendor-lexical',
                test: /node_modules[\\/](lexical|@lexical)[\\/]/,
              },
              {
                name: 'vendor-echarts',
                test: /node_modules[\\/](echarts|zrender)[\\/]/,
              },
              {
                name: 'vendor-monaco-api',
                test: /node_modules[\\/]monaco-editor[\\/]esm[\\/]vs[\\/]editor[\\/]editor\.api\.js$/,
              },
              {
                name: 'vendor-monaco-contrib',
                test: /node_modules[\\/]monaco-editor[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
