/**
 * @file Reports static analysis against a fixed public GitHub revision.
 * @implementation Reports verified editor conversions separately from static projections and unreviewed compatibility gaps.
 * @updated 2027-01-01T16:51:18+08:00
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
  const analysis = analyzeOrca(data.files, data.editor?.kind);
  if (data.warnings.length && analysis.strategy === 'convert') {
    analysis.strategy = 'extend';
    analysis.cost = 'medium';
  }
  const converted = conversionFor(data);
  const conversion =
    converted.kind === 'editor'
      ? { kind: converted.kind, editor: converted.editor }
      : converted.kind === 'theme' || converted.kind === 'panel'
        ? { kind: converted.kind }
        : converted;
  return { analysis, conversion, url: data.url, commit: data.commit, warnings: data.warnings };
}
