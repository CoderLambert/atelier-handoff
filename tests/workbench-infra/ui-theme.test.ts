/**
 * @file 验证界面多套主题皮肤切换与存储逻辑。
 * @implementation 验证黑曜工作室、工坊经典、暖纸书卷、冰川冷白、晨曦蔷薇与深空墨夜等主题类型解析、默认值、桌面 profile 持久化与 IPC 契约，并通过 readResolvedCss 校验拆分后的完整主题样式表。
 * @updated 2026-12-27T20:54:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  allUiThemes,
  defaultUiTheme,
  desktopUiThemeChannels,
  desktopUiThemeGetSchema,
  desktopUiThemeResultSchema,
  desktopUiThemeSetSchema,
  resolveUiTheme,
  uiThemeBackgroundColors,
  uiThemeSchema,
} from '../../shared/desktop/ui-theme.js';
import {
  desktopUiThemeFilename,
  DesktopUiThemePreferences,
  loadDesktopUiTheme,
} from '../../desktop/host/preferences/theme.mjs';
import { readResolvedCss } from '../../frontend/src/test-utils/read-resolved-css.js';

async function withProfile(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-ui-theme-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('theme service resolves valid themes and falls back to default', () => {
  assert.equal(defaultUiTheme, 'obsidian');
  assert.equal(resolveUiTheme('classic'), 'classic');
  assert.equal(resolveUiTheme('parchment'), 'parchment');
  assert.equal(resolveUiTheme('nordic'), 'nordic');
  assert.equal(resolveUiTheme('rose'), 'rose');
  assert.equal(resolveUiTheme('midnight'), 'midnight');
  assert.equal(resolveUiTheme('obsidian'), 'obsidian');
  assert.equal(resolveUiTheme('unknown'), 'obsidian');
  assert.equal(resolveUiTheme(null), 'obsidian');
  assert.equal(resolveUiTheme(undefined), 'obsidian');
  assert.equal(allUiThemes.length, 6);
});

test('native window background colors match every theme in the renderer stylesheet', () => {
  const stylesheet = readResolvedCss(
    fileURLToPath(new URL('../../frontend/src/styles.css', import.meta.url)),
  );
  assert.deepEqual(Object.keys(uiThemeBackgroundColors), [...allUiThemes]);
  for (const theme of allUiThemes) {
    const color = stylesheet.match(
      new RegExp(`--ui-theme-${theme}-background:\\s*(#[a-f0-9]{6});`, 'i'),
    )?.[1];
    assert.equal(uiThemeBackgroundColors[theme], color, theme);
  }
});

test('desktop theme IPC channels and schemas validate payloads', () => {
  assert.equal(desktopUiThemeChannels.get, 'atelier-ui-theme:get');
  assert.equal(desktopUiThemeChannels.set, 'atelier-ui-theme:set');
  assert.equal(desktopUiThemeGetSchema.parse(undefined), undefined);
  assert.equal(desktopUiThemeGetSchema.safeParse({}).success, false);

  for (const theme of allUiThemes) {
    assert.equal(desktopUiThemeSetSchema.parse(theme), theme);
    assert.equal(desktopUiThemeResultSchema.parse(theme), theme);
    assert.equal(uiThemeSchema.parse(theme), theme);
  }
  assert.equal(desktopUiThemeSetSchema.safeParse('invalid-theme').success, false);
});

test('desktop theme preference persists in user profile across loads', async () => {
  await withProfile(async (directory) => {
    // 初始不存在时回到默认主题
    assert.equal(await loadDesktopUiTheme(directory), 'obsidian');

    const preferences = new DesktopUiThemePreferences(directory);
    await preferences.load();
    assert.equal(preferences.get(), 'obsidian');

    // 切换到 parchment
    await preferences.set('parchment');
    assert.equal(preferences.get(), 'parchment');

    // 重新载入检查磁盘持久化文件
    const contents = JSON.parse(await readFile(join(directory, desktopUiThemeFilename), 'utf8'));
    assert.deepEqual(contents, { formatVersion: 1, theme: 'parchment' });

    const reloaded = new DesktopUiThemePreferences(directory);
    await reloaded.load();
    assert.equal(reloaded.get(), 'parchment');

    // 切换到 midnight
    await reloaded.set('midnight');
    assert.equal(reloaded.get(), 'midnight');
    assert.equal(await loadDesktopUiTheme(directory), 'midnight');
  });
});

test('base focus styles replace browser default outlines on focusable regions and tabindex elements', () => {
  const stylesheet = readResolvedCss(
    fileURLToPath(new URL('../../frontend/src/styles.css', import.meta.url)),
  );
  assert.match(
    stylesheet,
    /:where\([^)]*\[tabindex\]:not\(\[tabindex='-1'\]\)[^)]*\):focus-visible\s*\{[^}]*outline:\s*1\.5px solid color-mix\(in srgb, var\(--ui-ring\)/,
  );
  assert.match(
    stylesheet,
    /:where\(\[tabindex='-1'\]\):focus,\s*:where\(\[tabindex\]\):focus:not\(:focus-visible\)\s*\{[^}]*outline:\s*none;/,
  );
  assert.match(
    stylesheet,
    /:where\(\[role='region'\]\[tabindex\]\):focus-visible\s*\{[^}]*outline:\s*none;[^}]*box-shadow:\s*inset 0 0 0 1px color-mix\(in srgb, var\(--ui-ring\)/,
  );
});

test('chat message and composer widths scale fluidly on wide screens with current widths as floor', () => {
  const tokensCss = readResolvedCss(
    fileURLToPath(new URL('../../frontend/src/styles/tokens.css', import.meta.url)),
  );
  const screenCss = readResolvedCss(
    fileURLToPath(new URL('../../frontend/src/styles/conversation.css', import.meta.url)),
  );
  const chatCss = readResolvedCss(
    fileURLToPath(
      new URL('../../frontend/src/features/chat/styles/conversation.css', import.meta.url),
    ),
  );
  const composerCss = readResolvedCss(
    fileURLToPath(new URL('../../frontend/src/features/chat/styles/composer.css', import.meta.url)),
  );
  const runProgressCss = readResolvedCss(
    fileURLToPath(
      new URL('../../frontend/src/features/chat/styles/run-progress.css', import.meta.url),
    ),
  );

  assert.match(tokensCss, /--chat-screen-max-width:\s*clamp\(1040px,\s*\d+%,\s*\d+px\);/);
  assert.match(tokensCss, /--chat-content-max-width:\s*clamp\(780px,\s*\d+%,\s*\d+px\);/);
  assert.match(
    screenCss,
    /\.conversation-screen\s*\{[^}]*max-width:\s*var\(--chat-screen-max-width\);/,
  );
  assert.match(
    chatCss,
    /\.chat-conversation \.message-thread\s*\{[^}]*max-width:\s*var\(--chat-content-max-width\);/,
  );
  assert.match(chatCss, /\.chat-conversation \.message-text\s*\{[^}]*max-inline-size:\s*100%;/);
  assert.match(
    composerCss,
    /\.chat-composer \.composer-box\s*\{[^}]*max-width:\s*var\(--chat-content-max-width\);/,
  );
  assert.match(
    runProgressCss,
    /\.chat-conversation \.run-progress\s*\{[^}]*max-inline-size:\s*100%;/,
  );
});

test('chat markdown code blocks and tables enforce single-frame tokens, layout, overlay clearance, and responsive rules', () => {
  const chatCss = readResolvedCss(
    fileURLToPath(
      new URL('../../frontend/src/features/chat/styles/conversation.css', import.meta.url),
    ),
  );
  const turnNavCss = readResolvedCss(
    fileURLToPath(new URL('../../frontend/src/features/chat/styles/turn-nav.css', import.meta.url)),
  );

  // Design tokens derived from --ui-*
  assert.match(chatCss, /--md-block-radius:\s*8px;/);
  assert.match(chatCss, /--md-block-gap:\s*14px;/);
  assert.match(chatCss, /--md-block-border:\s*var\(--ui-border\);/);
  assert.match(chatCss, /--md-block-divider:\s*var\(--ui-border-subtle\);/);
  assert.match(
    chatCss,
    /--md-header-bg:\s*color-mix\(in srgb,\s*var\(--ui-muted\) 72%,\s*var\(--ui-card\)\);/,
  );
  assert.match(
    chatCss,
    /--md-row-hover-bg:\s*color-mix\(in srgb,\s*var\(--ui-accent\) 45%,\s*transparent\);/,
  );

  // Single-frame code block: outer border only, zero inner padding/border/shadow
  assert.match(
    chatCss,
    /\.chat-markdown \[data-streamdown='code-block'\]\s*\{[^}]*padding:\s*0;[^}]*border:\s*1px solid var\(--md-block-border\);[^}]*border-radius:\s*var\(--md-block-radius\);[^}]*box-shadow:\s*none;/,
  );
  assert.match(
    chatCss,
    /\.chat-markdown \[data-streamdown='code-block-body'\]\s*\{[^}]*border:\s*0;[^}]*border-radius:\s*0;/,
  );

  // Single-frame table: outer border only, inner scroll wrapper border/radius cleared, first column min-width
  assert.match(
    chatCss,
    /\.chat-markdown \[data-streamdown='table-wrapper'\]\s*\{[^}]*padding:\s*0;[^}]*border:\s*1px solid var\(--md-block-border\);[^}]*border-radius:\s*var\(--md-block-radius\);/,
  );
  assert.match(
    chatCss,
    /\.chat-markdown \[data-streamdown='table-wrapper'\] > div\s*\{[^}]*border:\s*0;[^}]*border-radius:\s*0;/,
  );
  assert.match(
    chatCss,
    /\.chat-markdown \[data-streamdown='table-wrapper'\] tbody td:first-child\s*\{[^}]*min-width:\s*120px;/,
  );
  assert.match(
    chatCss,
    /\.chat-markdown \[data-streamdown='table-wrapper'\] tbody tr:last-child td\s*\{[^}]*border-bottom:\s*0;/,
  );

  // Overlay clearance: bottom padding cushion, sticky scroll-to-bottom at 12px, TurnNavigator z-index >= 4
  assert.match(chatCss, /\.chat-conversation \.message-thread\s*\{[^}]*padding:\s*8px 0 16px;/);
  assert.match(chatCss, /\.chat-conversation \.new-messages\s*\{[^}]*bottom:\s*12px;/);
  assert.match(turnNavCss, /\.chat-turn-nav-anchor\s*\{[^}]*z-index:\s*4;/);

  // Responsive breakpoint (< 768px) and reduced motion
  assert.match(chatCss, /@media \(max-width:\s*767px\)\s*\{[\s\S]*border-radius:\s*6px;/);
  assert.match(chatCss, /@media \(prefers-reduced-motion:\s*reduce\)/);
});
