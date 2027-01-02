/**
 * @file Linux 发布包运行时、桌面壳、前端资源与许可证装配。
 * @implementation 装配 Linux 桌面、独立预览滚轮脚本与服务端运行时资源。
 * @updated 2027-01-02T13:58:27+08:00
 */
import { chmod, lstat, mkdir, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { build, type BuildOptions } from 'esbuild';
import { RUNTIME_MIGRATIONS } from '../release-manifest.mjs';
import {
  ELECTRON_FILES,
  EXAMPLE_EXTENSIONS,
  LICENSE_NAME,
  ORM_LICENSE,
  ORM_VERSION,
  PLAYWRIGHT_NOTICE,
  RENDERER_EXTENSIONS,
  SHUNT,
  SHUNT_LICENSES,
  SQLITE_NATIVE_BINDING,
  SUPPLEMENTAL_LICENSES,
} from './constants.mjs';
import { exists, files, hashFile, putJson } from './context.mjs';
import type {
  LicenseEntry,
  LicenseText,
  PackageContext,
  ShuntRelease,
  StagedAssetHash,
  StagedDependency,
  ValidatedInputs,
} from './types.mjs';

export interface StagedDesktopAndRuntime {
  desktopInputs: { main: string[]; preload: string[] };
  entryPoints: string[];
  migrations: StagedAssetHash[];
}

export async function stageElectronDesktopAndMigrations(
  ctx: PackageContext,
  validated: ValidatedInputs,
): Promise<StagedDesktopAndRuntime> {
  const { root, stage, runtime, inputPlugin } = ctx;
  const { project, electronDist } = validated;

  await mkdir(runtime, { recursive: true });
  for (const name of ELECTRON_FILES)
    await ctx.copy(join(electronDist, name), join(stage, name === 'electron' ? 'atelier' : name));
  // Some Electron Linux distributions omit the standalone ANGLE libraries.
  for (const name of ['libEGL.so', 'libGLESv2.so'])
    if (await exists(join(electronDist, name)))
      await ctx.copy(join(electronDist, name), join(stage, name));
  for (const name of await files(join(electronDist, 'locales'))) {
    if (!/^[A-Za-z0-9_-]+\.pak$/.test(name)) throw new Error(`Unexpected Electron locale: ${name}`);
    await ctx.copy(join(electronDist, 'locales', name), join(stage, 'locales', name));
  }
  const app = join(stage, 'resources/app');
  await mkdir(app, { recursive: true });
  const desktopInputs = {
    main: await ctx.compileDesktop('desktop/main.mts', join(app, 'main.mjs'), false),
    preload: [
      ...(await ctx.compileDesktop('desktop/preload.cts', join(app, 'preload.cjs'), true)),
      ...(await ctx.compileDesktop(
        'desktop/browser/preview-wheel.cts',
        join(app, 'preview-wheel.cjs'),
        true,
      )),
    ],
  };
  await putJson(join(app, 'package.json'), {
    name: project.name,
    productName: 'atelier',
    version: project.version,
    type: 'module',
    main: 'main.mjs',
    desktopName: 'atelier.desktop',
  });
  const entryPoints: string[] = [];
  for (const directory of ['server', 'shared'])
    for (const name of await files(join(root, directory)))
      if (name.endsWith('.ts') && !name.endsWith('.d.ts')) entryPoints.push(`${directory}/${name}`);
  // Keep import.meta.url beneath server/: it derives the installed runtime root.
  const runtimeBuild: BuildOptions = {
    absWorkingDir: root,
    entryPoints,
    outdir: runtime,
    outbase: root,
    bundle: false,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    sourcemap: false,
    legalComments: 'eof',
    plugins: [inputPlugin],
  };
  await build(runtimeBuild);
  const migrations: StagedAssetHash[] = [];
  for (const path of RUNTIME_MIGRATIONS) {
    await ctx.copy(join(root, path), join(runtime, path));
    migrations.push({
      path: `resources/runtime/${path}`,
      sha256: await hashFile(join(runtime, path)),
    });
  }

  return { desktopInputs, entryPoints, migrations };
}

export async function stageRuntimeBinariesAndAssets(
  ctx: PackageContext,
  validated: ValidatedInputs,
): Promise<ShuntRelease> {
  const { root, stage, runtime, deps } = ctx;
  const { project, node, nodeLicense, shunt, releasePackages } = validated;

  await putJson(join(runtime, 'package.json'), {
    name: `${project.name}-runtime`,
    version: project.version,
    type: 'module',
    imports: Object.fromEntries(
      Object.entries(project.imports ?? {}).filter(([key]) => !key.startsWith('#desktop/')),
    ),
    dependencies: Object.fromEntries(
      deps.runtimeRoots.map((name) => [
        name,
        ctx.requirePackage(releasePackages, name).manifest.version,
      ]),
    ),
  });
  await ctx.copy(node, join(runtime, 'bin/node'), 0o755);
  await ctx.copy(nodeLicense, join(stage, 'resources/licenses/node-LICENSE'));
  // Copy only the pinned executable and legal texts, never gateway config or data.
  await ctx.copy(shunt, join(stage, SHUNT.path), 0o755);
  const shuntLicenseTexts: LicenseText[] = [];
  for (const text of SHUNT_LICENSES) {
    const source = join(root, 'docs/licenses', `shunt-${SHUNT.version}-${text.name}.txt`);
    if ((await ctx.rememberInput(source, 'shunt-license')) !== text.sha256)
      throw new Error(`Shunt ${SHUNT.version} ${text.name} does not match its pinned source.`);
    const destination = `resources/licenses/shunt/${text.name}`;
    await ctx.copy(source, join(stage, destination), 0o644);
    shuntLicenseTexts.push({ path: destination, sha256: text.sha256 });
  }
  for (const name of await files(join(root, 'dist/client'))) {
    if (
      name.split('/').some((part) => part.startsWith('.')) ||
      !RENDERER_EXTENSIONS.includes(extname(name))
    )
      throw new Error(`Unallowlisted renderer resource: ${name}`);
    await ctx.copy(join(root, 'dist/client', name), join(runtime, 'dist/client', name));
  }
  for (const name of ['index.html', 'app.js', 'styles.css'])
    await ctx.copy(join(root, 'prototype', name), join(runtime, 'prototype', name));
  if (await exists(join(root, 'examples')))
    for (const name of await files(join(root, 'examples'))) {
      if (name.split('/').some((part) => part.startsWith('.')))
        throw new Error(`Unallowlisted example resource: ${name}`);
      // Match Windows packaging: ship only allowlisted example assets and skip
      // plugin sources/build outputs under examples/plugins.
      if (!EXAMPLE_EXTENSIONS.includes(extname(name).toLowerCase())) continue;
      await ctx.copy(join(root, 'examples', name), join(runtime, 'examples', name));
    }

  return { ...SHUNT, texts: shuntLicenseTexts };
}

export async function stageDependenciesAndLicenses(
  ctx: PackageContext,
  validated: ValidatedInputs,
): Promise<{ stagedDependencies: StagedDependency[]; licenseInventory: LicenseEntry[] }> {
  const { root, stage, runtime, deps } = ctx;
  const { project, lock, releasePackages, orm, sqliteDriver } = validated;

  const stagedDependencies: StagedDependency[] = [];
  for (const item of releasePackages) {
    const selected = await ctx.packageFiles(join(root, item.path), item.manifest);
    if (!selected.includes('package.json'))
      throw new Error(`No package manifest selected: ${item.path}`);
    if (
      item.manifest.name === sqliteDriver.manifest.name &&
      (selected.filter((name) => extname(name) === '.node').length !== 1 ||
        !selected.includes(SQLITE_NATIVE_BINDING))
    )
      throw new Error('SQLite release must contain exactly the Linux x64 prebuild.');
    const keyring = deps.keyringNativeTarget;
    if (
      item.manifest.name === keyring.name &&
      (selected.filter((name) => extname(name) === '.node').length !== 1 ||
        !selected.includes(keyring.binding) ||
        !selected.includes(deps.keyringNativeLicense))
    )
      throw new Error('Keyring release must contain the Linux x64 binding and its license.');
    const astGrepLinux = deps.astGrepNativeTarget;
    if (
      item.manifest.name === astGrepLinux.name &&
      (!selected.includes(astGrepLinux.binary) || selected.includes('sg'))
    )
      throw new Error(
        `ast-grep release must contain only ${astGrepLinux.binary} in ${astGrepLinux.name}.`,
      );
    for (const name of selected) {
      const targetPath = join(runtime, item.path, name);
      await ctx.copy(join(root, item.path, name), targetPath);
      if (item.manifest.name === astGrepLinux.name && name === astGrepLinux.binary)
        await chmod(targetPath, 0o755);
    }
    stagedDependencies.push({
      path: item.path,
      name: item.manifest.name,
      version: item.manifest.version,
      files: selected,
    });
  }

  // License evidence covers compiled renderer/desktop dependencies and the runtime.
  const licensedPackages = await ctx.closure(
    [
      ...Object.keys(project.dependencies ?? {}),
      deps.keyringNativeTarget.name,
      deps.astGrepNativeTarget.name,
    ],
    lock,
    false,
  );
  const licenseInventory: LicenseEntry[] = [];
  for (const item of licensedPackages) {
    const source = join(root, item.path);
    const names = (await readdir(source))
      .filter(
        (name) =>
          LICENSE_NAME.test(name) ||
          (item.manifest.name.startsWith('@anthropic-ai/claude-agent-sdk') && name === 'README.md'),
      )
      .sort();
    if (item.manifest.name === 'playwright-core')
      names.push(...(await files(source)).filter((name) => PLAYWRIGHT_NOTICE.test(name)).sort());
    const texts: LicenseText[] = [];
    for (const name of names) {
      if (!(await lstat(join(source, name))).isFile()) continue;
      const destination = `resources/licenses/${item.path}/${name}`;
      await ctx.copy(join(source, name), join(stage, destination));
      texts.push({ path: destination, sha256: await hashFile(join(stage, destination)) });
    }
    if (!texts.length) {
      if (
        item.manifest.name === deps.astGrepCliPackage ||
        item.manifest.name === deps.astGrepNativeTarget.name
      ) {
        const destination = `resources/licenses/${item.path}/LICENSE-upstream.txt`;
        await ctx.copy(join(root, deps.astGrepLicenseFile), join(stage, destination));
        texts.push({ path: destination, sha256: await hashFile(join(stage, destination)) });
      }
    }
    if (!texts.length) {
      const supplement = `${item.manifest.name}-${item.manifest.version}`;
      if (SUPPLEMENTAL_LICENSES.includes(supplement)) {
        const destination = `resources/licenses/${item.path}/LICENSE-upstream.txt`;
        const supplementSource = join(root, 'docs/licenses', `${supplement}.txt`);
        if (
          item.manifest.name === 'drizzle-orm' &&
          (await ctx.rememberInput(supplementSource, 'orm-license')) !== ORM_LICENSE.sha256
        )
          throw new Error(
            `Drizzle ${ORM_VERSION} LICENSE does not match its pinned upstream source.`,
          );
        await ctx.copy(supplementSource, join(stage, destination));
        const text: LicenseText = {
          path: destination,
          sha256: await hashFile(join(stage, destination)),
        };
        if (item.manifest.name === 'drizzle-orm') text.source = ORM_LICENSE.source;
        texts.push(text);
      }
    }
    licenseInventory.push({
      name: item.manifest.name,
      version: item.manifest.version,
      dependencyPath: item.path,
      license: item.manifest.license ?? 'UNDECLARED',
      shippedAsRuntimePackage: stagedDependencies.some((dep) => dep.path === item.path),
      texts,
      missingLicenseText: texts.length === 0,
    });
  }
  for (const item of [orm, sqliteDriver])
    if (
      !licenseInventory.some(
        (entry) =>
          entry.dependencyPath === item.path &&
          entry.version === item.manifest.version &&
          entry.shippedAsRuntimePackage &&
          !entry.missingLicenseText,
      )
    )
      throw new Error(`Runtime license inventory is incomplete for ${item.manifest.name}.`);

  return { stagedDependencies, licenseInventory };
}
