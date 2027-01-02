/**
 * @file Covers catalog recovery and fixed GitHub Orca package analysis.
 * @implementation Verifies cache fallback, immutable GitHub source integrity and native MCP package rejection before downloading artifacts.
 * @updated 2027-01-01T03:11:25+08:00
 */
import { inspectGithubOrca } from '#server/modules/plugins/orca/inspection.js';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AppError } from '#shared/errors.js';
import { createMarket } from '#server/modules/plugins/orca/catalog.js';
import { fetchOrcaSources } from '#server/modules/plugins/orca/source-files.js';
import { locateOrcaTree } from '#server/modules/plugins/orca/source-tree.js';
import { gitBlobSha1 } from '#server/modules/plugins/external/package-validator.js';
import type { GithubRead } from '#server/modules/plugins/orca/github-read.js';
const commit = 'a'.repeat(40),
  tree = 'b'.repeat(40);
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
function catalog(community: boolean) {
  const entries = (community ? ['theme', 'scripts'] : ['theme']).map((id) => ({
    id,
    name: id,
    description: id,
    categories: ['test'],
    source: {
      kind: 'git',
      url: 'https://github.com/demo/' + (community ? 'mirror' : 'official') + '.git',
      ...(community ? {} : { path: 'plugins/theme' }),
    },
    releases: [
      {
        version: '1.1.0',
        commit,
        contentHash: 'c'.repeat(64),
        execution: 'data',
        name: id,
        contributes: [{ kind: 'themes' }],
      },
    ],
  }));
  return json({ catalogVersion: 2, plugins: entries });
}
test('each catalog restores independently, pins the published mirror, and repairs corrupt cache', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-market-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  let offline = false,
    count = 0;
  const read: GithubRead = async (url) => {
    count++;
    const community = url.includes('community');
    if (community && offline) throw new Error('offline');
    return catalog(community);
  };
  const load = createMarket(read, dir);
  const market = await load();
  assert.equal(count, 2);
  assert.deepEqual(
    market.entries.map((e) => [e.id, e.url]),
    [
      ['theme', 'https://github.com/demo/official/tree/' + commit + '/plugins/theme'],
      ['scripts', 'https://github.com/demo/mirror/tree/' + commit],
    ],
  );
  offline = true;
  await createMarket(read, dir)();
  assert.equal(count, 2);
  const stale = await load(true);
  assert.equal(stale.entries.length, 2);
  assert.equal(stale.sources[1]?.stale, true);
  assert.equal(stale.sources[1]?.error, 'offline');
  offline = false;
  const clean = await load(true);
  assert.equal(clean.sources[1]?.stale, false);
  await writeFile(join(dir, 'orca-market/official.json'), 'bad JSON');
  const before = count;
  const repaired = await createMarket(read, dir)();
  assert.equal(count, before + 1);
  assert.equal(repaired.entries.length, 2);
});
test('concurrent readers share transport while one cancellation leaves the other reader active', async () => {
  let count = 0;
  const read: GithubRead = async (url, _limit, signal) => {
    count++;
    await new Promise((r) => setTimeout(r, 15));
    signal.throwIfAborted();
    return catalog(url.includes('community'));
  };
  const load = createMarket(read);
  const abort = new AbortController();
  const a = load(true, abort.signal),
    b = load(true);
  await Promise.resolve();
  await Promise.resolve();
  abort.abort();
  await assert.rejects(a);
  assert.equal((await b).entries.length, 2);
  assert.equal(count, 2);
});
const manifest = json({
  id: 'fixture',
  version: '1.0.0',
  name: 'Fixture',
  execution: 'data',
  manifestVersion: 2,
});
function treeReader(
  options: { tamper?: boolean; unsafe?: boolean; mcp?: boolean; native?: boolean } = {},
): GithubRead {
  const entry = options.mcp
    ? json({
        manifestVersion: 2,
        id: 'fixture',
        name: 'Fixture',
        version: '1.0.0',
        description: 'Demo',
        execution: 'declarative',
        contributes: { mcpServers: [{ name: 'demo', url: 'https://example.org/mcp' }] },
      })
    : manifest;
  return async (url, limit) => {
    if (url.includes('/commits/feature%2Ftest'))
      return json({ sha: commit, commit: { tree: { sha: tree } } });
    if (url.endsWith('/commits/feature')) throw new AppError('GITHUB_404', 'missing', 404);
    if (url.endsWith('/git/commits/' + commit)) return json({ sha: commit, tree: { sha: tree } });
    if (url.includes('/git/trees/' + tree))
      return json({
        sha: tree,
        truncated: false,
        tree: [
          {
            path: 'dir/orca-plugin.json',
            sha: gitBlobSha1(entry),
            type: 'blob',
            mode: '100644',
            size: entry.length,
          },
          ...(options.unsafe
            ? [{ path: 'dir/link', sha: commit, type: 'blob', mode: '120000', size: 3 }]
            : []),
          ...(options.mcp
            ? []
            : [
                {
                  path: 'dir/huge.js',
                  sha: commit,
                  type: 'blob',
                  mode: '100644',
                  size: 4 * 1024 * 1024,
                },
              ]),
          ...(options.native
            ? [
                {
                  path: 'dir/native/linux/helper.bin',
                  sha: commit,
                  type: 'blob',
                  mode: '100644',
                  size: 10,
                },
              ]
            : []),
        ],
      });
    assert.equal(
      url,
      'https://raw.githubusercontent.com/demo/repo/' + commit + '/dir/orca-plugin.json',
    );
    assert.equal(limit, entry.length);
    return options.tamper ? Buffer.alloc(entry.length) : entry;
  };
}
test('slash refs pin immutable URLs, check raw blob SHA, and report a skipped large source', async () => {
  const data = await fetchOrcaSources(
    'https://github.com/demo/repo/tree/feature/test/dir',
    new AbortController().signal,
    treeReader(),
  );
  assert.equal(data.url, 'https://github.com/demo/repo/tree/' + commit + '/dir');
  assert.ok(data.warnings.length);
  assert.deepEqual([...data.files.keys()], ['orca-plugin.json']);
  await assert.rejects(
    fetchOrcaSources(data.url, new AbortController().signal, treeReader({ tamper: true })),
    /verification failed/u,
  );
  await assert.rejects(
    fetchOrcaSources(data.url, new AbortController().signal, treeReader({ unsafe: true })),
    /Unsupported Git entry/u,
  );
});
test('invalid GitHub target is rejected before making any request', async () => {
  const read: GithubRead = () => {
    assert.fail('unexpected request');
  };
  for (const url of [
    'http://localhost/else',
    'https://example.com/a/b',
    'https://github.com/demo/repo/tree/main/../private',
    'https://github.com/demo/repo?path=/other',
  ]) {
    await assert.rejects(locateOrcaTree(url, new AbortController().signal, read), AppError);
  }
});

test('MCP native artifact metadata blocks conversion even when its binary is never fetched', async () => {
  const url = 'https://github.com/demo/repo/tree/' + commit + '/dir';
  const inspect = (native: boolean) =>
    inspectGithubOrca(url, new AbortController().signal, treeReader({ mcp: true, native }));
  assert.equal((await inspect(false)).conversion.kind, 'mcp');
  const report = await inspect(true);
  assert.equal(report.conversion.kind, 'unsupported');
  assert.match(report.warnings.join(' '), /native files/);
});
