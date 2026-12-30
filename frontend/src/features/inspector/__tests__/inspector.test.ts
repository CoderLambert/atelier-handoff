/**
 * @file 验证工作详情状态徽章与空值字段格式化。
 * @implementation 使用 React SSR 静态渲染校验双语状态徽章与字段回退，浏览器交互用例已迁移至 browser/inspector.browser.test.ts。
 * @updated 2026-12-30T23:59:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { uiI18n } from '@/i18n';
import { DetailField, StatusBadge } from '../shared';
test('status badges preserve bilingual state labels and unknown historic values with semantic variants', async () => {
  const originalLanguage = uiI18n.language;
  try {
    for (const [language, labels] of [
      ['zh-CN', ['排队中', '待审批', '已完成', '失败', '已停止']],
      ['en', ['Queued', 'Pending approval', 'Completed', 'Failed', 'Stopped']],
    ] as const) {
      await uiI18n.changeLanguage(language);
      for (const [index, [status, variant]] of (
        [
          ['queued', 'info'],
          ['pending', 'warning'],
          ['completed', 'success'],
          ['failed', 'destructive'],
          ['stopped', 'secondary'],
        ] as const
      ).entries()) {
        const markup = renderToStaticMarkup(createElement(StatusBadge, { status }));
        assert.ok(markup.includes(`data-variant="${variant}"`));
        assert.ok(markup.includes(labels[index] ?? 'missing label'));
        assert.match(markup, /aria-hidden="true"/u);
      }
      const historic = renderToStaticMarkup(
        createElement(StatusBadge, { status: 'historic-<state>' }),
      );
      assert.match(historic, /data-variant="secondary"/u);
      assert.match(historic, /historic-&lt;state&gt;/u);
    }
  } finally {
    await uiI18n.changeLanguage(originalLanguage);
  }
});

test('detail fields keep zero and long content while marking missing values explicitly', () => {
  const field = (children: string | number | null) =>
    renderToStaticMarkup(createElement(DetailField, { label: 'Value', children }));
  assert.match(field(0), />0<\/dd>/u);
  assert.match(field(''), />—<\/dd>/u);
  assert.match(field(null), />—<\/dd>/u);
  const long = `first line\n${'long-path/'.repeat(100)}`;
  assert.ok(field(long).includes(long));
});
