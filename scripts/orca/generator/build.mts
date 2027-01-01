/**
 * @file Generates inspectable Orca adapter packages and machine-readable gap reports.
 * @implementation Reuses the static converter before selecting an isolated interaction recipe; validates every emitted manifest and records input/output hashes.
 * @updated 2027-01-01T03:07:32+08:00
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { analyzeOrca } from '#server/modules/plugins/orca/analysis/analyze.js';
import { convertOrca } from '#server/modules/plugins/orca/conversion/convert.js';
import {
  assertSafePluginRelativePath,
  parseAndValidatePluginManifest,
} from '#server/modules/plugins/external/package-validator.js';
import type { ReviewedRecipe } from './reviewed-recipe.mjs';
import { interactivePanel } from './interactive-panel.mjs';
import { verificationTest } from './verify-template.mjs';

const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const pinned = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/tree\/([a-f0-9]{40})(?:\/[\w.-]+)*$/u;
export function validatePinned(url: string) {
  const commit = pinned.exec(url)?.[1];
  if (!commit || new URL(url).href !== url || url.split('/').some((v) => v === '.' || v === '..'))
    throw new Error('A canonical GitHub tree URL with a full 40-character commit is required');
  return commit;
}
const sourceMetadata = z.object({
  license: z.string().optional(),
  repository: z.string().optional(),
  publisher: z.string().optional(),
});
export async function generateAdapter(
  input: {
    url: string;
    files: ReadonlyMap<string, Buffer>;
    warnings: string[];
    recipe?: ReviewedRecipe;
    licenses?: ReadonlyMap<string, Buffer>;
  },
  out: string,
) {
  const commit = validatePinned(input.url);
  const analysis = analyzeOrca(input.files);
  const metadata = sourceMetadata.safeParse(
    JSON.parse(input.files.get('orca-plugin.json')?.toString('utf8') ?? '{}'),
  );
  const provenance = {
    url: input.url,
    commit,
    metadata: metadata.success ? metadata.data : {},
    inputs: [...input.files].map(([path, bytes]) => ({ path, sha256: sha(bytes) })),
  };
  const converted = convertOrca(input.files, input.url);
  function project() {
    if (input.warnings.length) return { blocked: 'incomplete_source' };
    if (converted.kind === 'mcp') return { blocked: 'use_project_mcp_import' };
    if (converted.kind === 'unsupported' || input.recipe) {
      try {
        return interactivePanel(input.files, input.url, input.recipe);
      } catch (error) {
        return {
          blocked:
            error instanceof Error && /^[a-z_]+$/u.test(error.message)
              ? error.message
              : converted.kind === 'unsupported'
                ? converted.reason
                : 'inconsistent_review',
        };
      }
    }
    const manifest = {
      ...converted.manifest,
      id: 'orca-generated.' + converted.manifest.id.slice('orca-converted.'.length),
    };
    return {
      manifest,
      actions: [],
      contents: converted.contents.map((f) =>
        f.path === 'atelier-plugin.json'
          ? { ...f, bytes: Buffer.from(JSON.stringify(manifest, null, 2)) }
          : f,
      ),
      recipe: 'static-' + converted.kind,
    };
  }
  const result = project();
  await mkdir(dirname(out), { recursive: true });
  await mkdir(out, { mode: 0o700 });
  if ('blocked' in result) {
    const report = {
      status: 'blocked' as const,
      reason: result.blocked,
      analysis,
      warnings: input.warnings,
      provenance,
    };
    await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', {
      flag: 'wx',
    });
    return report;
  }
  const files = [...result.contents];
  for (const [name, bytes] of input.licenses ?? []) files.push({ path: 'notices/' + name, bytes });

  for (const f of files) assertSafePluginRelativePath(f.path);
  const manifest = parseAndValidatePluginManifest(
    JSON.stringify(result.manifest),
    new Set(files.map((f) => f.path)),
  );
  if (manifest.trustLevel !== 'sandboxed' || manifest.permissions.length || manifest.serverEntry)
    throw new Error('Unexpected generated permissions');
  const report = {
    status: 'generated' as const,
    recipe: result.recipe,
    review: input.recipe,
    id: manifest.id,
    analysis,
    provenance,
    actions: result.actions,
    files: files.map((f) => ({ path: f.path, sha256: sha(f.bytes) })),
  };
  for (const f of files) {
    const target = join(out, 'package', f.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, f.bytes, { flag: 'wx' });
  }
  await writeFile(join(out, 'verify.test.mts'), verificationTest, { flag: 'wx' });
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  return report;
}
