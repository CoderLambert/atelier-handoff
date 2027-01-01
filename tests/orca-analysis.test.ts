/**
 * @file Tests source-level Orca compatibility evidence.
 * @implementation Checks actual entry reachability, alias resolution, source lines, worker constraints and conservative estimates.
 * @updated 2027-01-01T03:05:03+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOrca } from '#server/modules/plugins/orca/analysis/analyze.js';
function run(source: string, id = 'git-control', extra: Record<string, string> = {}) {
  const manifest = {
    id,
    name: id,
    version: '1.0.0',
    execution: 'sandboxed-ui',
    capabilities: ['storage'],
    contributes: { panels: [{ ui: 'html', entry: 'panel.html' }] },
  };
  return analyzeOrca(
    new Map(
      Object.entries({
        'orca-plugin.json': JSON.stringify(manifest),
        'panel.html': source,
        ...extra,
      }).map(([k, v]) => [k, Buffer.from(v)]),
    ),
  );
}
test('uses concrete aliases, locations and business names, not comments or declarations', () => {
  const r = run(
    '<html>\n<script>\nconst api=window.orca; const {call}=api.host; call("settings.get",{});\nconst req=api.plugin.request.bind(api.plugin);req("script.run"); req("script.run");\n// call("unused")\n</script></html>',
    'workspace-script-runner',
    { 'unused.js': 'require("node:fs")' },
  );
  assert.equal(r.requirements.find((x) => x.method === 'settings.get')?.line, 3);
  assert.equal(r.requirements.filter((x) => x.method === 'plugin.request:script.run').length, 1);
  assert.equal(
    r.requirements.find((x) => x.method === 'plugin.request:script.run')?.status,
    'covered',
  );
  assert.ok(!r.requirements.some((x) => x.method.includes('unused') || x.method === 'node:fs'));
});
test('read-only Git evidence distinguishes writes and partial paths', () => {
  const r = run(
    '<script>const req=orca.plugin.request.bind(orca.plugin);const call=(op,args)=>req("git",{op,args});const run=wrap(async(op,args)=>call(op,args));call("status");call("diff",{staged:true});run("push",{});</script>',
  );
  const seen = new Map(r.requirements.map((x) => [x.method, x.status]));
  assert.equal(seen.get('plugin.request:git.status'), 'covered');
  assert.equal(seen.get('plugin.request:git.diff'), 'review');
  assert.equal(seen.get('plugin.request:git.push'), 'missing');
});
test('missing and invalid source gives explicit uncertainty', () => {
  assert.throws(() => analyzeOrca(new Map()));
  const r = run('<script src="missing.js"></script><script>const =</script>');
  assert.equal(r.coverage, null);
  assert.ok(r.warnings.includes('parse_failed'));
  assert.notEqual(r.strategy, 'convert');
});
test('follows local worker imports and distinguishes privileged dependencies', () => {
  const m = {
    id: 'sample',
    name: 'Demo',
    version: '1.0.0',
    execution: 'trusted-worker',
    main: 'main.ts',
  };
  const files = new Map(
    Object.entries({
      'orca-plugin.json': JSON.stringify(m),
      'main.ts': 'import "./dep"; orca.settings.get("key"); orca.host.call(method);',
      'dep.ts': 'import {readFile} from "node:fs/promises";',
    }).map(([k, v]) => [k, Buffer.from(v)]),
  );
  const r = analyzeOrca(files);
  assert.equal(r.strategy, 'custom');
  assert.ok(r.requirements.some((x) => x.method === 'node:fs/promises' && x.status === 'missing'));
  assert.ok(
    r.requirements.some((x) => x.method === 'worker.settings.get' && x.status === 'review'),
  );
  assert.ok(r.warnings.includes('dynamic_method'));
});
