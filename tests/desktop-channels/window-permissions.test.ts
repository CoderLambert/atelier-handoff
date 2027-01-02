/**
 * @file 验证工作台窗口权限策略对剪贴板、麦克风与来源隔离的判定逻辑。
 * @implementation 覆盖 clipboard-sanitized-write、clipboard-read、仅音频 media 放行与非可信来源/视频权限拒绝。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAllowedExternalOpenUrl,
  isTrustedOriginUrl,
  isWorkbenchPermissionAllowed,
  isWorkbenchPermissionFrame,
  isWorkbenchPermissionRequestAllowed,
} from '../../desktop/host/lifecycle/window-permissions.mjs';

test('isTrustedOriginUrl matches exact origin and rejects malformed or foreign URLs', () => {
  assert.equal(
    isTrustedOriginUrl('http://127.0.0.1:4321/session/1', 'http://127.0.0.1:4321'),
    true,
  );
  assert.equal(isTrustedOriginUrl('http://127.0.0.1:9999/', 'http://127.0.0.1:4321'), false);
  assert.equal(isTrustedOriginUrl('https://example.test/', 'http://127.0.0.1:4321'), false);
  assert.equal(isTrustedOriginUrl('not-a-url', 'http://127.0.0.1:4321'), false);
  assert.equal(isTrustedOriginUrl(undefined, 'http://127.0.0.1:4321'), false);
});

test('window permission check allows clipboard and media only for trusted workbench origin', () => {
  assert.equal(isWorkbenchPermissionAllowed('clipboard-sanitized-write', true), true);
  assert.equal(isWorkbenchPermissionAllowed('clipboard-read', true), true);
  assert.equal(isWorkbenchPermissionAllowed('media', true), true);
  assert.equal(isWorkbenchPermissionAllowed('geolocation', true), false);

  assert.equal(isWorkbenchPermissionAllowed('clipboard-sanitized-write', false), false);
  assert.equal(isWorkbenchPermissionAllowed('clipboard-read', false), false);
  assert.equal(isWorkbenchPermissionAllowed('media', false), false);
});

test('window permission request enforces audio-only media and allows trusted clipboard access', () => {
  assert.equal(isWorkbenchPermissionRequestAllowed('clipboard-sanitized-write', true), true);
  assert.equal(isWorkbenchPermissionRequestAllowed('clipboard-read', true), true);
  assert.equal(isWorkbenchPermissionRequestAllowed('media', true, ['audio']), true);
  assert.equal(isWorkbenchPermissionRequestAllowed('media', true, undefined), true);

  assert.equal(isWorkbenchPermissionRequestAllowed('media', true, ['video']), false);
  assert.equal(isWorkbenchPermissionRequestAllowed('media', true, ['audio', 'video']), false);
  assert.equal(isWorkbenchPermissionRequestAllowed('clipboard-sanitized-write', false), false);
  assert.equal(isWorkbenchPermissionRequestAllowed('notifications', true), false);
});

test('isAllowedExternalOpenUrl allows only http/https URLs for system browser openExternal', () => {
  assert.equal(
    isAllowedExternalOpenUrl('https://developer.mozilla.org/docs/Web/API/Navigator/platform'),
    true,
  );
  assert.equal(isAllowedExternalOpenUrl('http://localhost:3000/docs'), true);
  assert.equal(isAllowedExternalOpenUrl('file:///etc/passwd'), false);
  assert.equal(isAllowedExternalOpenUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedExternalOpenUrl('data:text/html,<h1>x</h1>'), false);
  assert.equal(isAllowedExternalOpenUrl(''), false);
  assert.equal(isAllowedExternalOpenUrl(undefined), false);
});

test('both permission handlers require the live owner, its main frame and the current workbench origin', () => {
  const origin = 'http://127.0.0.1:4321';
  const owner = { isDestroyed: () => false, mainFrame: { origin } };
  const check = (sender: typeof owner | null, main: boolean, url: string | undefined) =>
    isWorkbenchPermissionFrame(owner, sender, main, url, origin);
  assert.equal(check(owner, true, origin), true);
  assert.equal(check(owner, true, origin + '/index.html'), true);
  assert.equal(check(owner, false, origin + '/plugin-assets/demo/index.html'), false);
  assert.equal(check(owner, false, 'null'), false);
  assert.equal(check(owner, true, 'https://example.test/'), false);
  assert.equal(check(owner, true, undefined), false);
  assert.equal(check({ ...owner }, true, origin), false);
  assert.equal(check(null, true, origin), false);
  owner.mainFrame.origin = 'https://example.test';
  assert.equal(check(owner, true, origin), false);
  const closed = {
    isDestroyed: () => true,
    get mainFrame(): { origin: string } {
      throw new Error('Destroyed frame accessed');
    },
  };
  assert.equal(isWorkbenchPermissionFrame(closed, closed, true, origin, origin), false);
});
