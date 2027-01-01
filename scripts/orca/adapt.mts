/**
 * @file Generates an independently installable Atelier package or a structured adaptation gap report.
 * @implementation Resolves a pinned public GitHub tree, verifies source and license blobs, and writes exclusively to a new output directory.
 * @updated 2027-01-01T03:07:32+08:00
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { readRegularFileNoFollow } from '#server/infra/platform/fs-safe.js';
import { execFile } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import { reviewedRecipeSchema } from './generator/reviewed-recipe.mjs';
import { dirname, join, resolve } from 'node:path';
import { fetchOrcaSources } from '#server/modules/plugins/orca/source-files.js';
import { locateOrcaTree } from '#server/modules/plugins/orca/source-tree.js';
import { githubRead, type GithubRead } from '#server/modules/plugins/orca/github-read.js';
import { generateAdapter, validatePinned } from './generator/build.mjs';
const args = parseArgs({
  options: { out: { type: 'string' }, recipe: { type: 'string' } },
  allowPositionals: true,
});
const [url] = args.positionals;
if (!url || args.positionals.length !== 1)
  throw new Error(
    'Usage: node --import tsx scripts/orca/adapt.mts <pinned GitHub tree URL> [--out <new directory>] [--recipe <review.json>]',
  );
const commit = validatePinned(url);
const recipe = args.values.recipe
  ? reviewedRecipeSchema.parse(
      JSON.parse(
        (await readRegularFileNoFollow(args.values.recipe, { maxBytes: 65536 })).toString('utf8'),
      ),
    )
  : undefined;
if (recipe && recipe.source !== url) throw new Error('Recipe URL differs from requested source');
const signal = AbortSignal.timeout(90000);
const cache = new Map<string, Promise<Buffer>>();
const read: GithubRead = (u, limit, s) => {
  const key = u + ' ' + limit;
  const pending = cache.get(key) ?? githubRead(u, limit, s);
  cache.set(key, pending);
  return pending;
};
const input = await fetchOrcaSources(url, signal, read);
if (input.commit !== commit || input.url !== url) throw new Error('Pinned source mismatch');
const tree = await locateOrcaTree(url, signal, read);
const licenses = new Map<string, Buffer>();
for (const file of tree.files.filter((f) =>
  /^(?:LICENSE|COPYING|NOTICE)(?:\.[a-z]+)?$/iu.test(f.path),
)) {
  if (file.size > 131072 || licenses.size >= 8)
    throw new Error('License notice exceeds inspection budget');
  licenses.set(file.path, await tree.load(file));
}
const out = resolve(
  args.values.out ??
    '.local/orca-generated/' + createHash('sha256').update(url).digest('hex').slice(0, 20),
);
await mkdir(dirname(out), { recursive: true });
await mkdir(out, { mode: 0o700 });
const staging = await mkdtemp(join(out, '.verify-'));
try {
  const pending = join(staging, 'candidate');
  const report = await generateAdapter({ ...input, licenses, recipe }, pending);
  if (report.status === 'generated') {
    try {
      const run = await promisify(execFile)(
        process.execPath,
        ['--import', 'tsx', '--test', join(pending, 'verify.test.mts')],
        { timeout: 75000, maxBuffer: 1048576 },
      );
      await writeFile(join(out, 'verification.log'), run.stdout + run.stderr, { flag: 'wx' });
    } catch (error) {
      await writeFile(
        join(out, 'report.json'),
        JSON.stringify(
          {
            ...report,
            status: 'verification_failed',
            error: error instanceof Error ? error.message : 'browser_validation_failed',
          },
          null,
          2,
        ),
        { flag: 'wx' },
      );
      throw error;
    }
    await rename(join(pending, 'verify.test.mts'), join(out, 'verify.test.mts'));
    await rename(join(pending, 'package'), join(out, 'package'));
  }
  await rename(join(pending, 'report.json'), join(out, 'report.json'));
  console.log(
    JSON.stringify(
      { status: report.status, output: out, report: join(out, 'report.json') },
      null,
      2,
    ),
  );
  if (report.status === 'blocked') process.exitCode = 2;
} finally {
  await rm(staging, { recursive: true, force: true });
}
