/**
 * @file Builds installable Atelier packages from three pinned local Orca samples.
 * @implementation Verifies every consumed upstream file before staging, bundles maintained adapters and publishes only a complete generation.
 * @updated 2027-01-01T02:33:55+08:00
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { z } from 'zod';
import { parseAndValidatePluginManifest } from '#server/modules/plugins/external/package-validator.js';
import { manifest, type Sample } from './catalog.mjs';

import { orcaPackages } from '#shared/plugins/orca-catalog.js';
import { permissionsFor } from './sdk/policy.js';

const source = import.meta.dirname;
const project = resolve(source, '../..');
const lock = z
  .record(z.string(), z.string().regex(/^[a-f0-9]{64}$/u))
  .parse(JSON.parse(await readFile(join(source, 'inputs.lock.json'), 'utf8')));
async function put(path: string, bytes: Uint8Array | string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
}
async function prepare(sample: Sample, stage: string, inputs: string, inputRoot: string) {
  const key = sample.directory;
  const root = join(stage, key);
  const frame = join(root, 'orca');
  let html = '';
  for (const [name, digest] of Object.entries(lock)) {
    if (!name.startsWith(key + '/')) continue;
    const path = join(inputRoot, name);
    const bytes = await readFile(path).catch((cause: unknown) => {
      throw new Error(
        'Missing pinned Orca input: ' + path + ' (pass the pkgs directory as the first argument)',
        { cause },
      );
    });
    if (createHash('sha256').update(bytes).digest('hex') !== digest)
      throw new Error('Orca input digest mismatch: ' + name);
    const rel = name.slice(key.length + 1);
    if (rel.endsWith('.html')) html = bytes.toString('utf8');
    else if (rel.startsWith('editor/assets/')) await put(join(frame, rel.slice(7)), bytes);
    else if (rel.endsWith('panel.css')) await put(join(frame, 'panel.css'), bytes);
    else if (rel.endsWith('.ts')) await put(join(inputs, rel), bytes);
    else await put(join(root, rel), bytes);
  }
  if (sample.format === 'typescript-panel') {
    await build({
      entryPoints: [join(inputs, 'src/panel/main.ts')],
      bundle: true,
      platform: 'browser',
      format: 'esm',
      minify: true,
      outfile: join(frame, 'main.js'),
      tsconfigRaw: {},
    });
    html = html.replace('src="./main.ts"', 'src="./main.js"');
  }
  if (sample.format === 'inline-panel') {
    const module = /<script type="module">([\s\S]*?)<\/script>/u.exec(html);
    if (!module?.[1]) throw new Error('Git panel script missing');
    await put(join(frame, 'app.js'), module[1]);
    html = html.replace(module[0], '<script type="module" src="./app.js"></script>');
  }
  html = html.replace(
    /<script type="module" src="([^"]+)"><\/script>/u,
    '<script type="application/json" data-orca-entry="$1"></script>',
  );
  if (!html.includes('data-orca-entry=')) throw new Error('Missing pinned Orca module');
  if (!html.includes('<head>')) throw new Error('Missing Orca document head: ' + key);
  await put(
    join(frame, 'index.html'),
    html.replace('<head>', '<head><script src="./frame.js"></script>'),
  );
  await build({
    entryPoints: [join(source, key, 'frame.ts')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    outfile: join(frame, 'frame.js'),
  });
  await build({
    entryPoints: [join(source, 'surface.tsx')],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    minify: true,
    external: ['react', 'react/jsx-runtime'],
    define: {
      ORCA_TITLE: JSON.stringify(sample.name),
      ORCA_TITLE_ZH: JSON.stringify(sample.zh),
    },
    outfile: join(root, 'dist/client/index.mjs'),
  });
  if (permissionsFor(sample).includes('backend-worker'))
    await build({
      entryPoints: [join(source, key, 'worker.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node24',
      minify: true,
      tsconfig: join(project, 'tsconfig.json'),
      outfile: join(root, 'worker/index.mjs'),
    });
  const raw = JSON.stringify(manifest(sample), null, 2) + '\n';
  parseAndValidatePluginManifest(raw, new Set(await readdir(root, { recursive: true })));
  await put(join(root, 'atelier-plugin.json'), raw);
}
export async function buildPackages(inputRoot: string, output: string) {
  const local = dirname(output);
  await mkdir(local, { recursive: true });
  const work = await mkdtemp(join(local, '.orca-build-'));
  const stage = join(work, 'packages');
  try {
    for (const sample of orcaPackages)
      await prepare(sample, stage, join(work, 'inputs', sample.directory), inputRoot);
    // Hold the publish lock only across the final directory swap.
    const publishLock = join(local, '.orca-publish');
    await mkdir(publishLock);
    try {
      const backup = join(work, 'previous');
      const moved = await rename(output, backup).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return false;
          throw error;
        },
      );
      try {
        await rename(stage, output);
      } catch (error) {
        if (moved) await rename(backup, output);
        throw error;
      }
    } finally {
      await rm(publishLock, { recursive: true, force: true });
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  const output = join(project, '.local', 'orca-plugins');
  await buildPackages(
    resolve(process.argv[2] ?? join(homedir(), 'Downloads/atelier-orca-compat-124/pkgs')),
    output,
  );
  console.log('Built Excalidraw, Workspace Scripts and Git Control in ' + output);
}
