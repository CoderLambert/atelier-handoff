/**
 * @file Resolves a public GitHub Orca package to immutable file metadata.
 * @implementation Separates branch/ref resolution from bounded tree traversal and checks downloaded content against Git blob ids.
 * @updated 2027-01-01T02:45:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { parseGithubPluginUrl } from '../external/github-installer.js';
import { assertUniqueCaseInsensitivePaths, gitBlobSha1 } from '../external/package-validator.js';
import { githubRead, type GithubRead } from './github-read.js';

const sha = z.string().regex(/^[0-9a-f]{40}$/u);
const entry = z.object({
  path: z.string(),
  mode: z.string(),
  type: z.string(),
  size: z.number().int().nonnegative().optional(),
  sha,
});
const tree = z.object({ sha, truncated: z.boolean(), tree: z.array(entry).max(100000) });
const commitInfo = z.object({ sha, commit: z.object({ tree: z.object({ sha }) }) });
const pinnedInfo = z.object({ sha, tree: z.object({ sha }) });
const blob = entry.extend({ size: z.number().int().nonnegative() });
export type OrcaBlob = z.infer<typeof blob>;
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const missing = () =>
  new AppError('ORCA_SOURCE_MISSING', 'No orca-plugin.json found at this GitHub location', 404);

export async function locateOrcaTree(
  input: string,
  signal: AbortSignal,
  read: GithubRead = githubRead,
) {
  if (input.length > 2048 || /[?#\\]/u.test(input) || /\/(?:\.|%2e){1,2}(?:\/|$)/iu.test(input))
    throw new AppError('ORCA_BAD_SOURCE', 'Invalid GitHub URL', 400);
  const parsed = parseGithubPluginUrl(
    input.replace(
      /^(https:\/\/github\.com\/[\w-]+\/[\w.-]+)\/commit\/([a-f0-9]{40})\/?$/iu,
      '$1/tree/$2',
    ),
  );
  const { owner, repo, parts } = parsed;
  const base = 'https://api.github.com/repos/' + owner + '/' + repo;
  const pinned = parts[0] && sha.safeParse(parts[0]).success;
  const candidates = pinned || parts[0]?.includes('/') ? 1 : Math.max(1, parts.length);
  if (candidates > 16) throw new AppError('ORCA_BUDGET', 'Too many ambiguous ref segments', 413);
  let metadataBytes = 24 * 1024 * 1024;
  let metadataRequests = 0;
  async function json(path: string, limit: number): Promise<unknown> {
    if (++metadataRequests > 48 || metadataBytes <= 0)
      throw new AppError('ORCA_BUDGET', 'Metadata budget exhausted', 413);
    const bytes = await read(base + path, Math.min(metadataBytes, limit), signal);
    metadataBytes -= bytes.length;
    return JSON.parse(bytes.toString('utf8'));
  }
  async function getTree(id: string, recursive: boolean) {
    const t = tree.parse(
      await json('/git/trees/' + id + (recursive ? '?recursive=1' : ''), 12 * 1024 * 1024),
    );
    if (t.sha !== id) throw new AppError('ORCA_SOURCE_CHANGED', 'Unexpected Git tree id', 409);
    return t;
  }
  for (let n = 1; n <= candidates; n++) {
    const ref = parts.slice(0, n).join('/') || 'HEAD';
    const subdir = parts.slice(n).join('/');
    let commit: string;
    let treeId: string;
    try {
      if (pinned) {
        const info = pinnedInfo.parse(await json('/git/commits/' + ref, 256 * 1024));
        if (info.sha !== ref)
          throw new AppError('ORCA_SOURCE_CHANGED', 'Unexpected Git commit id', 409);
        commit = info.sha;
        treeId = info.tree.sha;
      } else {
        const info = commitInfo.parse(
          await json('/commits/' + encodeURIComponent(ref), 5 * 1024 * 1024),
        );
        commit = info.sha;
        treeId = info.commit.tree.sha;
      }
    } catch (e) {
      if (e instanceof AppError && [404, 422].includes(e.status) && !pinned) continue;
      throw e;
    }
    let result = await getTree(treeId, true);
    let prefix = subdir ? subdir + '/' : '';
    // For truncated monorepos, walk directly to the requested package and query its own tree.
    if (result.truncated && subdir) {
      let found = true;
      for (const segment of subdir.split('/')) {
        const direct = await getTree(treeId, false);
        const child = direct.tree.find(
          (e) => e.path === segment && e.type === 'tree' && e.mode === '040000',
        );
        if (!child) {
          found = false;
          break;
        }
        treeId = child.sha;
      }
      if (!found) continue;
      result = await getTree(treeId, true);
      prefix = '';
    }
    if (result.truncated)
      throw new AppError('ORCA_BUDGET', 'GitHub truncated this source tree', 413);
    const relevant = result.tree.filter((e) => e.path.startsWith(prefix) && e.type !== 'tree');
    if (!relevant.some((e) => e.path === prefix + 'orca-plugin.json')) continue;
    if (relevant.length > 4000)
      throw new AppError('ORCA_BUDGET', 'Too many files in Orca package', 413);
    const files = relevant.map((e) => {
      if (e.type !== 'blob' || !['100644', '100755'].includes(e.mode))
        throw new AppError('ORCA_BAD_ENTRY', 'Unsupported Git entry: ' + e.path, 422);
      return blob.parse({ ...e, path: e.path.slice(prefix.length) });
    });
    assertUniqueCaseInsensitivePaths(files.map((e) => e.path));
    const url =
      'https://github.com/' +
      owner +
      '/' +
      repo +
      '/tree/' +
      commit +
      (subdir ? '/' + encodePath(subdir) : '');
    const rawBase =
      'https://raw.githubusercontent.com/' +
      owner +
      '/' +
      repo +
      '/' +
      commit +
      '/' +
      (subdir ? encodePath(subdir) + '/' : '');
    const load = async (file: OrcaBlob) => {
      const bytes = await read(rawBase + encodePath(file.path), file.size, signal);
      if (bytes.length !== file.size || gitBlobSha1(bytes) !== file.sha)
        throw new AppError(
          'ORCA_SOURCE_CHANGED',
          'Git blob verification failed: ' + file.path,
          409,
        );
      return bytes;
    };
    return { url, commit, files, load, owner, repo, ref, subdir };
  }
  throw missing();
}
