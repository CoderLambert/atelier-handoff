/**
 * @file Reports static analysis against a fixed public GitHub revision.
 * @implementation Separates fetching and byte verification from analysis and marks incomplete input sets for review.
 * @updated 2027-01-01T02:46:00+08:00
 */
import type { OrcaReport } from '#shared/plugins/orca-market.js';
import { conversionFor } from './derived-package.js';
import { analyzeOrca } from './analysis/analyze.js';
import { fetchOrcaSources } from './source-files.js';
import type { GithubRead } from './github-read.js';

export async function inspectGithubOrca(
  url: string,
  signal: AbortSignal,
  read?: GithubRead,
): Promise<OrcaReport> {
  const data = await fetchOrcaSources(url, signal, read);
  signal.throwIfAborted();
  const analysis = analyzeOrca(data.files);
  if (data.warnings.length && analysis.strategy === 'convert') {
    analysis.strategy = 'extend';
    analysis.cost = 'medium';
  }
  const converted = conversionFor(data);
  const conversion =
    converted.kind === 'theme' || converted.kind === 'panel' ? { kind: converted.kind } : converted;
  return { analysis, conversion, url: data.url, commit: data.commit, warnings: data.warnings };
}
