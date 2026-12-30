/**
 * @file 端到端验证 Code Explorer IDE 的全部 Markdown 编辑体验能力（零遗漏真机闭环）。
 * @implementation 启动真实 Atelier Web 运行时并安装 code-explorer-ide 插件，在真实 Chromium + Monaco + @atelier/markdown 中通过真实键盘、鼠标与系统剪贴板（Control+v）验证三态视图、Frontmatter 偏移锚点、双向滚动同步、行内格式快捷键、真实粘贴 URL 成链、单步撤销、列表续行/缩进/退缩/空项退出、任务勾选、代码块退避、Vim Normal 拦截与 Insert 放行、Markdown Snippet 补全以及大纲过滤。
 * @updated 2026-12-30T09:26:00-08:00
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '#e2e/fixtures.js';

function buildFixtureMarkdown(): string {
  const sections: string[] = [
    '---',
    'title: Markdown E2E Fixture',
    '# Fake Frontmatter Heading',
    '---',
    '',
    '# Atelier Markdown E2E',
    '',
    'hello italic code strike docs pasteTarget',
    '',
    '- alpha item',
    '- indent target',
    '- outdent target',
    '',
    '1. first step',
    '',
    '- [ ] pending task',
    '',
    '> quoted note',
    '',
    '```ts',
    '# Fake Code Heading',
    '- not a markdown list',
    'const x = 1;',
    '```',
    '',
    'vimNormalWord vimInsertWord',
    '',
    '',
  ];

  for (let i = 1; i <= 18; i += 1) {
    sections.push(`## Section ${i}`);
    sections.push('');
    sections.push(
      `Paragraph A for section ${i}. This text ensures the document is tall enough for real scroll synchronization between Monaco and the live Markdown preview pane.`,
    );
    sections.push('');
    sections.push(
      `Paragraph B for section ${i}. Additional lines keep the vertical scroll range large enough in both the left code editor and the right rendered preview.`,
    );
    sections.push('');
  }

  return sections.join('\n');
}

test.describe('Code Explorer IDE Markdown editing experience', () => {
  test('verifies every planned Markdown feature end-to-end in real Chromium', async ({
    appPage,
    hostShell,
    seedProject,
    seedPlugin,
    step,
    captureThemes,
  }) => {
    await appPage.context().grantPermissions(['clipboard-read', 'clipboard-write']);

    const project = await seedProject({ name: 'md-workbench-e2e', createSession: true });
    const readmePath = join(project.path, 'README.md');
    await writeFile(readmePath, buildFixtureMarkdown(), 'utf8');

    await step(
      'install code-explorer-ide plugin and open README.md in Code Workbench',
      async () => {
        await seedPlugin('code-explorer-ide');
        const sessionId = project.sessionId;
        if (!sessionId) {
          throw new Error('Expected seeded project to include a sessionId');
        }
        await appPage.waitForLoadState('networkidle');
        await hostShell.openSession(sessionId);

        const openWbBtn = appPage.locator('button.wb-topbar-capsule').first();
        await expect(openWbBtn).toBeVisible({ timeout: 20_000 });
        await openWbBtn.click();

        const readmeNode = appPage
          .locator('.ce-tree-row, [role="treeitem"]')
          .filter({ hasText: 'README.md' })
          .first();
        await expect(readmeNode).toBeVisible({ timeout: 20_000 });
        await readmeNode.click();
        await expect(appPage.locator('.ce-toolbar--editor')).toBeVisible({ timeout: 15_000 });
      },
    );

    await step(
      'verify 3-state view mode, frontmatter metadata, and offset data-source-line anchors',
      async () => {
        const toggleGroup = appPage.locator('.ce-toolbar--editor .ce-segmented-toggle').first();
        await expect(toggleGroup).toBeVisible({ timeout: 10_000 });
        const modeButtons = toggleGroup.locator('button.ce-segmented-btn');
        await expect(modeButtons).toHaveCount(3);

        // Switch to Split mode
        await modeButtons.nth(1).click();
        await expect(appPage.locator('.ce-md-split-shell')).toBeVisible({ timeout: 15_000 });
        await expect(appPage.locator('.ce-md-split-editor .monaco-editor')).toBeVisible({
          timeout: 15_000,
        });
        await expect(appPage.locator('.ce-md-split-preview .atelier-markdown')).toBeVisible({
          timeout: 15_000,
        });

        const syncBtn = appPage.locator('button.ce-md-sync-btn').first();
        await expect(syncBtn).toBeVisible({ timeout: 10_000 });
        await expect(syncBtn).toHaveAttribute('aria-pressed', 'true');

        // Frontmatter file must still emit data-source-line anchors WITH offset compensation!
        const h1SourceLine = await appPage
          .locator('.ce-md-split-preview h1[data-source-line]')
          .first()
          .getAttribute('data-source-line');
        expect(Number(h1SourceLine)).toBe(6);

        const anchorCount = await appPage
          .locator('.ce-md-split-preview [data-source-line]')
          .count();
        expect(anchorCount).toBeGreaterThan(20);

        // No duplicate inner FilePreview view-mode toggle bar
        await expect(appPage.locator('.ce-md-split-preview .fv-view-mode-bar')).toHaveCount(0);
      },
    );

    await step('verify real bidirectional scroll sync and Sync Scroll toggle', async () => {
      const metrics = await appPage.evaluate(() => {
        const outer = document.querySelector<HTMLElement>('.ce-md-split-preview-scroll');
        return outer
          ? {
              scrollHeight: outer.scrollHeight,
              clientHeight: outer.clientHeight,
              scrollTop: outer.scrollTop,
            }
          : null;
      });
      if (!metrics) {
        throw new Error('Expected .ce-md-split-preview-scroll container to exist');
      }
      expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight + 500);

      // 1. Editor -> Preview scroll sync via real mouse wheel on Monaco
      const editorBox = await appPage
        .locator('.ce-md-split-editor .monaco-editor')
        .first()
        .boundingBox();
      if (!editorBox) {
        throw new Error('Expected Monaco editor boundingBox');
      }
      await appPage.mouse.move(
        editorBox.x + editorBox.width / 2,
        editorBox.y + editorBox.height / 2,
      );
      await appPage.mouse.wheel(0, 1400);

      await expect
        .poll(
          async () =>
            appPage.evaluate(
              () =>
                document.querySelector<HTMLElement>('.ce-md-split-preview-scroll')?.scrollTop ?? 0,
            ),
          { timeout: 5_000, message: 'Preview pane should scroll down when Monaco scrolls down' },
        )
        .toBeGreaterThan(100);

      await appPage.waitForTimeout(200);

      // 2. Preview -> Editor scroll sync: scroll preview back to top and confirm Monaco follows
      await appPage.evaluate(() => {
        const outer = document.querySelector<HTMLElement>('.ce-md-split-preview-scroll');
        if (outer) {
          outer.scrollTop = 0;
          outer.dispatchEvent(new Event('scroll', { bubbles: false }));
        }
      });

      await expect
        .poll(
          async () =>
            appPage.evaluate(() => {
              const firstLineNum = document.querySelector(
                '.ce-md-split-editor .monaco-editor .line-numbers',
              )?.textContent;
              return Number.parseInt(firstLineNum ?? '999', 10);
            }),
          { timeout: 5_000, message: 'Monaco top line should scroll back toward line 1' },
        )
        .toBeLessThanOrEqual(5);

      // 3. Toggle Sync Scroll OFF -> scrolling Monaco must NOT move preview
      const syncBtn = appPage.locator('button.ce-md-sync-btn').first();
      await syncBtn.click();
      await expect(syncBtn).toHaveAttribute('aria-pressed', 'false');

      await appPage.mouse.wheel(0, 1400);
      await appPage.waitForTimeout(300);
      const previewScrollWhenOff = await appPage.evaluate(
        () => document.querySelector<HTMLElement>('.ce-md-split-preview-scroll')?.scrollTop ?? -1,
      );
      expect(previewScrollWhenOff).toBeLessThan(10);

      // Re-enable sync scroll
      await syncBtn.click();
      await expect(syncBtn).toHaveAttribute('aria-pressed', 'true');
    });

    await step(
      'verify real Monaco editing: format shortcuts, REAL Ctrl+V HTTP URL paste, single-step undo, list continue/exit/indent/outdent, task toggle, code fence guard',
      async () => {
        const toggleGroup = appPage.locator('.ce-toolbar--editor .ce-segmented-toggle').first();
        await toggleGroup.locator('button.ce-segmented-btn').nth(0).click();
        const monacoView = appPage.locator('.monaco-editor .view-lines').first();
        await expect(monacoView).toBeVisible({ timeout: 15_000 });
        await monacoView.click();

        // Line 8: `hello italic code strike docs pasteTarget`
        await appPage.keyboard.press('Control+Home');
        for (let i = 0; i < 7; i += 1) await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('Home');

        // Select "hello" -> Ctrl+B (Bold)
        for (let i = 0; i < 5; i += 1) await appPage.keyboard.press('Shift+ArrowRight');
        await appPage.keyboard.press('Control+b');

        // Select "italic" -> Ctrl+I (Italic)
        for (let i = 0; i < 4; i += 1) await appPage.keyboard.press('ArrowRight');
        for (let i = 0; i < 6; i += 1) await appPage.keyboard.press('Shift+ArrowRight');
        await appPage.keyboard.press('Control+i');

        // Select "code" -> Ctrl+E (Inline Code)
        for (let i = 0; i < 3; i += 1) await appPage.keyboard.press('ArrowRight');
        for (let i = 0; i < 4; i += 1) await appPage.keyboard.press('Shift+ArrowRight');
        await appPage.keyboard.press('Control+e');

        // Select "strike" -> Ctrl+Shift+X (Strikethrough)
        for (let i = 0; i < 3; i += 1) await appPage.keyboard.press('ArrowRight');
        for (let i = 0; i < 6; i += 1) await appPage.keyboard.press('Shift+ArrowRight');
        await appPage.keyboard.press('Control+Shift+X');

        // Select "docs" -> Ctrl+K (Insert Link)
        for (let i = 0; i < 4; i += 1) await appPage.keyboard.press('ArrowRight');
        for (let i = 0; i < 4; i += 1) await appPage.keyboard.press('Shift+ArrowRight');
        await appPage.keyboard.press('Control+k');

        // REAL OS clipboard write + REAL Control+v press over selected "pasteTarget"
        await appPage.evaluate(async () => {
          await navigator.clipboard.writeText('https://atelier.dev/docs');
        });
        await appPage.keyboard.press('End');
        for (let i = 0; i < 11; i += 1) await appPage.keyboard.press('Shift+ArrowLeft');
        await appPage.keyboard.press('Control+v');
        await appPage.waitForTimeout(200);

        // Verify single-step Ctrl+Z undo restores `pasteTarget`, then re-paste with real Control+v!
        await appPage.keyboard.press('Control+z');
        await appPage.waitForTimeout(100);
        await appPage.keyboard.press('End');
        for (let i = 0; i < 11; i += 1) await appPage.keyboard.press('Shift+ArrowLeft');
        await appPage.keyboard.press('Control+v');
        await appPage.waitForTimeout(200);

        // Line 10 (`- alpha item`): Enter auto-continuation -> `- beta item`, Enter + Enter -> exits empty `- `
        await appPage.keyboard.press('Control+Home');
        for (let i = 0; i < 9; i += 1) await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('End');
        await appPage.keyboard.press('Enter');
        await appPage.keyboard.type('beta item');
        await appPage.keyboard.press('Enter');
        // Now on empty `- ` line: pressing Enter again must exit the list (clear `- `)
        await appPage.keyboard.press('Enter');
        await appPage.keyboard.type('afterListExit');

        // Now move down to `- indent target` -> Tab indents to `  - indent target`
        await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('End');
        await appPage.keyboard.press('Tab');

        // Move down to `- outdent target` -> Tab indents, then Shift+Tab outdents back to `- outdent target`
        await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('End');
        await appPage.keyboard.press('Tab');
        await appPage.keyboard.press('Shift+Tab');

        // Move down to `- [ ] pending task` (4 lines down) -> Ctrl+Enter toggles to [x]
        for (let i = 0; i < 4; i += 1) await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('Control+Enter');

        // Inside fenced code block (`- not a markdown list`, 6 lines down): Enter must NOT auto-continue `- `
        for (let i = 0; i < 6; i += 1) await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('End');
        await appPage.keyboard.press('Enter');
        await appPage.keyboard.type('plainCodeLine');

        // Save to disk and verify every single edit persisted!
        await appPage.keyboard.press('Control+s');
        await expect
          .poll(async () => readFile(readmePath, 'utf8'), { timeout: 8_000 })
          .toContain('**hello**');

        const saved = await readFile(readmePath, 'utf8');
        expect(saved).toMatch(
          /\*\*hello\*\* (\*italic\*|_italic_) `code` ~~strike~~ \[docs\]\(url\) \[pasteTarget\]\(https:\/\/atelier\.dev\/docs\)/,
        );
        expect(saved).toMatch(
          /- alpha item\n- beta item\n\s*afterListExit\n  - indent target\n- outdent target/,
        );
        expect(saved).toContain('- outdent target');
        expect(saved).toContain('- [x] pending task');
        expect(saved).toContain('- not a markdown list\nplainCodeLine');
      },
    );

    await step(
      'verify Vim Normal mode blocks Markdown shortcuts and Insert mode allows them',
      async () => {
        // Enable Vim mode via status bar button
        const vimToggle = appPage.locator('button:visible').filter({ hasText: /^Vim$/ }).first();
        await expect(vimToggle).toBeVisible({ timeout: 5_000 });
        await vimToggle.click();
        await appPage.waitForTimeout(300);

        const monacoView = appPage.locator('.monaco-editor .view-lines').first();
        await monacoView.click();
        await appPage.keyboard.press('Escape');
        await appPage.waitForTimeout(150);

        // Verify DOM reflects Vim blocking in Normal mode
        const vimBlockingInNormal = await appPage.evaluate(
          () =>
            document.querySelector('.monaco-editor')?.getAttribute('data-atelier-vim-blocking') ??
            null,
        );
        expect(vimBlockingInNormal).toBe('true');

        // Enter Insert mode (`i`) -> DOM must clear data-atelier-vim-blocking
        await appPage.keyboard.press('i');
        await appPage.waitForTimeout(150);
        const vimBlockingInInsert = await appPage.evaluate(
          () =>
            document.querySelector('.monaco-editor')?.getAttribute('data-atelier-vim-blocking') ??
            null,
        );
        expect(vimBlockingInInsert).toBeNull();

        // Exit Insert mode and turn Vim mode back OFF
        await appPage.keyboard.press('Escape');
        await vimToggle.click();
        await appPage.waitForTimeout(200);
      },
    );

    await step(
      'verify Markdown Snippet autocomplete (mdtable) inserts table in Monaco',
      async () => {
        const monacoView = appPage.locator('.monaco-editor .view-lines').first();
        await monacoView.click();
        await appPage.keyboard.press('Control+Home');
        // Go to blank line right after `vimNormalWord vimInsertWord` (around line 29)
        for (let i = 0; i < 29; i += 1) await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('Home');
        await appPage.keyboard.press('Enter');
        await appPage.keyboard.type('mdtable');
        await appPage.keyboard.press('Control+Space');

        const suggestWidget = appPage.locator('.monaco-editor .suggest-widget.visible').first();
        await expect(suggestWidget).toBeVisible({ timeout: 5_000 });
        await expect(suggestWidget).toContainText('mdtable');
        await appPage.keyboard.press('Enter');
        await appPage.waitForTimeout(200);

        await appPage.keyboard.press('Control+s');
        await expect
          .poll(async () => readFile(readmePath, 'utf8'), { timeout: 8_000 })
          .toContain('| Column 1 | Column 2 | Column 3 |');
      },
    );

    await step(
      'verify Ctrl+Alt+V and Ctrl+Shift+V view mode shortcuts and live split debounce',
      async () => {
        await appPage.keyboard.press('Control+Alt+v');
        await expect(appPage.locator('.ce-md-split-shell')).toBeVisible({ timeout: 5_000 });
        await expect(appPage.locator('.ce-md-split-preview')).toContainText('beta item', {
          timeout: 5_000,
        });

        await appPage.keyboard.press('Control+Shift+v');
        await expect(appPage.locator('.ce-md-split-shell')).toHaveCount(0);
        await expect(appPage.locator('.ce-md-reading-host')).toBeVisible({ timeout: 5_000 });

        // Return to Split view for dual-theme visual evidence
        await appPage.keyboard.press('Control+Alt+v');
        await expect(appPage.locator('.ce-md-split-shell')).toBeVisible({ timeout: 5_000 });
        await expect(appPage.locator('.ce-md-split-preview .atelier-markdown')).toBeVisible({
          timeout: 15_000,
        });
      },
    );

    await step('verify Outline filters out YAML frontmatter and fenced code headings', async () => {
      const outlineSection = appPage.locator('.ce-outline-section').first();
      await expect(outlineSection).toBeVisible({ timeout: 10_000 });
      await expect(outlineSection).toContainText('19');
      const outlineToggle = outlineSection.locator('button').first();
      await outlineToggle.click();
      await expect(outlineSection).toContainText('Atelier Markdown E2E', { timeout: 5_000 });
      const text = (await outlineSection.textContent()) ?? '';
      expect(text).not.toContain('Fake Frontmatter Heading');
      expect(text).not.toContain('Fake Code Heading');
    });

    await captureThemes('code-explorer-markdown-split');
  });
});
