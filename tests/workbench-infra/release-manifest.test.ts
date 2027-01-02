/**
 * @file 验证发行清单 schema、Node imports 条件目标解析与运行时迁移清单防漂移。
 * @implementation 以 vfile 6.0.3 的条件 imports 为真实样本，覆盖字符串目标、嵌套条件、宽松字段保留与非法值拒绝；迁移用例直接比对仓库 SQL 目录，防止新迁移漏入发行包。
 * @updated 2026-12-04T22:22:45+08:00
 */
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { RUNTIME_MIGRATIONS, manifestSchema } from '../../scripts/linux/release-manifest.mjs';

const migrationsDirectory = fileURLToPath(new URL('../../server/db/migrations/', import.meta.url));

const baseManifest = {
  name: 'vfile',
  version: '6.0.3',
  license: 'MIT',
};

test('manifest schema accepts string-form imports used by the root project', () => {
  const parsed = manifestSchema.parse({
    name: 'atelier-workbench',
    version: '0.2.0',
    imports: {
      '#server/*': './server/*',
      '#shared/*': './shared/*',
    },
  });
  assert.equal(parsed.imports?.['#server/*'], './server/*');
});

test('manifest schema accepts vfile-style conditional object imports', () => {
  const parsed = manifestSchema.parse({
    ...baseManifest,
    imports: {
      '#minpath': { node: './lib/minpath.js', default: './lib/minpath.browser.js' },
      '#minproc': { node: './lib/minproc.js', default: './lib/minproc.browser.js' },
      '#minurl': { node: './lib/minurl.js', default: './lib/minurl.browser.js' },
    },
  });
  const minproc = parsed.imports?.['#minproc'];
  assert.ok(minproc && typeof minproc === 'object');
  assert.deepEqual(minproc, {
    node: './lib/minproc.js',
    default: './lib/minproc.browser.js',
  });
});

test('manifest schema accepts nested conditional import targets', () => {
  const parsed = manifestSchema.parse({
    ...baseManifest,
    imports: {
      '#feature': {
        node: { import: './esm.js', require: './cjs.cjs' },
        default: './fallback.js',
      },
    },
  });
  const feature = parsed.imports?.['#feature'];
  assert.ok(feature && typeof feature === 'object');
  assert.deepEqual(feature, {
    node: { import: './esm.js', require: './cjs.cjs' },
    default: './fallback.js',
  });
});

test('manifest schema rejects non-string, non-object import targets', () => {
  assert.throws(
    () =>
      manifestSchema.parse({
        ...baseManifest,
        imports: { '#broken': 42 },
      }),
    /expected string/,
  );
});

test('manifest schema retains unknown fields and validates dependency maps', () => {
  const parsed = manifestSchema.parse({
    ...baseManifest,
    dependencies: { typescript: '7.0.2' },
    customField: { kept: true },
  });
  assert.equal(parsed.dependencies?.typescript, '7.0.2');
  assert.deepEqual((parsed as Record<string, unknown>).customField, { kept: true });
  assert.throws(() =>
    manifestSchema.parse({
      ...baseManifest,
      dependencies: { 'UpperCase/Name': '1.0.0' },
    }),
  );
});

test('manifest schema accepts object-form license metadata', () => {
  const parsed = manifestSchema.parse({
    ...baseManifest,
    license: { type: 'MIT', url: 'https://example.com/license' },
  });
  assert.deepEqual(parsed.license, {
    type: 'MIT',
    url: 'https://example.com/license',
  });
});

test('RUNTIME_MIGRATIONS exactly matches the SQL migration files on disk', async () => {
  const onDisk = (await readdir(migrationsDirectory))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const listed = RUNTIME_MIGRATIONS.map((path) => path.slice(path.lastIndexOf('/') + 1)).sort();
  assert.deepEqual(listed, onDisk);
  assert.ok(
    RUNTIME_MIGRATIONS.every((path) => path.startsWith('server/db/migrations/')),
    'migration entries must stay relative to the migrations directory',
  );
  assert.equal(
    new Set(RUNTIME_MIGRATIONS).size,
    RUNTIME_MIGRATIONS.length,
    'no duplicate migrations',
  );
});
