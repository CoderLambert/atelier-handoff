/**
 * @file Verifies package publication and pinned source integrity.
 * @implementation Checks the previous generation survives changed input and validates actual packages when local samples exist.
 * @updated 2027-01-01T03:05:03+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { orcaPackages } from '#shared/plugins/orca-catalog.js';
import { manifest } from '../catalog.mjs';
import { buildPackages } from '../build.mjs';
const inputs =
  process.env.ATELIER_ORCA_TEST_INPUTS ?? join(homedir(), 'Downloads/atelier-orca-compat-124/pkgs');
test('a changed fixed input cannot replace a previously generated package', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'orca-build-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const out = join(root, 'packages');
  await mkdir(out);
  await writeFile(join(out, 'existing'), 'original generation');
  await mkdir(join(root, 'input/draw'), { recursive: true });
  await writeFile(join(root, 'input/draw/LICENSE'), 'altered input');
  await assert.rejects(buildPackages(join(root, 'input'), out), /digest mismatch: draw\/LICENSE/u);
  assert.equal(await readFile(join(out, 'existing'), 'utf8'), 'original generation');
});
test(
  'three pinned samples produce standalone installable packages',
  { skip: !existsSync(inputs) },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'orca-build-real-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await buildPackages(inputs, join(root, 'packages'));
    for (const sample of orcaPackages) {
      const key = sample.directory;
      const pkg = join(root, 'packages', key);
      assert.deepEqual(
        JSON.parse(await readFile(join(pkg, 'atelier-plugin.json'), 'utf8')),
        manifest(sample),
      );
      assert.ok(existsSync(join(pkg, 'orca/index.html')));
      assert.ok(existsSync(join(pkg, 'dist/client/index.mjs')));
      assert.ok(existsSync(join(pkg, 'worker/index.mjs')));
    }
  },
);
