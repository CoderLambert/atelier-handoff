/**
 * @file Collects the inputs needed by the read-only Orca source analyzer.
 * @implementation Fetches locked editor release files directly and otherwise prioritizes declared source entries within analyzer budgets.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { AppError } from '#shared/errors.js';
import { z } from 'zod';
import { githubRead, type GithubRead } from './github-read.js';
import { fetchReviewedEditor } from './editor-release.js';
import { locateOrcaTree } from './source-tree.js';

const manifestPaths = z.object({
  main: z.string().optional(),
  contributes: z.record(z.string(), z.unknown()).optional(),
});
function isOrcaSource(path: string) {
  return (
    /\.(?:[cm]?[jt]sx?|html?|json|css)$/iu.test(path) &&
    !/(?:^|\/)(?:node_modules|\.git|__tests__|tests?|fixtures|coverage)\/|(?:^|\/)(?:package-lock|tsconfig|yarn\.lock)\.json$|\.(?:test|spec)\.[cm]?[jt]sx?$/iu.test(
      path,
    )
  );
}
export function selectOrcaSources<T extends { path: string; size: number }>(
  first: Buffer,
  candidates: readonly T[],
) {
  const declared = manifestPaths.parse(JSON.parse(first.toString('utf8')));
  const paths = new Set([declared.main?.replace(/^\.\//u, '')]);
  for (const kind of ['panels', 'customEditors']) {
    const entries = z
      .array(z.object({ entry: z.string().optional() }))
      .safeParse(declared.contributes?.[kind]);
    if (entries.success) for (const e of entries.data) paths.add(e.entry?.replace(/^\.\//u, ''));
  }
  const remaining = candidates
    .filter((f) => f.path !== 'orca-plugin.json' && (paths.has(f.path) || isOrcaSource(f.path)))
    .sort(
      (a, b) =>
        Number(paths.has(b.path)) - Number(paths.has(a.path)) ||
        Number(a.path.startsWith('editor/assets/')) - Number(b.path.startsWith('editor/assets/')) ||
        a.path.localeCompare(b.path, 'en'),
    );
  let total = first.length;
  let count = 0;
  const queue = remaining.filter((f) => {
    if (count >= 100 || f.size > 3 * 1024 * 1024 || total + f.size > 8 * 1024 * 1024) return false;
    count++;
    total += f.size;
    return true;
  });
  const skipped = remaining.length - queue.length;
  const warnings = skipped ? ['Source budget skipped ' + skipped + ' file(s)'] : [];
  if (
    declared.contributes?.mcpServers !== undefined &&
    candidates.some((f) => /(?:^|\/)native(?:\/|$)/iu.test(f.path))
  ) {
    warnings.push('MCP package contains native files and requires manual review');
  }
  return { queue, warnings };
}
export async function fetchOrcaSources(
  url: string,
  signal: AbortSignal,
  read: GithubRead = githubRead,
) {
  const controller = new AbortController();
  const scoped = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(75000)]);
  try {
    const reviewed = await fetchReviewedEditor(url, read, scoped);
    if (reviewed) return reviewed;
    const pinned = await locateOrcaTree(url, scoped, read);
    const manifest = pinned.files.find((f) => f.path === 'orca-plugin.json');
    if (!manifest || manifest.size > 128 * 1024)
      throw new AppError('ORCA_MANIFEST', 'Missing or oversized Orca manifest', 422);
    const first = await pinned.load(manifest);
    const { queue, warnings } = selectOrcaSources(first, pinned.files);
    const files = new Map([[manifest.path, first]]);
    const iterator = queue.values();
    await Promise.all(
      Array.from({ length: Math.min(queue.length, 6) }, async () => {
        for (const f of iterator) files.set(f.path, await pinned.load(f));
      }),
    );
    return {
      editor: undefined,
      url: pinned.url,
      source: {
        kind: 'github' as const,
        orca: true as const,
        owner: pinned.owner,
        repo: pinned.repo,
        ref: pinned.ref,
        subdir: pinned.subdir,
        commitSha: pinned.commit,
      },
      commit: pinned.commit,
      files: new Map([...files].sort(([a], [b]) => a.localeCompare(b, 'en'))),
      warnings,
    };
  } finally {
    controller.abort();
  }
}
