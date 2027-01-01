/**
 * @file Exercises Orca adapter generation without upstream execution or persistent user state.
 * @implementation Checks automatic literal conversion, independent reviewed recipes, exact provenance, refusal cases and non-overwrite semantics.
 * @updated 2027-01-01T03:07:32+08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, access, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { generateAdapter, validatePinned } from './build.mjs';
import { reviewedRecipeSchema } from './reviewed-recipe.mjs';
const url = 'https://github.com/example/offline-notes/tree/' + '7'.repeat(40);
const manifest = {
  manifestVersion: 2,
  id: 'offline-notes',
  name: 'Offline notes',
  version: '1.0.0',
  execution: 'sandboxed-ui',
  capabilities: [],
  contributes: { panels: [{ entry: 'ui.html', ui: 'html' }] },
};
const doc = (script: string) =>
  '<!doctype html><html><head lang="en"><title>Notes</title></head><body><button id="toggle">Open</button><p id="note">Waiting</p><script>' +
  script +
  '</script></body></html>';
const files = (html: string) =>
  new Map([
    ['orca-plugin.json', Buffer.from(JSON.stringify(manifest))],
    ['ui.html', Buffer.from(html)],
  ]);
test('generates an unregistered literal panel and supports a separately reviewed independent panel', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-adapt-test-'));
  try {
    const literal = doc(
      "document.getElementById('toggle').addEventListener('click',()=>{document.getElementById('note').textContent='Ready'});",
    );
    const out = join(dir, 'literal');
    const automatic = await generateAdapter({ url, files: files(literal), warnings: [] }, out);
    assert.equal(automatic.status, 'generated');
    assert.equal(automatic.recipe, 'literal-dom-actions');
    await assert.rejects(generateAdapter({ url, files: files(literal), warnings: [] }, out), {
      code: 'EEXIST',
    });
    const page = doc(
      "const caption=document.getElementById('note'); document.getElementById('toggle').onclick=()=>{caption.textContent=['First','note'].join(' ')};",
    );
    const recipe = reviewedRecipeSchema.parse({
      version: 1,
      mode: 'reviewed-offline-html',
      source: url,
      pluginId: manifest.id,
      pluginVersion: manifest.version,
      entry: 'ui.html',
      sha256: createHash('sha256').update(page).digest('hex'),
      actions: [{ click: 'toggle', target: 'note', text: 'First note' }],
    });
    const blocked = await generateAdapter(
      { url, files: files(page), warnings: [] },
      join(dir, 'unknown'),
    );
    assert.equal(blocked.status, 'blocked');
    await assert.rejects(access(join(dir, 'unknown', 'package')));
    const approved = await generateAdapter(
      { url, files: files(page), warnings: [], recipe },
      join(dir, 'review'),
    );
    assert.equal(approved.status, 'generated');
    assert.equal(approved.recipe, 'reviewed-offline-html');
    assert.deepEqual(approved.actions, recipe.actions);
    const childEnv = { ...process.env };
    delete childEnv.NODE_TEST_CONTEXT;
    const verified = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', '--test', join(dir, 'review', 'verify.test.mts')],
      { timeout: 30000, env: childEnv },
    );
    assert.match(verified.stdout, /pass 1/u);
    const document = await readFile(join(dir, 'review', 'package', 'ui', 'index.html'), 'utf8');
    const script = /<script>([\s\S]*?)<\/script>/u.exec(document)?.[1];
    assert.ok(script);
    assert.ok(document.includes('<head lang="en"><meta http-equiv="Content-Security-Policy"'));
    assert.ok(
      document.includes(
        "script-src 'sha256-" + createHash('sha256').update(script).digest('base64') + "'",
      ),
    );
    const forbidden = page.replace('const caption=', 'document.location;const caption=');
    const denied = await generateAdapter(
      {
        url,
        files: files(forbidden),
        warnings: [],
        recipe: { ...recipe, sha256: createHash('sha256').update(forbidden).digest('hex') },
      },
      join(dir, 'denied'),
    );
    assert.equal(denied.status, 'blocked');
    assert.equal(denied.reason, 'restricted_browser_api');
    assert.equal(
      reviewedRecipeSchema.safeParse({ ...recipe, javascript: 'ignored' }).success,
      false,
    );
    const changed = await generateAdapter(
      { url, files: files(page + ' '), warnings: [], recipe },
      join(dir, 'changed'),
    );
    assert.equal(changed.status, 'blocked');
    assert.equal(changed.reason, 'review_mismatch');
    const worker = files(page);
    worker.set(
      'orca-plugin.json',
      Buffer.from(JSON.stringify({ ...manifest, execution: 'trusted-worker', main: 'worker.js' })),
    );
    const refused = await generateAdapter(
      { url, files: worker, warnings: [] },
      join(dir, 'worker'),
    );
    assert.equal(refused.status, 'blocked');
    assert.equal(
      JSON.parse(await readFile(join(dir, 'worker', 'report.json'), 'utf8')).analysis.execution,
      'trusted-worker',
    );
    assert.throws(() => validatePinned('https://github.com/example/offline-notes/tree/main'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
