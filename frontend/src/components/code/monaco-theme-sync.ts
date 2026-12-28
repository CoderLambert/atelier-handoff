/**
 * @file 将 Atelier 宿主 6 套内置明暗主题的语义 CSS 变量实时同步为 Monaco 编辑器主题。
 * @implementation 读取 documentElement 计算后的 --ui-* 令牌并安全规范化为 Monaco 要求的 #RRGGBB[AA] 十六进制色值，监听 class / data-theme / style 变更自动刷新，并将右键菜单所需的 --vscode-* 自定义属性同步到 :root 以穿透 Shadow DOM。
 * @updated 2026-12-23T08:59:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco/monaco-runtime';

export const ATELIER_MONACO_THEME_NAME = 'atelier-active';
export const MONACO_MENU_VARS_STYLE_ID = 'atelier-monaco-menu-vars';

export interface AtelierThemePalette {
  readonly isDark: boolean;
  readonly background: string;
  readonly card: string;
  readonly foreground: string;
  readonly muted: string;
  readonly mutedForeground: string;
  readonly border: string;
  readonly primary: string;
  readonly destructive: string;
  readonly warning: string;
}

const DARK_FALLBACK: AtelierThemePalette = {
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
};

const LIGHT_FALLBACK: AtelierThemePalette = {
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
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHexByte(n: number): string {
  return clampByte(n).toString(16).padStart(2, '0');
}

/**
 * Normalizes CSS color strings (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba()) to Monaco-safe #RRGGBB[AA].
 * Falls back to canvas 2D resolution in browser environments for oklch()/hsl() tokens.
 */
export function normalizeCssColorToHex(raw: string | null | undefined, fallback: string): string {
  const value = (raw ?? '').trim();
  if (!value) return fallback;

  const shortHex = /^#([0-9a-f]{3})$/iu.exec(value);
  if (shortHex?.[1]) {
    const [r, g, b] = shortHex[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }

  const fullHex = /^#([0-9a-f]{6}|[0-9a-f]{8})$/iu.exec(value);
  if (fullHex) {
    return value.toLowerCase();
  }

  const rgbMatch =
    /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/iu.exec(
      value,
    );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      const hex = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
      const alphaRaw = rgbMatch[4];
      if (!alphaRaw) return hex;
      const alpha = alphaRaw.endsWith('%')
        ? Number.parseFloat(alphaRaw) / 100
        : Number.parseFloat(alphaRaw);
      if (Number.isFinite(alpha) && alpha < 1) {
        return `${hex}${toHexByte(alpha * 255)}`;
      }
      return hex;
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#000000';
        ctx.fillStyle = value;
        const resolved = ctx.fillStyle;
        if (resolved.startsWith('#') && (resolved.length === 7 || resolved.length === 9)) {
          return resolved.toLowerCase();
        }
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillRect(0, 0, 1, 1);
        const pixel = ctx.getImageData(0, 0, 1, 1).data;
        const r = pixel[0] ?? 0;
        const g = pixel[1] ?? 0;
        const b = pixel[2] ?? 0;
        const a = pixel[3] ?? 255;
        if (a > 0) {
          const hex = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
          return a < 255 ? `${hex}${toHexByte(a)}` : hex;
        }
      }
    } catch {
      // Fall through to fallback color.
    }
  }

  return fallback;
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const base = normalizeCssColorToHex(hex, '#808080').slice(0, 7);
  return `${base}${toHexByte(Math.max(0, Math.min(1, alpha)) * 255)}`;
}

export function isDarkHex(hex: string): boolean {
  const clean = normalizeCssColorToHex(hex, '#ffffff').slice(1, 7);
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.5;
}

export function readAtelierThemePalette(root?: HTMLElement | null): AtelierThemePalette {
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!target || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return DARK_FALLBACK;
  }

  const styles = window.getComputedStyle(target);
  const themeAttr = (target.getAttribute('data-theme') ?? '').toLowerCase();
  const rawBg = styles.getPropertyValue('--ui-background').trim();
  const explicitDark =
    target.classList.contains('dark') || themeAttr === 'obsidian' || themeAttr === 'midnight';
  const explicitLight =
    themeAttr === 'classic' ||
    themeAttr === 'parchment' ||
    themeAttr === 'nordic' ||
    themeAttr === 'rose';

  const bgCandidate = normalizeCssColorToHex(
    rawBg,
    explicitDark ? DARK_FALLBACK.background : LIGHT_FALLBACK.background,
  );
  const isDark = explicitDark ? true : explicitLight ? false : isDarkHex(bgCandidate);
  const fb = isDark ? DARK_FALLBACK : LIGHT_FALLBACK;

  return {
    isDark,
    background: normalizeCssColorToHex(rawBg, fb.background),
    card: normalizeCssColorToHex(styles.getPropertyValue('--ui-card'), fb.card),
    foreground: normalizeCssColorToHex(styles.getPropertyValue('--ui-foreground'), fb.foreground),
    muted: normalizeCssColorToHex(styles.getPropertyValue('--ui-muted'), fb.muted),
    mutedForeground: normalizeCssColorToHex(
      styles.getPropertyValue('--ui-muted-foreground'),
      fb.mutedForeground,
    ),
    border: normalizeCssColorToHex(styles.getPropertyValue('--ui-border'), fb.border),
    primary: normalizeCssColorToHex(styles.getPropertyValue('--ui-primary'), fb.primary),
    destructive: normalizeCssColorToHex(
      styles.getPropertyValue('--ui-destructive'),
      fb.destructive,
    ),
    warning: normalizeCssColorToHex(styles.getPropertyValue('--ui-warning'), fb.warning),
  };
}

export function buildMonacoThemeData(
  palette: AtelierThemePalette,
): Monaco.editor.IStandaloneThemeData {
  return {
    base: palette.isDark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: palette.mutedForeground.slice(1, 7), fontStyle: 'italic' },
      { token: 'type.identifier', foreground: palette.isDark ? '4ec9b0' : '267f99' },
      { token: 'attribute.name', foreground: palette.isDark ? '9cdcfe' : 'e50000' },
      { token: 'tag', foreground: palette.isDark ? '569cd6' : '800000' },
      { token: 'regexp', foreground: palette.isDark ? 'd16969' : '811f3f' },
    ],
    colors: {
      'editor.background': palette.background,
      'editor.foreground': palette.foreground,
      'editorLineNumber.foreground': palette.mutedForeground,
      'editorLineNumber.activeForeground': palette.foreground,
      'editorCursor.foreground': palette.primary,
      'editor.lineHighlightBackground': hexWithAlpha(palette.muted, palette.isDark ? 0.55 : 0.7),
      'editor.selectionBackground': hexWithAlpha(palette.primary, palette.isDark ? 0.28 : 0.2),
      'editor.inactiveSelectionBackground': hexWithAlpha(
        palette.primary,
        palette.isDark ? 0.14 : 0.12,
      ),
      'editorWidget.background': palette.card,
      'editorWidget.foreground': palette.foreground,
      'editorWidget.border': palette.border,
      'editorHoverWidget.background': palette.card,
      'editorHoverWidget.border': palette.border,
      'editorSuggestWidget.background': palette.card,
      'editorSuggestWidget.border': palette.border,
      'editorSuggestWidget.selectedBackground': hexWithAlpha(palette.primary, 0.22),
      'menu.background': palette.card,
      'menu.foreground': palette.foreground,
      'menu.border': palette.border,
      'menu.selectionBackground': hexWithAlpha(palette.primary, palette.isDark ? 0.24 : 0.14),
      'menu.selectionForeground': palette.foreground,
      'menu.separatorBackground': palette.border,
      'list.hoverBackground': hexWithAlpha(palette.primary, palette.isDark ? 0.2 : 0.12),
      'list.hoverForeground': palette.foreground,
      'list.activeSelectionBackground': hexWithAlpha(palette.primary, palette.isDark ? 0.26 : 0.16),
      'list.activeSelectionForeground': palette.foreground,
      'dropdown.background': palette.card,
      'dropdown.foreground': palette.foreground,
      'dropdown.border': palette.border,
      'widget.shadow': palette.isDark ? '#00000080' : '#0f172a26',
      'editorGutter.background': palette.background,
      'editorError.foreground': palette.destructive,
      'editorWarning.foreground': palette.warning,
      'editorBracketMatch.border': hexWithAlpha(palette.primary, 0.65),
      'peekView.border': palette.border,
      'peekViewTitle.background': palette.muted,
      'peekViewTitleLabel.foreground': palette.foreground,
      'peekViewTitleDescription.foreground': palette.mutedForeground,
      'peekViewEditor.background': palette.card,
      'peekViewEditorGutter.background': palette.card,
      'peekViewEditor.matchHighlightBackground': hexWithAlpha(
        palette.primary,
        palette.isDark ? 0.32 : 0.2,
      ),
      'peekViewEditor.matchHighlightBorder': hexWithAlpha(
        palette.primary,
        palette.isDark ? 0.62 : 0.45,
      ),
      'peekViewResult.background': palette.background,
      'peekViewResult.fileForeground': palette.foreground,
      'peekViewResult.lineForeground': palette.mutedForeground,
      'peekViewResult.matchHighlightBackground': hexWithAlpha(
        palette.primary,
        palette.isDark ? 0.3 : 0.18,
      ),
      'peekViewResult.selectionBackground': hexWithAlpha(
        palette.primary,
        palette.isDark ? 0.24 : 0.14,
      ),
      'peekViewResult.selectionForeground': palette.foreground,
      'badge.background': hexWithAlpha(palette.primary, palette.isDark ? 0.26 : 0.14),
      'badge.foreground': palette.primary,
      'scrollbarSlider.background': hexWithAlpha(palette.mutedForeground, 0.22),
      'scrollbarSlider.hoverBackground': hexWithAlpha(palette.mutedForeground, 0.38),
      'scrollbarSlider.activeBackground': hexWithAlpha(palette.mutedForeground, 0.52),
    },
  };
}

/**
 * Builds `:root` CSS custom properties required by Monaco's Shadow-DOM context menu.
 * With `fixedOverflowWidgets: true`, Monaco mounts `.shadow-root-host` directly under
 * `document.body` outside `.monaco-editor`, so document-scoped `.monaco-component`
 * variables cannot pierce the ShadowRoot unless inherited from `:root`.
 */
export function buildMonacoContextMenuCssVars(
  palette: AtelierThemePalette,
): Record<string, string> {
  const selectionBg = hexWithAlpha(palette.primary, palette.isDark ? 0.24 : 0.14);
  const shadowColor = palette.isDark ? '#00000080' : '#0f172a26';
  const shadowLg = palette.isDark ? '0 8px 24px #0000008c' : '0 8px 24px #0f172a24';

  return {
    '--vscode-menu-background': palette.card,
    '--vscode-menu-foreground': palette.foreground,
    '--vscode-menu-border': palette.border,
    '--vscode-menu-selectionBackground': selectionBg,
    '--vscode-menu-selectionForeground': palette.foreground,
    '--vscode-menu-selectionBorder': 'transparent',
    '--vscode-menu-separatorBackground': palette.border,
    '--vscode-editorWidget-border': palette.border,
    '--vscode-widget-shadow': shadowColor,
    '--vscode-shadow-lg': shadowLg,
    '--vscode-disabledForeground': hexWithAlpha(palette.mutedForeground, 0.6),
    '--vscode-descriptionForeground': palette.mutedForeground,
    '--vscode-cornerRadius-large': '8px',
    '--vscode-cornerRadius-medium': '4px',
    '--vscode-strokeThickness': '1px',
    '--vscode-fontSize-label2': '12px',
    '--vscode-fontWeight-regular': '400',
  };
}

export function applyMonacoContextMenuCssVars(
  palette: AtelierThemePalette,
  doc?: Document | null,
): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!targetDoc?.head) return;

  const vars = buildMonacoContextMenuCssVars(palette);
  const declarations = Object.entries(vars)
    .map(([key, value]) => `  ${key}: ${value};`)
    .join('\n');
  const cssText = `:root {\n${declarations}\n}`;

  let styleEl = targetDoc.getElementById(MONACO_MENU_VARS_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = targetDoc.createElement('style');
    styleEl.id = MONACO_MENU_VARS_STYLE_ID;
    targetDoc.head.appendChild(styleEl);
  }
  if (styleEl.textContent !== cssText) {
    styleEl.textContent = cssText;
  }
}

export function syncAtelierMonacoTheme(monaco: PrunedMonaco): void {
  const palette = readAtelierThemePalette();
  applyMonacoContextMenuCssVars(palette);
  monaco.editor.defineTheme(ATELIER_MONACO_THEME_NAME, buildMonacoThemeData(palette));
  monaco.editor.setTheme(ATELIER_MONACO_THEME_NAME);
}

export function observeAtelierMonacoTheme(monaco: PrunedMonaco): () => void {
  syncAtelierMonacoTheme(monaco);
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => undefined;
  }
  let rafId: number | null = null;
  const scheduleSync = () => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      syncAtelierMonacoTheme(monaco);
    });
  };
  const observer = new MutationObserver(scheduleSync);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  });
  return () => {
    observer.disconnect();
    if (rafId !== null) window.cancelAnimationFrame(rafId);
  };
}
