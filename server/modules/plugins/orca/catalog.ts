/**
 * @file Synchronizes the official and community Orca catalogs on demand.
 * @implementation Preserves the last complete snapshot independently per source and resolves published mirror commits before deduplication.
 * @updated 2027-01-01T02:44:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { OrcaMarket, OrcaMarketEntry } from '#shared/plugins/orca-market.js';
import { parseGithubPluginUrl } from '../external/github-installer.js';
import { assertSafePluginRelativePath } from '../external/package-validator.js';
import { catalogCache, type CatalogSnapshot } from './catalog-cache.js';
import { githubRead, type GithubRead } from './github-read.js';

type Source = OrcaMarketEntry['source'];
const locations = { official: 'orca-plugins', community: 'orca-community-plugins' } as const;
const release = z.object({
  version: z.string().min(1),
  commit: z.string().regex(/^[a-f0-9]{40}$/u),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
  execution: z.string(),
  name: z.string(),
  contributes: z.array(z.object({ kind: z.string() })),
});
const catalog = z.object({
  catalogVersion: z.literal(2),
  plugins: z
    .array(
      z.object({
        id: z.string().min(1),
        description: z.string().default(''),
        categories: z.array(z.string()).default([]),
        source: z.object({ kind: z.literal('git'), url: z.string(), path: z.string().optional() }),
        releases: z.array(release).min(1),
      }),
    )
    .max(10000),
});
function decodeCatalog(bytes: Buffer, source: Source): OrcaMarketEntry[] {
  const parsed = catalog.parse(JSON.parse(bytes.toString('utf8')));
  return parsed.plugins.map((plugin) => {
    const current = plugin.releases[0];
    if (!current) throw new Error('Missing release');
    const { owner, repo, parts } = parseGithubPluginUrl(plugin.source.url);
    if (parts.length) throw new AppError('ORCA_BAD_CATALOG', 'Invalid source repository', 422);
    const subdir = plugin.source.path ?? '';
    if (subdir) assertSafePluginRelativePath(subdir);
    const url =
      'https://github.com/' +
      owner +
      '/' +
      repo +
      '/tree/' +
      current.commit +
      (subdir ? '/' + subdir.split('/').map(encodeURIComponent).join('/') : '');
    return {
      id: plugin.id,
      name: current.name,
      description: plugin.description,
      version: current.version,
      execution: current.execution,
      url,
      source,
      categories: plugin.categories,
      contributes: [...new Set(current.contributes.map((c) => c.kind))],
      commit: current.commit,
      contentHash: current.contentHash,
    };
  });
}
export function createMarket(read: GithubRead = githubRead, dataDir?: string) {
  const disk = dataDir ? catalogCache(dataDir) : undefined;
  const cache = new Map<Source, CatalogSnapshot>();
  interface Flight {
    controller: AbortController;
    done: Promise<CatalogSnapshot>;
    waiters: number;
  }
  const inflight = new Map<Source, Flight>();
  async function refresh(source: Source, signal: AbortSignal) {
    const bytes = await read(
      'https://raw.githubusercontent.com/stablyai/' + locations[source] + '/main/orca-catalog.json',
      12 * 1024 * 1024,
      signal,
    );
    const snapshot = { entries: decodeCatalog(bytes, source), updatedAt: new Date().toISOString() };
    signal.throwIfAborted();
    await disk?.save(source, snapshot);
    cache.set(source, snapshot);
    return snapshot;
  }
  async function sourceEntries(source: Source, force: boolean, signal: AbortSignal) {
    const cached = cache.get(source) ?? (await disk?.load(source));
    const prev = cache.get(source) ?? cached;
    if (prev) cache.set(source, prev);
    signal.throwIfAborted();
    if (prev && !force && Date.now() - Date.parse(prev.updatedAt) < 900000)
      return { ...prev, source, stale: false, error: null };
    let flight = inflight.get(source);
    if (!flight || flight.controller.signal.aborted) {
      const controller = new AbortController();
      const done = refresh(source, controller.signal).finally(() => {
        if (inflight.get(source)?.controller === controller) inflight.delete(source);
      });
      flight = { controller, done, waiters: 0 };
      inflight.set(source, flight);
    }
    flight.waiters++;
    let cancel = () => {};
    const aborted = new Promise<never>((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      const snapshot = await Promise.race([flight.done, aborted]);
      return { ...snapshot, source, stale: false, error: null };
    } catch (error) {
      signal.throwIfAborted();
      const latest = cache.get(source);
      return {
        entries: latest?.entries ?? [],
        updatedAt: latest?.updatedAt ?? null,
        source,
        stale: true,
        error: error instanceof Error ? error.message.slice(0, 300) : 'Catalog unavailable',
      };
    } finally {
      signal.removeEventListener('abort', cancel);
      if (--flight.waiters === 0) flight.controller.abort();
    }
  }
  return async (force = false, signal = new AbortController().signal): Promise<OrcaMarket> => {
    const results = await Promise.all(
      (['official', 'community'] as const).map((source) => sourceEntries(source, force, signal)),
    );
    const entries = new Map<string, OrcaMarketEntry>();
    for (const result of results)
      for (const item of result.entries) if (!entries.has(item.id)) entries.set(item.id, item);
    return {
      entries: [...entries.values()],
      sources: results.map(({ source, updatedAt, stale, error }) => ({
        source,
        updatedAt,
        stale,
        error,
      })),
    };
  };
}

export async function inspectOrcaUrl(url: string, signal: AbortSignal) {
  const { inspectGithubOrca } = await import('./inspection.js');
  return inspectGithubOrca(url, signal);
}
