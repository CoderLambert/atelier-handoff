/**
 * @file Inspects an Orca GitHub URL or an explicitly supplied local package without executing it.
 * @implementation Reuses remote analysis and applies source budgets and native MCP inventory checks to bounded regular local files.
 * @updated 2027-01-01T03:11:25+08:00
 */
import { opendir, lstat, realpath } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { readRegularFileNoFollow } from '#server/infra/platform/fs-safe.js';
import { analyzeOrca } from '#server/modules/plugins/orca/analysis/analyze.js';
import { inspectGithubOrca } from '#server/modules/plugins/orca/inspection.js';
import { selectOrcaSources } from '#server/modules/plugins/orca/source-files.js';

async function localPackage(path: string) {
  const root = await realpath(resolve(path));
  const files = new Map<string, Buffer>();
  let entries = 0;
  const candidates: { path: string; size: number }[] = [];
  async function walk(directory: string) {
    if ((await realpath(directory)) !== directory) throw new Error('Package directory changed');
    for await (const entry of await opendir(directory)) {
      if (++entries > 4000) throw new Error('Package exceeds 4000 entries');
      const target = join(directory, entry.name);
      const name = relative(root, target).split(sep).join('/');
      if (['.git', 'node_modules'].includes(entry.name)) continue;
      if (entry.isSymbolicLink()) throw new Error('Symbolic links are unsupported: ' + name);
      if (entry.isDirectory()) {
        await walk(target);
        continue;
      }
      if (entry.isFile() && name !== 'orca-plugin.json')
        candidates.push({ path: name, size: (await lstat(target)).size });
    }
  }
  const manifest = await readRegularFileNoFollow(join(root, 'orca-plugin.json'), {
    maxBytes: 128 * 1024,
  });
  files.set('orca-plugin.json', manifest);
  await walk(root);
  const { queue, warnings } = selectOrcaSources(manifest, candidates);
  for (const file of queue) {
    const target = join(root, file.path);
    if ((await realpath(target)) !== target) throw new Error('Package file changed');
    files.set(file.path, await readRegularFileNoFollow(target, { maxBytes: file.size }));
  }
  const analysis = analyzeOrca(files);
  if (warnings.length && analysis.strategy === 'convert') {
    analysis.strategy = 'extend';
    analysis.cost = 'medium';
  }
  return {
    analysis,
    url: null,
    commit: null,
    warnings,
  };
}
const input = process.argv[2];
if (!input)
  throw new Error(
    'Usage: node --import tsx scripts/orca/inspect.mts <GitHub URL | local package directory>',
  );
const report = /^[a-z]+:\/\//iu.test(input)
  ? await inspectGithubOrca(input, AbortSignal.timeout(75000))
  : await localPackage(input);
console.log(JSON.stringify(report, null, 2));
