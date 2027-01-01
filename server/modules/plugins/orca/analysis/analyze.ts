/**
 * @file Analyzes Orca package compatibility without executing upstream code.
 * @implementation Reads bounded manifest metadata, follows declared entries and summarizes distinct observed requirements with conservative conversion estimates.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { z } from 'zod';
import { parseExpression } from '@babel/parser';
import * as t from '@babel/types';
import { AppError } from '#shared/errors.js';
import type { OrcaEditorKind } from '#shared/plugins/orca-editors.js';
import type { OrcaAnalysis } from '#shared/plugins/orca-analysis.js';
import { convertOrca } from '../conversion/convert.js';
import { Evidence } from './evidence.js';
import { scanSources } from './source-tree.js';

const manifestFile = 'orca-plugin.json';
const name = z.string().trim().min(1).max(256);
const specification = z.object({
  id: name,
  name,
  version: name,
  execution: z.string().max(100).optional(),
  main: name.optional(),
  capabilities: z
    .array(z.union([name, z.object({ kind: name })]))
    .max(256)
    .default([]),
  contributes: z.record(z.string(), z.unknown()).default({}),
});
function load(files: ReadonlyMap<string, Buffer>) {
  const bytes = files.get(manifestFile);
  if (!bytes || bytes.length > 256 * 1024)
    throw new AppError('INVALID_INPUT', 'Missing or oversized Orca manifest', 400);
  try {
    return specification.parse(JSON.parse(bytes.toString('utf8')));
  } catch {
    throw new AppError('INVALID_INPUT', 'Invalid Orca manifest', 400);
  }
}
function contributionLines(bytes: Buffer | undefined) {
  const lines = new Map<string, number>();
  if (!bytes) return lines;
  try {
    const doc = parseExpression(bytes.toString('utf8'));
    if (!t.isObjectExpression(doc)) return lines;
    for (const prop of doc.properties) {
      if (
        !t.isObjectProperty(prop) ||
        !t.isStringLiteral(prop.key, { value: 'contributes' }) ||
        !t.isObjectExpression(prop.value)
      )
        continue;
      for (const field of prop.value.properties)
        if (t.isObjectProperty(field) && t.isStringLiteral(field.key))
          lines.set(field.key.value, field.loc?.start.line ?? 1);
    }
  } catch {
    /* Schema validation already checked JSON. Locations may be unavailable at parser limits. */
  }
  return lines;
}
const contribution = z.object({
  entry: name.optional(),
  ui: z.string().optional(),
  contentKind: z.string().optional(),
});
export function analyzeOrca(
  files: ReadonlyMap<string, Buffer>,
  reviewedEditor?: OrcaEditorKind,
): OrcaAnalysis {
  const m = load(files),
    evidence = new Evidence(m.id, reviewedEditor),
    entries: string[] = [];
  const execution = m.execution ?? 'unknown';
  const capabilities = [
    ...new Set(m.capabilities.map((c) => (typeof c === 'string' ? c : c.kind))),
  ].sort();
  const contributes = Object.keys(m.contributes)
    .filter((k) => {
      const v = m.contributes[k];
      return !Array.isArray(v) || v.length > 0;
    })
    .sort();
  if (!['data', 'declarative', 'sandboxed-ui', 'trusted-worker'].includes(execution))
    evidence.warnings.add('manifest_unknown_execution');
  if (capabilities.length) evidence.warnings.add('capability_review');
  if (m.main) entries.push(m.main);
  const worker = execution === 'trusted-worker' || Boolean(m.main);
  if (worker) {
    evidence.warnings.add('trusted_worker');
    evidence.add('runtime:upstream-worker', 'missing', manifestFile, 1);
    if (!m.main) evidence.uncertain('missing_entry', manifestFile, 1, 'source:worker-entry');
  }
  // Identity has no bearing on capability validation; inspection need not retain a source URL.
  const conversion = convertOrca(
    files,
    'https://github.com/inspection/source/tree/' + '0'.repeat(40),
  );
  const converted = Boolean(reviewedEditor) || conversion.kind !== 'unsupported';
  const lines = contributionLines(files.get(manifestFile));
  for (const key of contributes) {
    const line = lines.get(key) ?? 1;
    const items = m.contributes[key];
    if (key !== 'panels' && key !== 'customEditors') {
      if (!converted) evidence.warnings.add('contribution_gap');
      evidence.add('contributes.' + key, converted ? 'covered' : 'missing', manifestFile, line);
      continue;
    }
    const status = key === 'panels' || reviewedEditor ? 'covered' : 'review';
    evidence.add('contributes.' + key, status, manifestFile, line);
    if (key === 'customEditors' && !reviewedEditor) evidence.warnings.add('adapter_limited');
    if (!Array.isArray(items)) {
      evidence.uncertain('missing_entry', manifestFile, line, 'source:' + key);
      continue;
    }
    for (const raw of items) {
      const item = contribution.safeParse(raw);
      if (!item.success || !item.data.entry) {
        evidence.uncertain('missing_entry', manifestFile, line, 'source:' + key);
        continue;
      }
      if (item.data.ui && item.data.ui !== 'html')
        evidence.add('ui:' + item.data.ui, 'missing', manifestFile, line);
      if (item.data.contentKind === 'bytes')
        evidence.add('document:bytes', reviewedEditor ? 'covered' : 'missing', manifestFile, line);
      entries.push(item.data.entry);
    }
  }
  scanSources(files, entries, evidence);
  const requirements = [...evidence.entries.values()].sort((a, b) =>
    a.method < b.method ? -1 : a.method > b.method ? 1 : 0,
  );
  const observed = requirements.some(
    (r) =>
      !r.method.startsWith('source:') &&
      !r.method.startsWith('contributes.') &&
      !r.method.startsWith('runtime:'),
  );
  if (
    !requirements.length ||
    (!converted && ['trusted-worker', 'sandboxed-ui'].includes(execution) && !observed)
  )
    evidence.warnings.add('no_source_evidence');
  const covered = requirements.filter((r) => r.status === 'covered').length;
  const coverage =
    requirements.length && !evidence.warnings.has('no_source_evidence')
      ? Math.round((100 * covered) / requirements.length)
      : null;
  const custom =
    worker ||
    requirements.some((r) => r.method.startsWith('node:')) ||
    evidence.warnings.has('manifest_unknown_execution');
  const unresolved =
    !converted ||
    evidence.warnings.size > 0 ||
    !requirements.length ||
    requirements.some((r) => r.status === 'missing' || r.status === 'review');
  return {
    id: m.id,
    name: m.name,
    version: m.version,
    execution,
    capabilities,
    contributes,
    requirements,
    warnings: [...evidence.warnings].sort(),
    coverage,
    cost: custom ? 'high' : unresolved ? 'medium' : 'low',
    strategy: custom ? 'custom' : unresolved ? 'extend' : 'convert',
  };
}
