/**
 * @file 初始化离线本地打包的 Monaco 编辑器实例与 Worker 路由。
 * @implementation 强制通过 @monaco-editor/react 的 loader.config({ monaco }) 绑定本地模块（零 CDN 请求），使用标准 new Worker(new URL(..., import.meta.url)) 兼容 Vite 生产分包与 esbuild 测试打包，并关闭内置 TS/JS 语言服务（保留词法高亮）以避免与后端 TS7 LSP 冲突或暴露无 ts.worker 支撑的失效菜单项。
 * @updated 2026-12-23T08:59:00-08:00
 */
import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import { installMonacoContextMenuI18n } from './monaco-context-menu-i18n';
import { installAtelierPeekEnhancements } from './monaco-peek-layout';
import { syncAtelierMonacoTheme } from './monaco-theme-sync';
import { registerNicheMonacoLanguages } from './shiki-monaco';

let initialized = false;

const DISABLED_BUILTIN_TS_MODE_CONFIG: monaco.typescript.ModeConfiguration = {
  completionItems: false,
  hovers: false,
  documentSymbols: false,
  definitions: false,
  references: false,
  documentHighlights: false,
  rename: false,
  diagnostics: false,
  documentRangeFormattingEdits: false,
  signatureHelp: false,
  onTypeFormattingEdits: false,
  codeActions: false,
  inlayHints: false,
};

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

  // Disable Monaco's built-in TS/JS language service providers (diagnostics, rename, formatting, etc.)
  // because Atelier serves TS/JS semantics via the backend LSP instead of Monaco's ts.worker.
  // Monarch syntax highlighting remains active.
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
  monaco.typescript.typescriptDefaults.setModeConfiguration(DISABLED_BUILTIN_TS_MODE_CONFIG);
  monaco.typescript.javascriptDefaults.setModeConfiguration(DISABLED_BUILTIN_TS_MODE_CONFIG);

  registerNicheMonacoLanguages(monaco);
  syncAtelierMonacoTheme(monaco);
  installAtelierPeekEnhancements();
  installMonacoContextMenuI18n();
  return monaco;
}
