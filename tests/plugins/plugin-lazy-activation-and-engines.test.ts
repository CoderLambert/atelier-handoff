/**
 * @file 验证 Phase 1 插件 engines.atelier 版本门禁与声明式 activationEvents 契约校验。
 * @implementation 覆盖 Semver 严格解析与预发布区间运算、package.json 版本一致性守卫、Manifest superRefine 交叉引用校验、package-validator 拒止路径及 api-studio 试点清单验证。
 * @updated 2026-12-20T02:36:00-08:00
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { AppError } from '../../shared/errors.js';
import {
  ATELIER_HOST_VERSION,
  checkAtelierEngineCompatibility,
  externalPluginManifestSchema,
  matchesPluginActivationEvent,
  parseSemver,
  shouldActivatePluginEagerly,
} from '../../shared/plugins/index.js';
import { parseAndValidatePluginManifest } from '../../server/modules/plugins/external/package-validator.js';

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

test('parseSemver enforces strict SemVer 2.0.0 syntax (rejects leading zeros and empty prerelease segments)', () => {
  assert.deepEqual(parseSemver('0.2.0'), { major: 0, minor: 2, patch: 0, prerelease: [] });
  assert.deepEqual(parseSemver('1.0.0-alpha.1'), {
    major: 1,
    minor: 0,
    patch: 0,
    prerelease: ['alpha', 1],
  });
  assert.deepEqual(parseSemver('1.0.0-01a'), {
    major: 1,
    minor: 0,
    patch: 0,
    prerelease: ['01a'],
  });
  assert.equal(parseSemver('01.02.03'), null);
  assert.equal(parseSemver('1.02.0'), null);
  assert.equal(parseSemver('1.0.0-01'), null);
  assert.equal(parseSemver('1.0.0-a..b'), null);
  assert.equal(parseSemver('1.0.0-'), null);
  assert.equal(parseSemver('1.0.0-.a'), null);
  assert.equal(parseSemver('1.0.0-a.'), null);
});

test('checkAtelierEngineCompatibility evaluates semver operators, 0.0.x caret, tilde, prereleases, and invalid inputs', () => {
  assert.equal(checkAtelierEngineCompatibility('0.2.0', undefined).compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>=0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>=0.3.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.1', '>0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>0.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '<=0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.1', '<=0.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.1.9', '<0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '<0.2.0').compatible, false);

  // Caret & tilde including 0.0.x
  assert.equal(checkAtelierEngineCompatibility('0.2.5', '^0.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.3.0', '^0.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.0.2', '^0.0.2').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.0.3', '^0.0.2').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('1.9.0', '^1.2.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('2.0.0', '^1.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.9', '~0.2.1').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.3.0', '~0.2.1').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>=0.2.0 <1.0.0').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('1.0.0', '>=0.2.0 <1.0.0').compatible, false);

  // npm semver prerelease upper-bound and tuple rules
  assert.equal(checkAtelierEngineCompatibility('0.3.0-alpha.1', '^0.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.3.0-alpha.1', '~0.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('2.0.0-alpha.1', '^1.2.0').compatible, false);
  assert.equal(
    checkAtelierEngineCompatibility('0.2.0-beta.2', '>=0.2.0-beta.1 <0.3.0').compatible,
    true,
  );
  assert.equal(checkAtelierEngineCompatibility('0.2.0-beta.2', '^0.2.0-beta.1').compatible, true);
  assert.equal(checkAtelierEngineCompatibility('0.2.1-alpha.1', '^0.2.0-beta.1').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.1', '>=0.2.0-beta.1').compatible, true);

  // Invalid hostVersion and invalid range
  assert.equal(checkAtelierEngineCompatibility('not-a-semver', '>=0.2.0').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', 'invalid-range').compatible, false);
  assert.equal(checkAtelierEngineCompatibility('0.2.0', '>=01.02.03').compatible, false);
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

test('all official examples/plugins manifests declare compatible engines.atelier and Tier 2 lazy activationEvents', async () => {
  const pluginsRoot = resolve(process.cwd(), 'examples/plugins');
  const entries = await readdir(pluginsRoot, { withFileTypes: true });
  const pluginDirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  assert.ok(pluginDirs.length >= 8);
  for (const dirName of pluginDirs) {
    const manifestPath = resolve(pluginsRoot, dirName, 'atelier-plugin.json');
    const raw = await readFile(manifestPath, 'utf8');
    const parsed = externalPluginManifestSchema.parse(JSON.parse(raw));
    assert.ok(parsed.engines?.atelier, `${dirName} must declare engines.atelier`);
    assert.equal(
      checkAtelierEngineCompatibility(ATELIER_HOST_VERSION, parsed.engines?.atelier).compatible,
      true,
      `${dirName} engines.atelier must be compatible with host ${ATELIER_HOST_VERSION}`,
    );
    if (parsed.trustLevel === 'trusted-host') {
      assert.ok(
        parsed.activationEvents && parsed.activationEvents.length > 0,
        `${dirName} Tier 2 plugin must declare lazy activationEvents`,
      );
      assert.equal(
        shouldActivatePluginEagerly(parsed.activationEvents),
        false,
        `${dirName} Tier 2 plugin should not eagerly activate onStartup`,
      );
    }
  }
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
