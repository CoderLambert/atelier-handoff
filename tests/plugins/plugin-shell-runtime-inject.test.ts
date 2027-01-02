/**
 * @file 测试外部插件沙箱入口 HTML 的 Plugin Shell Runtime 注入器与通信协议校验。
 * @implementation 验证注入幂等性、标签定位、Zod 消息校验严格性以及对非法负载的拒绝行为。
 * @updated 2026-12-29T09:40:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ATELIER_SHELL_RUNTIME_INIT_TYPE,
  shellRuntimeClientMessageSchema,
} from '#shared/plugins/index.js';
import {
  SHELL_RUNTIME_MARKER,
  injectPluginShellRuntimeHtml,
} from '#server/http/plugins/shell-runtime-inject.js';

test('injectPluginShellRuntimeHtml injects before </body> and is idempotent', () => {
  const raw = '<!doctype html><html><body><div id="root"></div></body></html>';
  const injected = injectPluginShellRuntimeHtml(raw);
  assert.ok(injected.includes(SHELL_RUNTIME_MARKER));
  assert.ok(injected.includes(ATELIER_SHELL_RUNTIME_INIT_TYPE));
  assert.ok(injected.indexOf(SHELL_RUNTIME_MARKER) < injected.indexOf('</body>'));
  assert.equal(injectPluginShellRuntimeHtml(injected), injected);
});

test('injectPluginShellRuntimeHtml handles uppercase tags and fragment HTML without </body>', () => {
  const upper = '<HTML><BODY><main>ok</main></BODY></HTML>';
  const outUpper = injectPluginShellRuntimeHtml(upper);
  assert.ok(outUpper.indexOf(SHELL_RUNTIME_MARKER) < outUpper.indexOf('</BODY>'));

  const frag = '<div id="app"></div>';
  const outFrag = injectPluginShellRuntimeHtml(frag);
  assert.ok(outFrag.startsWith(frag));
  assert.ok(outFrag.includes(SHELL_RUNTIME_MARKER));
});

test('shellRuntimeClientMessageSchema validates allowed shortcut and hint messages strictly', () => {
  const okShortcut = shellRuntimeClientMessageSchema.safeParse({
    kind: 'shortcut.trigger',
    action: 'leader-root',
  });
  assert.equal(okShortcut.success, true);

  const okHint = shellRuntimeClientMessageSchema.safeParse({
    kind: 'hint.state',
    active: true,
  });
  assert.equal(okHint.success, true);

  const badAction = shellRuntimeClientMessageSchema.safeParse({
    kind: 'shortcut.trigger',
    action: 'eval-arbitrary',
  });
  assert.equal(badAction.success, false);

  const extraField = shellRuntimeClientMessageSchema.safeParse({
    kind: 'shortcut.trigger',
    action: 'leader-go',
    extra: 1,
  });
  assert.equal(extraField.success, false);
});

test('injected shell runtime script is valid JavaScript with no stale cssVal references', () => {
  const html = injectPluginShellRuntimeHtml('<html><body></body></html>');
  const scriptBody = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(scriptBody, 'expected injected script body');
  assert.equal(scriptBody.includes('cssVal('), false, 'must not call removed cssVal helper');
  // Verify the IIFE compiles cleanly as valid JS syntax.
  assert.doesNotThrow(() => new Function(scriptBody));
});

test('injected shell runtime enforces protocolVersion, re-entrant flashEl, empty Backspace close, and seenRects dedupe', () => {
  const scriptBody = injectPluginShellRuntimeHtml('<html><body></body></html>').match(
    /<script[^>]*>([\s\S]*?)<\/script>/,
  )?.[1];
  assert.ok(scriptBody);
  assert.equal(scriptBody.includes('e.data.protocolVersion!==1'), true);
  assert.equal(scriptBody.includes('existing?existing.prev:el.style.boxShadow'), true);
  assert.equal(scriptBody.includes('if(!hintPrefix){closeHint();return;}'), true);
  assert.equal(scriptBody.includes('seenRects[rk]'), true);
});
