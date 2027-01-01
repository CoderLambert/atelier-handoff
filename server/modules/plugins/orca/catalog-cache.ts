/**
 * @file Stores one verified catalog snapshot per upstream source.
 * @implementation Uses bounded no-follow reads, validates persisted entries and atomically replaces complete successful snapshots.
 * @updated 2027-01-01T02:46:00+08:00
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  atomicWriteRegularFileNoFollow,
  readRegularFileNoFollow,
} from '#server/infra/platform/fs-safe.js';
import { orcaMarketEntrySchema, type OrcaMarketEntry } from '#shared/plugins/orca-market.js';

const saved = z.object({
  updatedAt: z.iso.datetime(),
  entries: z.array(orcaMarketEntrySchema).max(10000),
});
export type CatalogSnapshot = z.infer<typeof saved>;
export function catalogCache(dataDir: string) {
  const root = join(dataDir, 'orca-market');
  const file = (source: OrcaMarketEntry['source']) => join(root, source + '.json');
  return {
    async load(source: OrcaMarketEntry['source']) {
      try {
        const data = saved.parse(
          JSON.parse(
            (await readRegularFileNoFollow(file(source), { maxBytes: 12 * 1024 * 1024 })).toString(
              'utf8',
            ),
          ),
        );
        if (
          data.entries.every((entry) => entry.source === source) &&
          Date.parse(data.updatedAt) <= Date.now()
        )
          return data;
      } catch {
        /* A missing, stale-format or corrupt cache is replaced after a successful fetch. */
      }
      return undefined;
    },
    async save(source: OrcaMarketEntry['source'], snapshot: CatalogSnapshot) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      await atomicWriteRegularFileNoFollow(file(source), Buffer.from(JSON.stringify(snapshot)));
    },
  };
}
