/**
 * @file 初始化离线本地打包的 Monaco 编辑器实例与 Worker 路由。
 * @implementation 强制通过 @monaco-editor/react 的 loader.config({ monaco }) 绑定本地模块（零 CDN 请求），使用标准 new Worker(new URL(..., import.meta.url)) 兼容 Vite 生产分包与 esbuild 测试打包，并禁用内置 TS/JS 语义校验以避免与后端 TS7 LSP 诊断冲突。
 * @updated 2026-12-20T17:16:00-08:00
 */
import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import { syncAtelierMonacoTheme } from './monaco-theme-sync';

let initialized = false;

export function ensureMonacoConfigured(): typeof monaco {
  if (initialized) return monaco;
  initialized = true;

  Object.defineProperty(globalThis, 'MonacoEnvironment', {
    configurable: true,
    writable: true,
    value: {
      getWorker(_moduleId: string, label: string): Worker {
        if (label === 'json') {
          return new Worker(
            new URL('monaco-editor/language/json/json.worker.js', import.meta.url),
            { type: 'module' },
          );
        }
        if (label === 'css' || label === 'scss' || label === 'less') {
          return new Worker(new URL('monaco-editor/language/css/css.worker.js', import.meta.url), {
            type: 'module',
          });
        }
        if (label === 'html' || label === 'handlebars' || label === 'razor') {
          return new Worker(
            new URL('monaco-editor/language/html/html.worker.js', import.meta.url),
            { type: 'module' },
          );
        }
        // TS/JS semantic & syntax validation is served exclusively by Atelier's backend TS LSP.
        return new Worker(new URL('monaco-editor/editor/editor.worker.js', import.meta.url), {
          type: 'module',
        });
      },
    },
  });

  loader.config({ monaco });

  // Disable Monaco's built-in TS/JS diagnostics so backend LSP diagnostics are the single source of truth.
  monaco.typescript.typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: true,
    noSyntaxValidation: true,
    noSuggestionDiagnostics: true,
  });
  monaco.typescript.javascriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: true,
    noSyntaxValidation: true,
    noSuggestionDiagnostics: true,
  });

  syncAtelierMonacoTheme(monaco);
  return monaco;
}
