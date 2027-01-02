/**
 * @file Verifies deterministic pure-data Orca package conversion and safe rejection.
 * @implementation Checks stable source identities, color projection, scriptless panel viability and compatibility with the existing MCP importer.
 * @updated 2027-01-01T03:05:03+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertOrca } from '#server/modules/plugins/orca/conversion/convert.js';
import { analyzeOrca } from '#server/modules/plugins/orca/analysis/analyze.js';
import { normalizeExternalMcpText } from '#server/infra/skills/mcp-adapters.js';
const url = 'https://github.com/team/source/tree/' + 'a'.repeat(40) + '/pkg';
const theme = { id: 'dark', title: 'Dark', path: 'dark.json' };
function files(
  execution: string,
  contributes: Record<string, unknown>,
  assets: Record<string, string> = {},
  extra: Record<string, unknown> = {},
) {
  const manifest = {
    manifestVersion: 2,
    id: 'my-theme',
    name: 'Night',
    version: '0.1.1',
    execution,
    contributes,
    ...extra,
  };
  return new Map(
    Object.entries({ 'orca-plugin.json': JSON.stringify(manifest, null, 2), ...assets }).map(
      ([k, v]) => [k, Buffer.from(v)],
    ),
  );
}
function data(color: string) {
  return files(
    'data',
    { themes: [theme], terminalThemes: [{ ...theme, path: 'term.json' }] },
    {
      'dark.json': JSON.stringify({
        base: 'dark',
        tokens: { '--background': color, '--other': '#abc' },
      }),
      'term.json': JSON.stringify({ schemaVersion: 1, mode: 'dark', terminal: { red: '#f00' } }),
    },
  );
}
test('theme mapping joins palettes, limits keys and uses scoped stable repository identities', () => {
  const f = data('rgba(23, 45, 67, 0.08)');
  function id(u: string) {
    const p = convertOrca(f, u);
    assert.equal(p.kind, 'theme');
    if (p.kind !== 'theme') throw Error();
    return p.manifest.id;
  }
  const actual = convertOrca(f, url);
  if (actual.kind !== 'theme') assert.fail('expected theme');
  const t = actual.manifest.contributes.orcaThemes?.[0];
  assert.deepEqual(t?.terminal, { red: '#f00' });
  assert.deepEqual(t?.tokens, { '--ui-background': 'rgba(23, 45, 67, 0.08)' });
  assert.deepEqual(actual.manifest.permissions, []);
  assert.equal(actual.manifest.serverEntry, undefined);
  assert.equal(actual.contents.length, 2);
  assert.equal(id(url), id(url.replace('a'.repeat(40), 'b'.repeat(40))));
  assert.notEqual(id(url), id(url.replace('/pkg', '/other')));
  const mirror = url.replace('team/source', 'stablyai/orca-community-mirror');
  assert.notEqual(id(mirror), id(mirror.replace('a'.repeat(40), 'b'.repeat(40))));
  const report = analyzeOrca(f);
  assert.equal(report.strategy, 'convert');
  assert.equal(report.coverage, 100);
  assert.ok(report.requirements.every((r) => r.line > 1));
  assert.equal(convertOrca(data('var(--outside)'), url).kind, 'unsupported');
  assert.equal(convertOrca(data('rgba(300,0,0,1)'), url).kind, 'unsupported');
});
test('converts a visible self-contained panel, rejects empty, scripted, remote and capability-backed entries', () => {
  const contribution = { panels: [{ entry: 'view.html', ui: 'html' }] };
  const panel = (body: string, extra = {}) =>
    files('sandboxed-ui', contribution, { 'view.html': body }, extra);
  const r = convertOrca(
    panel('<main><details><summary>Help</summary>Example</details></main>'),
    url,
  );
  assert.equal(r.kind, 'panel');
  assert.equal(analyzeOrca(panel('<p>Help</p>')).strategy, 'convert');
  for (const markup of [
    '<div></div>',
    '<main>Help</main><script src="app.js"></script>',
    '<iframe src="https://example.org"></iframe>',
    '<p hidden>Help</p>',
    '<button>Do work</button>',
  ])
    assert.equal(convertOrca(panel(markup), url).kind, 'unsupported');
  assert.equal(convertOrca(panel('<p>Help</p>', { main: 'worker.js' }), url).kind, 'unsupported');
  assert.equal(
    convertOrca(panel('<p>Help</p>', { capabilities: ['storage'] }), url).kind,
    'unsupported',
  );
});
test('independent HTTPS endpoints produce native importer text while commands and mixed configurations stay unsupported', () => {
  const endpoint = { name: 'demo', url: 'https://example.org/mcp' };
  const mcp = (entry: unknown, extra = {}, assets = {}) =>
    files('declarative', { mcpServers: [entry], ...extra }, assets);
  const r = convertOrca(mcp(endpoint), url);
  if (r.kind !== 'mcp') assert.fail('expected MCP import');
  const items = normalizeExternalMcpText(r.text);
  assert.equal(items[0]?.transport.type, 'http');
  assert.equal(items.length, 1);
  for (const bad of [
    { ...endpoint, env: { KEY: 'mock' } },
    { ...endpoint, url: 'http://localhost/mcp' },
    { name: 'demo', command: 'sh', args: [] },
  ])
    assert.equal(convertOrca(mcp(bad), url).kind, 'unsupported');
  assert.equal(convertOrca(mcp(endpoint, { panels: [] }), url).kind, 'unsupported');
  assert.equal(
    convertOrca(mcp(endpoint, {}, { 'native/README': 'example' }), url).kind,
    'unsupported',
  );
});
