/**
 * @file 配置工作台前端开发服务器与构建。
 * @implementation 配置 React、Tailwind、模块别名和访问范围，将本机 API 的 HTTP 与 WebSocket 请求代理到运行时。
 * @updated 2026-11-26T04:17:21+08:00
 */
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const directory = fileURLToPath(new URL('.', import.meta.url));
const workspace = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, workspace, 'ATELIER_');
  const backendPort = Number(process.env.ATELIER_PORT ?? env.ATELIER_PORT ?? '4317');
  return {
    root: directory,
    envDir: workspace,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'atelier-bundle-guardrails',
        generateBundle(_options, bundle) {
          const limits: Record<string, number> = {
            index: 480 * 1024,
            workspace: 300 * 1024,
          };
          for (const item of Object.values(bundle)) {
            if (item.type !== 'chunk') continue;
            const limit = limits[item.name];
            if (!limit) continue;
            const size = Buffer.byteLength(item.code, 'utf8');
            if (size > limit) {
              this.error(
                `Chunk "${item.name}" (${(size / 1024).toFixed(1)} kB) exceeds the ${(limit / 1024).toFixed(0)} kB budget. Check for accidental static imports of lazy panels or heavy libraries.`,
              );
            }
          }
        },
      },
    ],
    resolve: { tsconfigPaths: true },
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
      },
    },
    build: {
      outDir: '../dist/client',
      emptyOutDir: true,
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
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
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
                name: 'vendor-state',
                test: /node_modules[\\/](@reduxjs|redux|react-redux|immer|reselect)[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
