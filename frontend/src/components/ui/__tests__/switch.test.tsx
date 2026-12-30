/**
 * @file 验证 Switch 组件的无障碍角色与受控 aria-checked 属性。
 * @implementation 使用 react-dom/server 静态渲染断言 role="switch" 同步输出 aria-checked="true"/"false"。
 * @updated 2026-12-28T12:38:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Switch } from '../switch';

test('Switch renders role="switch" with matching aria-checked state', () => {
  const checkedHtml = renderToStaticMarkup(
    createElement(Switch, { checked: true, onCheckedChange: () => {}, 'aria-label': 'Auto play' }),
  );
  assert.match(checkedHtml, /role="switch"/);
  assert.match(checkedHtml, /aria-checked="true"/);

  const uncheckedHtml = renderToStaticMarkup(
    createElement(Switch, { checked: false, onCheckedChange: () => {}, 'aria-label': 'Auto play' }),
  );
  assert.match(uncheckedHtml, /role="switch"/);
  assert.match(uncheckedHtml, /aria-checked="false"/);
});
