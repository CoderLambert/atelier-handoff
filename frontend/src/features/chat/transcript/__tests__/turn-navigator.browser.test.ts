/**
 * @file 验证长对话提问导航的滚动成本和跳转定位。
 * @implementation 在真实浏览器限定一次滚动的整树查询次数，覆盖底部、节点替换和快捷键。
 * @updated 2027-01-01T02:36:40+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';

test('scrolling a long conversation scans the viewport at most once and follows replaced prompts', async ({
  page,
}) => {
  const mounted = await mountComponentBundle(page, {
    bodyHtml: '<div id="viewport" style="height:300px;overflow:auto"></div><div id="root"></div>',
    entryCode: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { TooltipProvider } from '@components/ui/tooltip';
      import { TurnNavigator } from '@features/chat/transcript/turn-navigator';

      const viewport = { current: document.getElementById('viewport') };
      const messages = Array.from({ length: 42 }, (_, index) => {
        const id = 'q' + index;
        const prompt = document.createElement('article');
        prompt.className = 'user-message';
        prompt.dataset.messageId = id;
        prompt.style.height = '220px';
        viewport.current.append(prompt);
        return { role: 'user', id, text: id, createdAt: new Date().toISOString() };
      });
      createRoot(document.getElementById('root')).render(
        <TooltipProvider>
          <TurnNavigator
            messages={messages}
            viewport={viewport}
            timeFormat={new Intl.DateTimeFormat()}
            onBeforeJump={() => {}}
          />
        </TooltipProvider>
      );
    `,
  });
  try {
    const counter = page.locator('.chat-turn-nav-count');
    await expect(counter).toHaveText('1/42');
    const viewport = page.locator('#viewport');
    await viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(counter).toHaveText('42/42');
    const scans = await viewport.evaluate((el) => {
      let count = 0;
      const query = el.querySelectorAll;
      const classes = el.getElementsByClassName;
      el.querySelectorAll = new Proxy(query, {
        apply(target, that, args) {
          count++;
          return Reflect.apply(target, that, args);
        },
      });
      el.getElementsByClassName = new Proxy(classes, {
        apply(target, that, args) {
          count++;
          return Reflect.apply(target, that, args);
        },
      });
      try {
        el.dispatchEvent(new Event('scroll'));
      } finally {
        el.querySelectorAll = query;
        el.getElementsByClassName = classes;
      }
      return count;
    });
    expect(scans).toBeLessThanOrEqual(1);
    await viewport.evaluate((el) => {
      const target = el.children.item(40);
      if (!target) throw Error('Missing prompt');
      target.replaceWith(target.cloneNode(true));
    });
    await page.keyboard.press('Alt+ArrowUp');
    await expect(viewport.locator('[data-jump-target="true"]')).toHaveAttribute(
      'data-message-id',
      'q40',
    );
    await expect(counter).toHaveText('41/42');
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
