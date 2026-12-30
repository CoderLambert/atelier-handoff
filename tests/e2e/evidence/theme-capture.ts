/**
 * @file 提供基于真实 UiTheme 契约（obsidian / midnight）的双主题切换校验与截屏取证。
 * @implementation 同步 localStorage、可选桌面主题 RPC 与 documentElement.dataset.theme，断言计算后背景色与 uiThemeBackgroundColors 预期明暗反差一致，等待双帧渲染稳定后保存并 attach 截图，随后恢复原主题。
 * @updated 2026-12-30T14:45:00+08:00
 */
import { expect, type Page, type TestInfo } from '@playwright/test';
import { DEFAULT_CAPTURE_THEMES, type ThemeCaptureList } from '#e2e/contracts/evidence.js';
import {
  defaultUiTheme,
  resolveUiTheme,
  uiThemeBackgroundColors,
  type UiTheme,
} from '#shared/desktop/ui/theme.js';

const UI_THEME_STORAGE_KEY = 'atelier.ui-theme.v1';

function hexToRgbTuple(hex: string): readonly [number, number, number] {
  const clean = hex.replace(/^#/, '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function parseCssRgb(value: string): readonly [number, number, number] | null {
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value);
  if (!match?.[1] || !match[2] || !match[3]) return null;
  return [
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
    Number.parseInt(match[3], 10),
  ];
}

async function applyUiThemeInPage(page: Page, theme: UiTheme): Promise<string> {
  return page.evaluate(
    async ({ nextTheme, storageKey }: { nextTheme: UiTheme; storageKey: string }) => {
      try {
        window.localStorage.setItem(storageKey, nextTheme);
      } catch {
        // Ignore storage-restricted contexts.
      }
      document.documentElement.dataset.theme = nextTheme;
      const rpc = (
        window as { atelierRpc?: { invoke?: (ch: string, payload?: unknown) => Promise<unknown> } }
      ).atelierRpc;
      if (rpc && typeof rpc.invoke === 'function') {
        try {
          await rpc.invoke('atelier-ui-theme:set', nextTheme);
        } catch {
          // Non-fatal in Web mode or stubbed contexts.
        }
      }
      await new Promise<void>((resolveFrame) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolveFrame());
        });
      });
      return getComputedStyle(document.body).backgroundColor;
    },
    { nextTheme: theme, storageKey: UI_THEME_STORAGE_KEY },
  );
}

export async function captureThemesEvidence(
  page: Page,
  testInfo: TestInfo,
  label: string,
  themes: ThemeCaptureList = DEFAULT_CAPTURE_THEMES,
): Promise<Readonly<Record<string, string>>> {
  const originalTheme = resolveUiTheme(
    await page.evaluate((storageKey: string) => {
      return document.documentElement.dataset.theme ?? window.localStorage.getItem(storageKey);
    }, UI_THEME_STORAGE_KEY),
  );

  const capturedPaths: Record<string, string> = {};
  const computedBackgrounds = new Map<UiTheme, string>();
  const slug = label.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();

  try {
    for (const theme of themes) {
      const computedBg = await applyUiThemeInPage(page, theme);
      computedBackgrounds.set(theme, computedBg);

      const expectedHex = uiThemeBackgroundColors[theme];
      const expectedRgb = hexToRgbTuple(expectedHex);
      const actualRgb = parseCssRgb(computedBg);
      expect(
        actualRgb,
        `Expected computed body background for theme "${theme}" to match ${expectedHex} (got "${computedBg}")`,
      ).toEqual(expectedRgb);

      const outputPath = testInfo.outputPath(`${slug}-${theme}.png`);
      await page.screenshot({ path: outputPath, fullPage: false });
      await testInfo.attach(`${label} [${theme}]`, {
        path: outputPath,
        contentType: 'image/png',
      });
      capturedPaths[theme] = outputPath;
    }

    if (computedBackgrounds.has('obsidian') && computedBackgrounds.has('midnight')) {
      expect(
        computedBackgrounds.get('obsidian'),
        'obsidian and midnight computed backgrounds must contrast distinctly',
      ).not.toBe(computedBackgrounds.get('midnight'));
    }
  } finally {
    await applyUiThemeInPage(page, originalTheme || defaultUiTheme);
  }

  return capturedPaths;
}
