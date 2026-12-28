/**
 * @file 初始化离线本地打包的裁剪版 Monaco 编辑器实例与 Worker 路由。
 * @implementation 通过 ./monaco/monaco-runtime 绑定离线裁剪版 monaco-editor（剔除未使用的 6.9MB ts.worker、monaco-lsp-client 与 diffEditor，保留全部语法高亮与核心 IDE 能力），使用标准 new Worker(new URL(..., import.meta.url)) 兼容 Vite 生产分包与 esbuild 测试打包。
 * @updated 2026-12-28T15:04:00-08:00
 */
import { monaco, type PrunedMonaco } from './monaco/monaco-runtime';
import { installMonacoContextMenuI18n } from './monaco-context-menu-i18n';
import { installAtelierPeekEnhancements } from './monaco-peek-layout';
import { syncAtelierMonacoTheme } from './monaco-theme-sync';
import { registerNicheMonacoLanguages } from './shiki-monaco';

let initialized = false;

export type { PrunedMonaco };

export function ensureMonacoConfigured(): PrunedMonaco {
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

  registerNicheMonacoLanguages(monaco);
  syncAtelierMonacoTheme(monaco);
  installAtelierPeekEnhancements();
  installMonacoContextMenuI18n();
  return monaco;
}
