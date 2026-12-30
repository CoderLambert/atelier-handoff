/**
 * @file 端到端验证 Code Explorer IDE 的全部 Markdown 编辑与预览体验能力（零遗漏真机闭环）。
 * @implementation 启动真实 Atelier Web 运行时并安装 code-explorer-ide 插件，在真实 Chromium + Monaco + @atelier/markdown 中通过真实键盘、鼠标与系统剪贴板（Control+v）验证三态视图、Frontmatter 偏移锚点、双向滚动同步、行内格式快捷键、真实粘贴 URL 成链、单步撤销、列表续行/缩进/退缩/空项退出、任务勾选、代码块退避、Vim Normal 拦截与 Insert 放行、Markdown Snippet 补全、大纲过滤、大纲在预览模式下点击跳转、[TOC] 目录预览跳转、相对路径链接无 [blocked] 以及单容器代码块 UI 视觉与几何断言。
 * @updated 2026-12-30T09:56:00-08:00
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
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
    '',
    '',
    '贡献代码前请先阅读 [项目协作规则（AGENTS.md）](AGENTS.md)。',
    '',
    '[TOC]',
    '',
    '## 常用开发与验证命令',
    '',
    '```sh',
    'npm run format:check         # 检查 Prettier 代码格式',
    'npm run check:headers        # 检查文件头维护注释',
    'npm run check                # 架构边界、依赖巡检、Query/i18n/UI',
    'npm run desktop:build        # 构建桌面主进程、preload 与前端静态资源',
    'npm test                     # 运行后端与前端单元测试',
    'npm run test:cross-platform  # 运行跨平台基础原语测试',
    '```',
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

  sections.push('## 权限模型与演示');
  sections.push('');
  sections.push('![Git 工作流演示：查看差异、快捷入口调起 AI 提交](docs/assets/demo.png)');
  sections.push('');
  sections.push(
    '<p align="center"><sub>动图演示：在右侧 Git 工作区查看文件差异并浏览提交历史</sub></p>',
  );
  sections.push('');
  sections.push(
    '| 权限档位 | 文件读取 / 搜索 | 文件写入 / 编辑 | Shell 命令 | Skill `` !`cmd` `` 注入 | 适用场景 |',
  );
  sections.push('| :--- | :---: | :---: | :---: | :---: | :--- |');
  sections.push(
    '| **只读（`readonly`）** | 自动（项目内） | 禁止 | 禁止 | 禁用 | 代码阅读、架构分析、方案规划 |',
  );
  sections.push(
    '| **逐次审批（`approval`）** | 自动（项目内） | 逐次审批 | 逐次审批 | 禁用 | 谨慎修改代码与受控排错 |',
  );
  sections.push(
    '| **自动改代码（`auto_edits`）** | 自动（项目内） | 自动放行（项目内） | 逐次审批 | 禁用 | 高频编码迭代，同时守住命令执行边界 |',
  );
  sections.push(
    '| **本机信任（`trusted`）** | 当前用户权限 | 当前用户权限 | 当前用户权限 | 原生执行 | 深度本机开发与完全对齐 Claude CLI |',
  );
  sections.push('');
  sections.push('> 受控模式依赖路径校验与审批前后基线复核，手动停止任务不会回滚已落盘的文件修改。');
  sections.push('');
  sections.push('<div align="center">');
  sections.push('');
  sections.push('### 居中块内列表对齐校验');
  sections.push('');
  sections.push('- [核心功能](#section-1)');
  sections.push('  - [子项对齐](#section-2)');
  sections.push('  - [深度章节跳转](#section-18)');
  sections.push('');
  sections.push('</div>');
  sections.push('');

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
    await writeFile(
      join(project.path, 'AGENTS.md'),
      '# Atelier 协作规则\n\n请遵循严格类型安全与真实浏览器 E2E 闭环验证。\n',
      'utf8',
    );
    await mkdir(join(project.path, 'docs', 'assets'), { recursive: true });
    const repoDemoPng = await readFile(
      join(process.cwd(), 'docs', 'assets', 'design-reference.png'),
    );
    await writeFile(join(project.path, 'docs', 'assets', 'demo.png'), repoDemoPng);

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
        await appPage.waitForTimeout(80);
        await appPage.keyboard.insertText('beta item');
        await appPage.waitForTimeout(80);
        await appPage.keyboard.press('Enter');
        await appPage.waitForTimeout(80);
        // Now on empty `- ` line: pressing Enter again must exit the list (clear `- `)
        await appPage.keyboard.press('Enter');
        await appPage.waitForTimeout(80);
        await appPage.keyboard.insertText('afterListExit');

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
        await appPage.keyboard.insertText('plainCodeLine');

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
        const vimToggle = appPage.locator('button:visible').filter({ hasText: /^Vim$/ }).first();
        await expect(vimToggle).toBeVisible({ timeout: 5_000 });
        await vimToggle.click();
        await appPage.waitForTimeout(300);

        const monacoView = appPage.locator('.monaco-editor .view-lines').first();
        await monacoView.click();
        await appPage.keyboard.press('Escape');
        await appPage.waitForTimeout(150);

        const vimBlockingInNormal = await appPage.evaluate(
          () =>
            document.querySelector('.monaco-editor')?.getAttribute('data-atelier-vim-blocking') ??
            null,
        );
        expect(vimBlockingInNormal).toBe('true');

        await appPage.keyboard.press('i');
        await appPage.waitForTimeout(150);
        const vimBlockingInInsert = await appPage.evaluate(
          () =>
            document.querySelector('.monaco-editor')?.getAttribute('data-atelier-vim-blocking') ??
            null,
        );
        expect(vimBlockingInInsert).toBeNull();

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
        for (let i = 0; i < 28; i += 1) await appPage.keyboard.press('ArrowDown');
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
      'verify Reading Preview UI polish: single-container code block, aligned actions, no [blocked] relative links, [TOC] anchor scroll, and Outline click scroll',
      async () => {
        // Switch to Reading Preview mode via Ctrl+Shift+V
        await appPage.keyboard.press('Control+Shift+v');
        await expect(appPage.locator('.ce-md-reading-host .atelier-markdown')).toBeVisible({
          timeout: 15_000,
        });

        // 1. Relative link (AGENTS.md) must render cleanly WITHOUT `[blocked]`
        const previewText =
          (await appPage.locator('.ce-md-reading-host .atelier-markdown').textContent()) ?? '';
        expect(previewText).toContain('项目协作规则（AGENTS.md）');
        expect(previewText).not.toContain('[blocked]');
        const relativeLink = appPage
          .locator('.ce-md-reading-host a.atelier-md-relative-link[href="AGENTS.md"]')
          .first();
        await expect(relativeLink).toBeVisible({ timeout: 5_000 });

        // 2. Code block UI geometry & computed styles:
        //    - <pre><code> must NOT inherit .fv-prose code pill background/padding
        //    - [data-streamdown="code-block-actions"] must sit cleanly inside header bounds (no divider overlap)
        const shCodeBlock = appPage
          .locator('.ce-md-reading-host [data-streamdown="code-block"]')
          .filter({ hasText: 'npm run format:check' })
          .first();
        await expect(shCodeBlock).toBeVisible({ timeout: 10_000 });
        await shCodeBlock.scrollIntoViewIfNeeded();
        await appPage.waitForTimeout(200);

        const codeBlockCheck = await shCodeBlock.evaluate((block) => {
          const header = block.querySelector<HTMLElement>('[data-streamdown="code-block-header"]');
          const actions = block.querySelector<HTMLElement>(
            '[data-streamdown="code-block-actions"]',
          );
          const codeEl = block.querySelector<HTMLElement>(
            '[data-streamdown="code-block-body"] pre > code',
          );
          if (!header || !actions || !codeEl) {
            return { ok: false, reason: 'missing elements' };
          }
          const hRect = header.getBoundingClientRect();
          const aRect = actions.getBoundingClientRect();
          const codeStyle = window.getComputedStyle(codeEl);
          return {
            ok: true,
            codeBg: codeStyle.backgroundColor,
            codePadTop: codeStyle.paddingTop,
            codePadLeft: codeStyle.paddingLeft,
            headerTop: hRect.top,
            headerBottom: hRect.bottom,
            actionsTop: aRect.top,
            actionsBottom: aRect.bottom,
          };
        });
        expect(codeBlockCheck.ok).toBe(true);
        if (codeBlockCheck.ok && 'codeBg' in codeBlockCheck) {
          expect(codeBlockCheck.codeBg).toBe('rgba(0, 0, 0, 0)');
          expect(codeBlockCheck.codePadTop).toBe('0px');
          expect(codeBlockCheck.codePadLeft).toBe('0px');
          expect(codeBlockCheck.actionsTop).toBeGreaterThanOrEqual(codeBlockCheck.headerTop - 1);
          expect(codeBlockCheck.actionsBottom).toBeLessThanOrEqual(codeBlockCheck.headerBottom + 1);
        }

        // Capture dual-theme visual evidence of the polished Reading Preview (relative link + sh code block + TOC)
        await captureThemes('code-explorer-markdown-preview');

        // 3. Long [TOC] directive auto-collapses into a compact disclosure bar; expanding & clicking #section-15 scrolls!
        const tocNav = appPage.locator('.ce-md-reading-host nav.atelier-md-toc').first();
        await expect(tocNav).toBeVisible({ timeout: 5_000 });
        await tocNav.scrollIntoViewIfNeeded();
        const tocDetails = tocNav.locator('details.atelier-md-toc-disclosure').first();
        await expect(tocDetails).not.toHaveAttribute('open', '');
        await tocNav.locator('summary.atelier-md-toc-header').first().click();
        await expect(tocDetails).toHaveAttribute('open', '');

        const section15TocLink = tocNav.locator('a[href="#section-15"]').first();
        await expect(section15TocLink).toBeVisible({ timeout: 5_000 });
        await section15TocLink.click();

        await expect
          .poll(
            async () =>
              appPage.evaluate(
                () =>
                  document.querySelector<HTMLElement>('.ce-md-reading-host .fv-markdown__preview')
                    ?.scrollTop ?? 0,
              ),
            {
              timeout: 5_000,
              message: 'Clicking [TOC] link #section-15 must scroll Reading Preview',
            },
          )
          .toBeGreaterThan(200);

        // 3b. Global sticky floating TOC stays pinned while scrolled deep, filters headings, and jumps smoothly!
        const ftocTrigger = appPage.locator('.ce-md-reading-host .atelier-md-ftoc-trigger').first();
        await expect(ftocTrigger).toBeVisible({ timeout: 5_000 });
        await ftocTrigger.click();
        const ftocPopover = appPage.locator('.ce-md-reading-host .atelier-md-ftoc-popover').first();
        await expect(ftocPopover).toBeVisible({ timeout: 5_000 });

        await captureThemes('code-explorer-markdown-floating-toc');

        const ftocFilter = ftocPopover.locator('.atelier-md-ftoc-search-input').first();
        await expect(ftocFilter).toBeVisible({ timeout: 5_000 });
        await ftocFilter.fill('Section 3');
        const section3Btn = ftocPopover
          .locator('.atelier-md-ftoc-link')
          .filter({ hasText: 'Section 3' })
          .first();
        await expect(section3Btn).toBeVisible({ timeout: 5_000 });
        await section3Btn.click();
        await expect(ftocPopover).toBeHidden({ timeout: 5_000 });
        await expect
          .poll(
            async () =>
              appPage.evaluate(() => {
                const h = document.querySelector<HTMLElement>('.ce-md-reading-host h2#section-3');
                return h?.getAttribute('data-md-anchor-hit') === 'true';
              }),
            {
              timeout: 5_000,
              message: 'Floating TOC click should jump to and highlight #section-3',
            },
          )
          .toBe(true);

        // 4. Outline (`大纲`) filters frontmatter/code headings AND clicking an outline item scrolls Reading Preview!
        const outlineSection = appPage.locator('.ce-outline-section').first();
        await expect(outlineSection).toBeVisible({ timeout: 10_000 });
        await expect(outlineSection).toContainText('22');
        const outlineToggle = outlineSection.locator('button').first();
        await outlineToggle.click();
        await expect(outlineSection).toContainText('Atelier Markdown E2E', { timeout: 5_000 });
        const outlineText = (await outlineSection.textContent()) ?? '';
        expect(outlineText).not.toContain('Fake Frontmatter Heading');
        expect(outlineText).not.toContain('Fake Code Heading');

        // Scroll preview back to top, then click "Section 12" in Outline -> Reading Preview must scroll down!
        await appPage.evaluate(() => {
          const el = document.querySelector<HTMLElement>(
            '.ce-md-reading-host .fv-markdown__preview',
          );
          if (el) el.scrollTop = 0;
        });
        const section12OutlineItem = appPage
          .getByRole('listbox', { name: /大纲|Outline/i })
          .getByRole('option', { name: /Section 7/ })
          .first();
        await expect(section12OutlineItem).toBeVisible({ timeout: 5_000 });
        await section12OutlineItem.click();

        await expect
          .poll(
            async () =>
              appPage.evaluate(
                () =>
                  document.querySelector<HTMLElement>('.ce-md-reading-host .fv-markdown__preview')
                    ?.scrollTop ?? 0,
              ),
            {
              timeout: 5_000,
              message: 'Clicking Outline heading in Preview mode must scroll Reading Preview',
            },
          )
          .toBeGreaterThan(200);
      },
    );

    await step(
      'verify Reading Preview renders workspace images, safe HTML captions, wide prose, and uncrushed 6-column table',
      async () => {
        const previewHost = appPage.locator('.ce-md-reading-host').first();
        const caption = previewHost.locator('p[align="center"] sub').first();
        await caption.scrollIntoViewIfNeeded();
        await expect(caption).toBeVisible({ timeout: 10_000 });
        await expect(caption).toContainText('动图演示：在右侧 Git 工作区查看文件差异');

        // Raw HTML must NEVER leak as visible literal text
        const hostText = (await previewHost.textContent()) ?? '';
        expect(hostText).not.toContain('<p align=');
        expect(hostText).not.toContain('<sub>');

        // Workspace image from docs/assets/demo.png must load with real dimensions
        const demoImg = previewHost.locator('img.atelier-md-image').first();
        await expect(demoImg).toBeVisible({ timeout: 10_000 });
        await expect
          .poll(
            async () =>
              demoImg.evaluate((el) => {
                const img = el as HTMLImageElement;
                return img.complete && img.naturalWidth > 100 && img.naturalHeight > 50;
              }),
            { timeout: 10_000 },
          )
          .toBe(true);

        // Prose width on 1440px viewport must not be squished to ~520px, and table col 1 must stay on 1 crisp line
        const layoutMetrics = await appPage.evaluate(() => {
          const host = document.querySelector<HTMLElement>('.ce-md-reading-host');
          const prose = document.querySelector<HTMLElement>('.ce-md-reading-host .fv-prose');
          const firstCell = document.querySelector<HTMLElement>(
            ".ce-md-reading-host [data-streamdown='table-wrapper'] tbody tr:first-child td:first-child",
          );
          const tableRect = document
            .querySelector<HTMLElement>(
              ".ce-md-reading-host [data-streamdown='table-wrapper'] table",
            )
            ?.getBoundingClientRect();
          const wrapperRect = document
            .querySelector<HTMLElement>(".ce-md-reading-host [data-streamdown='table-wrapper']")
            ?.getBoundingClientRect();
          const hostWidth = host?.getBoundingClientRect().width ?? 0;
          const proseWidth = prose?.getBoundingClientRect().width ?? 0;
          return {
            hostWidth,
            proseWidth,
            maxWidthStyle: prose ? getComputedStyle(prose).maxWidth : '',
            firstCellHeight: firstCell?.getBoundingClientRect().height ?? 999,
            tableBottomClipped:
              tableRect && wrapperRect ? tableRect.bottom - wrapperRect.bottom > 4 : true,
          };
        });
        expect(layoutMetrics.maxWidthStyle).toBe('960px');
        expect(layoutMetrics.proseWidth).toBeGreaterThanOrEqual(
          Math.min(960, layoutMetrics.hostWidth) * 0.78,
        );
        expect(layoutMetrics.firstCellHeight).toBeLessThanOrEqual(52);
        expect(layoutMetrics.tableBottomClipped).toBe(false);

        const centeredTocMetrics = await appPage.evaluate(() => {
          const manualToc = document.querySelector<HTMLElement>(
            ".ce-md-reading-host [align='center'] nav.atelier-md-toc[data-toc-source='list']",
          );
          const ul = manualToc?.querySelector<HTMLElement>('ul') ?? null;
          const firstLink = manualToc?.querySelector<HTMLAnchorElement>('a') ?? null;
          const header = manualToc?.querySelector<HTMLElement>('.atelier-md-toc-header') ?? null;
          const toc = document.querySelector<HTMLElement>('.ce-md-reading-host nav.atelier-md-toc');
          return {
            hasManualTocCard: Boolean(manualToc),
            hasHeader: Boolean(header),
            ulAlign: ul ? getComputedStyle(ul).textAlign : '',
            ulListStyle: ul ? getComputedStyle(ul).listStyleType : '',
            linkDecoration: firstLink ? getComputedStyle(firstLink).textDecorationLine : '',
            firstHref: firstLink?.getAttribute('href') ?? '',
            tocAlign: toc ? getComputedStyle(toc).textAlign : '',
          };
        });
        expect(centeredTocMetrics.hasManualTocCard).toBe(true);
        expect(centeredTocMetrics.hasHeader).toBe(true);
        expect(centeredTocMetrics.ulAlign).toBe('left');
        expect(centeredTocMetrics.ulListStyle).toBe('none');
        expect(centeredTocMetrics.linkDecoration).toBe('none');
        expect(centeredTocMetrics.firstHref).toBe('#section-1');
        expect(centeredTocMetrics.tocAlign).toBe('left');

        // Clicking a manual TOC anchor link must actually scroll to the target heading and flash highlight
        const manualTocLink = appPage
          .locator(
            ".ce-md-reading-host [align='center'] nav.atelier-md-toc[data-toc-source='list'] a[href='#section-18']",
          )
          .first();
        await manualTocLink.scrollIntoViewIfNeeded();
        await manualTocLink.click();
        await expect
          .poll(
            async () =>
              appPage.evaluate(() => {
                const heading = document.querySelector<HTMLElement>(
                  '.ce-md-reading-host h2#section-18',
                );
                const hit = heading?.getAttribute('data-md-anchor-hit') === 'true';
                const top = heading ? heading.getBoundingClientRect().top : 9999;
                return { hit, inView: top >= -40 && top <= window.innerHeight };
              }),
            { timeout: 5_000, message: 'Clicking manual TOC link should jump to #section-18' },
          )
          .toEqual({ hit: true, inView: true });

        await captureThemes('code-explorer-markdown-readme-polish');
      },
    );

    await step(
      'verify clicking relative Markdown link opens target workspace file (AGENTS.md) in Code Explorer',
      async () => {
        const relativeLink = appPage
          .locator('.ce-md-reading-host a.atelier-md-relative-link[href="AGENTS.md"]')
          .first();
        await relativeLink.scrollIntoViewIfNeeded();
        await relativeLink.click();

        // Code Explorer must open AGENTS.md as a tab and show its content
        await expect(
          appPage
            .locator(
              '.ce-tab-bar [role="tab"][aria-selected="true"], [role="tab"][aria-selected="true"]',
            )
            .filter({ hasText: 'AGENTS.md' })
            .first(),
        ).toContainText('AGENTS.md', { timeout: 10_000 });
        await expect(
          appPage.locator('.ce-editor-shell, .ce-md-reading-host').first(),
        ).toContainText('Atelier 协作规则', { timeout: 10_000 });

        // Switch back to README.md tab for Split View & image paste verification
        const readmeTab = appPage.locator('[role="tab"]').filter({ hasText: 'README.md' }).first();
        await readmeTab.click();
        await expect(appPage.locator('.ce-md-reading-host')).toBeVisible({ timeout: 10_000 });
      },
    );

    await step(
      'verify Ctrl+Alt+V Split View, real clipboard image paste to assets/, and live workspace image preview',
      async () => {
        await appPage.keyboard.press('Control+Alt+v');
        await expect(appPage.locator('.ce-md-split-shell')).toBeVisible({ timeout: 5_000 });
        await expect(appPage.locator('.ce-md-split-preview')).toContainText('beta item', {
          timeout: 5_000,
        });
        await expect(
          appPage.locator('.ce-md-split-preview nav.atelier-md-toc').first(),
        ).toBeVisible({
          timeout: 5_000,
        });

        // Focus Monaco in Split View and paste a real 16x16 PNG image via ClipboardEvent
        const splitEditor = appPage
          .locator('.ce-md-split-editor .monaco-editor .view-lines')
          .first();
        await splitEditor.click();
        await appPage.keyboard.press('Control+Home');
        for (let i = 0; i < 6; i += 1) await appPage.keyboard.press('ArrowDown');
        await appPage.keyboard.press('End');
        await appPage.keyboard.press('Enter');

        // Dispatch a real ClipboardEvent('paste') with a valid 16x16 PNG File in DataTransfer
        const dispatched = await appPage.evaluate(async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 16;
          canvas.height = 16;
          const ctx = canvas.getContext('2d');
          if (!ctx) return false;
          ctx.fillStyle = '#3b82f6';
          ctx.fillRect(0, 0, 16, 16);
          const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob(resolve, 'image/png');
          });
          if (!blob) return false;
          const file = new File([blob], 'diagram.png', { type: 'image/png' });
          const dt = new DataTransfer();
          dt.items.add(file);
          const target =
            document.querySelector<HTMLElement>('.ce-md-split-editor .monaco-editor textarea') ??
            document.querySelector<HTMLElement>('.ce-md-split-editor .monaco-editor');
          if (!target) return false;
          const ev = new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt,
          });
          target.dispatchEvent(ev);
          return true;
        });
        expect(dispatched).toBe(true);

        // Save README.md and verify the image markdown link + binary PNG file on disk
        await expect
          .poll(
            async () => {
              const assetsDir = join(project.path, 'assets');
              try {
                const entries = await readdir(assetsDir);
                return entries.filter(
                  (name) => name.startsWith('pasted-') && name.endsWith('.png'),
                );
              } catch {
                return [];
              }
            },
            { timeout: 10_000, message: 'Pasted PNG file must be written into assets/ on disk' },
          )
          .toHaveLength(1);

        const assetFiles = await readdir(join(project.path, 'assets'));
        const pastedPngName = assetFiles.find((n) => n.startsWith('pasted-') && n.endsWith('.png'));
        if (!pastedPngName) {
          throw new Error('Expected pasted PNG filename in assets/');
        }
        const pngBytes = await readFile(join(project.path, 'assets', pastedPngName));
        // PNG magic header: 89 50 4E 47
        expect(Array.from(pngBytes.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

        await appPage.keyboard.press('Control+s');
        await expect
          .poll(async () => readFile(readmePath, 'utf8'), { timeout: 10_000 })
          .toContain(`![diagram](./assets/${pastedPngName})`);

        // Verify the pasted image ACTUALLY loads and renders in the live Split Preview!
        const renderedImg = appPage.locator('.ce-md-split-preview img.atelier-md-image').first();
        await expect(renderedImg).toBeVisible({ timeout: 10_000 });
        await expect
          .poll(
            async () =>
              renderedImg.evaluate((el) => {
                const img = el as HTMLImageElement;
                return img.complete && img.naturalWidth === 16 && img.naturalHeight === 16;
              }),
            {
              timeout: 10_000,
              message: 'Rendered workspace image must load with 16x16 natural dimensions',
            },
          )
          .toBe(true);
      },
    );

    await step(
      'verify clipboard image paste ALSO works when Vim mode is ON (Normal mode) and OS provides empty MIME type',
      async () => {
        const vimToggle = appPage.locator('button:visible').filter({ hasText: /^Vim$/ }).first();
        await expect(vimToggle).toBeVisible({ timeout: 5_000 });
        await vimToggle.click();
        await appPage.waitForTimeout(300);

        const splitEditor = appPage
          .locator('.ce-md-split-editor .monaco-editor .view-lines')
          .first();
        await splitEditor.click();
        await appPage.keyboard.press('Escape');
        await appPage.waitForTimeout(150);

        const vimBlocking = await appPage.evaluate(
          () =>
            document
              .querySelector('.ce-md-split-editor .monaco-editor')
              ?.getAttribute('data-atelier-vim-blocking') ?? null,
        );
        expect(vimBlocking).toBe('true');

        // Dispatch paste with empty MIME type (simulating Linux file manager copy) while in Vim Normal mode
        const dispatched = await appPage.evaluate(async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 20;
          canvas.height = 20;
          const ctx = canvas.getContext('2d');
          if (!ctx) return false;
          ctx.fillStyle = '#10b981';
          ctx.fillRect(0, 0, 20, 20);
          const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob(resolve, 'image/png');
          });
          if (!blob) return false;
          const file = new File([blob], 'vim-shot.png', { type: '' });
          const dt = new DataTransfer();
          dt.items.add(file);
          const target =
            document.querySelector<HTMLElement>('.ce-md-split-editor .monaco-editor textarea') ??
            document.querySelector<HTMLElement>('.ce-md-split-editor .monaco-editor');
          if (!target) return false;
          target.dispatchEvent(
            new ClipboardEvent('paste', {
              bubbles: true,
              cancelable: true,
              clipboardData: dt,
            }),
          );
          return true;
        });
        expect(dispatched).toBe(true);

        await expect
          .poll(
            async () => {
              const entries = await readdir(join(project.path, 'assets'));
              return entries.filter((name) => name.startsWith('pasted-') && name.endsWith('.png'));
            },
            {
              timeout: 10_000,
              message: 'Second PNG pasted under Vim Normal mode must be written to assets/',
            },
          )
          .toHaveLength(2);

        await vimToggle.click();
        await appPage.waitForTimeout(150);
      },
    );

    await captureThemes('code-explorer-markdown-split');
  });
});
