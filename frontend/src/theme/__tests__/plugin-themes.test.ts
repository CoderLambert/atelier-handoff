/**
 * @file 验证 Orca 插件主题同步在未启用插件主题时不覆盖当前工作台内置皮肤。
 * @implementation 使用 happy-dom 模拟 documentElement.dataset.theme，核对 syncPluginThemes、applyBaseTheme 与插件主题切换回退行为。
 * @updated 2027-01-01T18:52:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { applyBaseTheme, selectPluginTheme, syncPluginThemes } from '../plugin-themes';

test('syncPluginThemes preserves current dataset.theme when no plugin theme is active', async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevStorage = globalThis.localStorage;
  const dom = new Window({ url: 'http://localhost/' });
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: dom.document,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: dom.localStorage,
  });
  try {
    selectPluginTheme(undefined);
    applyBaseTheme('obsidian');
    assert.equal(document.documentElement.dataset.theme, 'obsidian');

    document.documentElement.dataset.theme = 'midnight';
    syncPluginThemes([]);
    assert.equal(document.documentElement.dataset.theme, 'midnight');

    applyBaseTheme('obsidian');
    assert.equal(document.documentElement.dataset.theme, 'obsidian');
  } finally {
    await dom.happyDOM.close();
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
    else
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: prevWindow,
      });
    if (prevDocument === undefined) Reflect.deleteProperty(globalThis, 'document');
    else
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: prevDocument,
      });
    if (prevStorage === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
    else
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        writable: true,
        value: prevStorage,
      });
  }
});
