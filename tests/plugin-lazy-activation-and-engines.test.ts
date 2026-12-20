/**
 * @file 验证 Phase 1 插件 engines.atelier 版本门禁与声明式 activationEvents 契约校验。
 * @implementation 覆盖 Semver 区间运算、package.json 版本一致性守卫、Manifest superRefine 交叉引用校验、package-validator 拒止路径及 api-studio 试点清单验证。
 * @updated 2026-12-20T01:26:00-08:00
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { AppError } from '../shared/errors.js';
import {
  ATELIER_HOST_VERSION,
  checkAtelierEngineCompatibility,
  externalPluginManifestSchema,
  matchesPluginActivationEvent,
  shouldActivatePluginEagerly,
} from '../shared/plugins/index.js';
import { parseAndValidatePluginManifest } from '../server/modules/plugins/external/package-validator.js';

const BASE_TRUSTED_MANIFEST = {
  id: 'community.demo-lazy',
  name: 'Demo Lazy',
  description: 'Test manifest for lazy activation and engine checks.',
  version: '1.0.0',
  apiVersion: 1 as const,
  trustLevel: 'trusted-host' as const,
  uiEntry: 'ui/index.html',
  uiBundle: 'dist/client/index.mjs',
  contributes: {
    surfaces: [{ id: 'demo.main', title: 'Demo Main', placement: 'route' as const }],
    slots: [{ slot: 'status-bar' as const, id: 'demo-status' }],
    commands: [{ id: 'open-demo', title: 'Open Demo' }],
  },
};

test('ATELIER_HOST_VERSION stays synchronized with root package.json version', async () => {
  const pkgRaw = await readFile(resolve(process.cwd(), 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw) as { version?: string };
  assert.equal(ATELIER_HOST_VERSION, pkg.version);
});

test('checkAtelierEngineCompatibility evaluates semver operators, 0.x caret, tilde, and compound ranges', () => {
  assert.equal(checkAtelierEngineCompatibility('0.2.0', undefined).compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>=0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>=0.3.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.5', '^0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.3.0', '^0.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('1.9.0', '^1.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('2.0.0', '^1.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.9', '~0.2.1').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.3.0', '~0.2.1').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>=0.2.0 <1.0.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('1.0.0', '>=0.2.0 <1.0.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', 'invalid-range').compatible, false);
});

test('externalPluginManifestSchema validates activationEvents cross-references and trustLevel boundaries', () => {
  const valid = externalPluginManifestSchema.safeParse({
    ...BASE_TRUSTED_MANIFEST,
    engines: { atelier: '>=0.2.0 <1.0.0' },
    activationEvents: ['onSurface:demo.main', 'onSlot:status-bar', 'onCommand:open-demo'],
  });
  assert.equal(valid.success, true);

  const undeclaredSurface = externalPluginManifestSchema.safeParse({
    ...BASE_TRUSTED_MANIFEST,
    activationEvents: ['onSurface:missing.surface'],
  });
  assert.equal(undeclaredSurface.success, false);

  const undeclaredCommand = externalPluginManifestSchema.safeParse({
    ...BASE_TRUSTED_MANIFEST,
    activationEvents: ['onCommand:missing-cmd'],
  });
  assert.equal(undeclaredCommand.success, false);

  const sandboxedTrustedEvent = externalPluginManifestSchema.safeParse({
    id: 'community.sandbox-bad',
    name: 'Sandbox Bad',
    description: 'Sandboxed plugin attempting trusted activation event.',
    version: '1.0.0',
    apiVersion: 1,
    trustLevel: 'sandboxed',
    uiEntry: 'ui/index.html',
    activationEvents: ['onSurface:demo.main'],
  });
  assert.equal(sandboxedTrustedEvent.success, false);
});

test('shouldActivatePluginEagerly and matchesPluginActivationEvent preserve legacy eager default', () => {
  assert.equal(shouldActivatePluginEagerly(undefined), true);
  assert.equal(shouldActivatePluginEagerly([]), true);
  assert.equal(shouldActivatePluginEagerly(['onStartup']), true);
  assert.equal(shouldActivatePluginEagerly(['onSurface:demo.main']), false);
  assert.equal(matchesPluginActivationEvent(['onSurface:demo.main'], 'onSurface:demo.main'), true);
  assert.equal(matchesPluginActivationEvent(['onSurface:demo.main'], 'onCommand:other'), false);
});

test('parseAndValidatePluginManifest rejects incompatible engines.atelier with PLUGIN_ENGINE_INCOMPATIBLE', () => {
  const files = new Set(['ui/index.html', 'dist/client/index.mjs']);
  const ok = parseAndValidatePluginManifest(
    JSON.stringify({ ...BASE_TRUSTED_MANIFEST, engines: { atelier: '>=0.2.0' } }),
    files,
    '0.2.0',
  );
  assert.equal(ok.engines?.atelier, '>=0.2.0');

  assert.throws(
    () =>
      parseAndValidatePluginManifest(
        JSON.stringify({ ...BASE_TRUSTED_MANIFEST, engines: { atelier: '>=9.0.0' } }),
        files,
        '0.2.0',
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'PLUGIN_ENGINE_INCOMPATIBLE' &&
      error.status === 422,
  );
});

test('examples/plugins/api-studio manifest declares valid engines.atelier and lazy activationEvents', async () => {
  const raw = await readFile(
    resolve(process.cwd(), 'examples/plugins/api-studio/atelier-plugin.json'),
    'utf8',
  );
  const parsed = externalPluginManifestSchema.parse(JSON.parse(raw));
  assert.equal(parsed.engines?.atelier, '>=0.2.0');
  assert.equal(
    checkAtelierEngineCompatibility(ATELIER_HOST_VERSION, parsed.engines?.atelier).compatible,
    true,
  );
  assert.equal(shouldActivatePluginEagerly(parsed.activationEvents), false);
  assert.equal(matchesPluginActivationEvent(parsed.activationEvents, 'onSurface:api-studio'), true);
  assert.equal(
    matchesPluginActivationEvent(parsed.activationEvents, 'onCommand:open-studio'),
    true,
  );
});
