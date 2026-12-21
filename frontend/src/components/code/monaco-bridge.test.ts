/**
 * @file 验证 Monaco 主题变量转换器与后端 LSP 诊断/语言映射纯逻辑。
 * @implementation 覆盖 CSS 颜色规范化、明暗主题判定、TS/JS 后端路由识别、文件扩展名语言映射与诊断 Marker 边界保护（零双重断言）。
 * @updated 2026-12-21T01:49:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildMonacoContextMenuCssVars,
  buildMonacoThemeData,
  hexWithAlpha,
  isDarkHex,
  normalizeCssColorToHex,
} from './monaco-theme-sync';
import {
  ATELIER_LSP_MARKER_OWNER,
  isBackendLspFile,
  mapFilePathToMonacoLanguage,
  mapLspDiagnosticsToMarkers,
  mapMonacoMarkersToLspDiagnostics,
  type MarkerSeverityLike,
} from './monaco-lsp-bridge';

test('monaco-theme-sync normalizes hex/rgb/rgba colors and builds light/dark theme data', () => {
  assert.equal(normalizeCssColorToHex('#abc', '#000000'), '#aabbcc');
  assert.equal(normalizeCssColorToHex('#112233', '#000000'), '#112233');
  assert.equal(normalizeCssColorToHex('#11223380', '#000000'), '#11223380');
  assert.equal(normalizeCssColorToHex('rgb(16, 32, 48)', '#000000'), '#102030');
  assert.equal(normalizeCssColorToHex('rgba(255, 0, 128, 0.5)', '#000000'), '#ff008080');
  assert.equal(normalizeCssColorToHex('', '#123456'), '#123456');

  assert.equal(hexWithAlpha('#2563eb', 0.5), '#2563eb80');
  assert.equal(isDarkHex('#111318'), true);
  assert.equal(isDarkHex('#ffffff'), false);

  const darkTheme = buildMonacoThemeData({
    isDark: true,
    background: '#111318',
    card: '#181b22',
    foreground: '#e5e7eb',
    muted: '#20242e',
    mutedForeground: '#9ca3af',
    border: '#2c3240',
    primary: '#60a5fa',
    destructive: '#f87171',
    warning: '#fbbf24',
  });
  assert.equal(darkTheme.base, 'vs-dark');
  assert.equal(darkTheme.colors['editor.background'], '#111318');
  assert.equal(darkTheme.colors['editorError.foreground'], '#f87171');
  assert.equal(darkTheme.colors['menu.background'], '#181b22');
  assert.equal(darkTheme.colors['menu.foreground'], '#e5e7eb');
  assert.equal(darkTheme.colors['menu.border'], '#2c3240');
  assert.ok(darkTheme.colors['menu.selectionBackground']);
  assert.ok(darkTheme.colors['widget.shadow']);

  const lightTheme = buildMonacoThemeData({
    isDark: false,
    background: '#ffffff',
    card: '#f8fafc',
    foreground: '#111827',
    muted: '#f1f5f9',
    mutedForeground: '#64748b',
    border: '#e2e8f0',
    primary: '#2563eb',
    destructive: '#dc2626',
    warning: '#d97706',
  });
  assert.equal(lightTheme.base, 'vs');
  assert.equal(lightTheme.colors['editor.background'], '#ffffff');
  assert.equal(lightTheme.colors['menu.background'], '#f8fafc');
  assert.equal(lightTheme.colors['menu.border'], '#e2e8f0');

  const menuVars = buildMonacoContextMenuCssVars({
    isDark: false,
    background: '#ffffff',
    card: '#f8fafc',
    foreground: '#111827',
    muted: '#f1f5f9',
    mutedForeground: '#64748b',
    border: '#e2e8f0',
    primary: '#2563eb',
    destructive: '#dc2626',
    warning: '#d97706',
  });
  assert.equal(menuVars['--vscode-menu-background'], '#f8fafc');
  assert.equal(menuVars['--vscode-menu-foreground'], '#111827');
  assert.equal(menuVars['--vscode-menu-border'], '#e2e8f0');
  assert.equal(menuVars['--vscode-cornerRadius-large'], '8px');
  assert.equal(menuVars['--vscode-strokeThickness'], '1px');
  assert.ok(menuVars['--vscode-shadow-lg']);
});

test('monaco-lsp-bridge routes TS/JS to backend LSP and maps diagnostics to Monaco markers', () => {
  assert.equal(isBackendLspFile('src/app.ts'), true);
  assert.equal(isBackendLspFile('src/App.tsx'), true);
  assert.equal(isBackendLspFile('scripts/build.mts'), true);
  assert.equal(isBackendLspFile('worker/index.mjs'), true);
  assert.equal(isBackendLspFile('services/ml/train.py'), true);
  assert.equal(isBackendLspFile('services/ml/types.pyi'), true);
  assert.equal(isBackendLspFile('cmd/server/main.go'), true);
  assert.equal(isBackendLspFile('crates/core/src/lib.rs'), true);
  assert.equal(isBackendLspFile('package.json'), false);
  assert.equal(isBackendLspFile('styles.css'), false);
  assert.equal(isBackendLspFile('index.html'), false);

  assert.equal(mapFilePathToMonacoLanguage('src/app.tsx'), 'typescript');
  assert.equal(mapFilePathToMonacoLanguage('src/mod.cjs'), 'javascript');
  assert.equal(mapFilePathToMonacoLanguage('tsconfig.json'), 'json');
  assert.equal(mapFilePathToMonacoLanguage('styles.scss'), 'scss');
  assert.equal(mapFilePathToMonacoLanguage('index.html'), 'html');
  assert.equal(mapFilePathToMonacoLanguage('README.md'), 'markdown');
  assert.equal(mapFilePathToMonacoLanguage('pkg/stubs.pyi'), 'python');
  assert.equal(mapFilePathToMonacoLanguage('cmd/main.go'), 'go');
  assert.equal(mapFilePathToMonacoLanguage('src/lib.rs'), 'rust');
  assert.equal(mapFilePathToMonacoLanguage('unknown.xyz'), 'plaintext');

  const fakeMonaco: MarkerSeverityLike = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
  };

  const markers = mapLspDiagnosticsToMarkers(fakeMonaco, [
    {
      path: 'src/app.ts',
      line: 3,
      column: 10,
      endLine: 3,
      endColumn: 10,
      severity: 'error',
      code: '2322',
      source: 'ts',
      message: "Type 'string' is not assignable to type 'number'.",
    },
    {
      path: 'src/app.ts',
      line: 7,
      column: 2,
      endLine: 7,
      endColumn: 12,
      severity: 'warning',
      message: 'Unused variable',
    },
  ]);

  assert.equal(markers.length, 2);
  assert.equal(markers[0]?.severity, 8);
  assert.equal(markers[0]?.startLineNumber, 3);
  assert.equal(markers[0]?.startColumn, 10);
  // Zero-width same-line range is clamped to at least 1 character wide for squiggle visibility.
  assert.equal(markers[0]?.endColumn, 11);
  assert.equal(markers[0]?.code, '2322');
  assert.equal(markers[0]?.source, 'ts');
  assert.equal(markers[1]?.severity, 4);
});

test('mapMonacoMarkersToLspDiagnostics maps client worker markers and excludes backend LSP owner', () => {
  const fakeMonaco: MarkerSeverityLike = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
  };
  const mapped = mapMonacoMarkersToLspDiagnostics(fakeMonaco, 'frontend/components.json', [
    {
      owner: 'json',
      severity: 4,
      code: '768',
      message: "Unable to load schema from 'https://ui.shadcn.com/schema.json'.",
      startLineNumber: 2,
      startColumn: 15,
      endLineNumber: 2,
      endColumn: 48,
    },
    {
      owner: ATELIER_LSP_MARKER_OWNER,
      severity: 8,
      message: 'Backend LSP error should be excluded to prevent feedback loop',
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: 2,
    },
  ]);

  assert.equal(mapped.length, 1);
  assert.equal(mapped[0]?.path, 'frontend/components.json');
  assert.equal(mapped[0]?.severity, 'warning');
  assert.equal(mapped[0]?.line, 2);
  assert.equal(mapped[0]?.column, 15);
  assert.equal(mapped[0]?.code, '768');
  assert.equal(mapped[0]?.source, 'json');
});
