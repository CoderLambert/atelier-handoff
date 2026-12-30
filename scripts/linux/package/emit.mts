/**
 * @file Linux 发布包清单生成、归档打包与原子发布。
 * @implementation 生成许可证/发布/输入/资源清单，创建 tar.zst 与 Arch pkg 归档，校验清单并执行带回滚的原子发布。
 * @updated 2026-12-29T18:46:00-08:00
 */
import { copyFile, lstat, mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import {
  terminalNativeResource,
  terminalReleaseSchema,
  terminalRuntimeVersions,
} from '../terminal-resources.mjs';
import {
  ELECTRON_VERSION,
  NATIVE_CLI,
  NODE_LICENSE_SHA256,
  SHUNT,
  SQLITE_NATIVE_BINDING,
} from './constants.mjs';
import { exists, files, hashFile, put, putJson } from './context.mjs';
import {
  safeRelative,
  type InventoryEntry,
  type LicenseEntry,
  type PackageContext,
  type ResourceInventory,
  type ShuntRelease,
  type SqliteRelease,
  type StagedAssetHash,
  type StagedDependency,
  type TerminalRelease,
  type ValidatedInputs,
} from './types.mjs';
import type { StagedVerificationResult } from './verify.mjs';

export interface EmittedMetadata {
  pkgbuildTemplate: string;
  terminalProbe: string;
  inventory: InventoryEntry[];
  stagedShunt: InventoryEntry;
  resourceInventory: ResourceInventory;
  sqliteRelease: SqliteRelease;
  terminalRelease: TerminalRelease;
}

export interface EmitMetadataInput {
  validated: ValidatedInputs;
  desktopInputs: { main: string[]; preload: string[] };
  entryPoints: string[];
  migrations: StagedAssetHash[];
  shuntRelease: ShuntRelease;
  stagedDependencies: StagedDependency[];
  licenseInventory: LicenseEntry[];
}

export async function emitMetadataAndInventories(
  ctx: PackageContext,
  input: EmitMetadataInput,
): Promise<EmittedMetadata> {
  const { root, stage, runtime, work, epoch, packagerEntry, inputs, inputPlugin, deps } = ctx;
  const { validated, desktopInputs, entryPoints, migrations, shuntRelease } = input;
  const { stagedDependencies, licenseInventory } = input;
  const { project, orm, sqliteDriver, sdk } = validated;

  await putJson(join(stage, 'resources/licenses/inventory.json'), {
    application: {
      name: project.name,
      version: project.version,
      license: project.license ?? 'UNLICENSED',
    },
    electron: { version: ELECTRON_VERSION, files: ['LICENSE', 'LICENSES.chromium.html'] },
    node: {
      version: deps.nodeVersion,
      path: 'resources/licenses/node-LICENSE',
      sha256: NODE_LICENSE_SHA256,
    },
    shunt: shuntRelease,
    packages: licenseInventory,
  });
  await ctx.copy(join(root, 'scripts/linux/atelier.desktop'), join(stage, 'atelier.desktop'));
  await ctx.copy(join(root, 'scripts/linux/atelier.svg'), join(stage, 'atelier.svg'));
  const esbuildManifest = await ctx.manifest(join(root, 'node_modules/esbuild'));
  const sqliteRelease: SqliteRelease = {
    orm: { name: orm.manifest.name, version: orm.manifest.version },
    driver: { name: sqliteDriver.manifest.name, version: sqliteDriver.manifest.version },
    nativeBinding: {
      path: `resources/runtime/${sqliteDriver.path}/${SQLITE_NATIVE_BINDING}`,
      sha256: await hashFile(join(runtime, sqliteDriver.path, SQLITE_NATIVE_BINDING)),
    },
    migrations,
  };
  const terminalRelease: TerminalRelease = terminalReleaseSchema.parse({
    supported: true,
    pty: { name: 'node-pty', version: terminalRuntimeVersions['node-pty'] },
    nativeBinding: {
      path: terminalNativeResource,
      sha256: await hashFile(join(stage, terminalNativeResource)),
    },
  });
  await putJson(join(stage, 'resources/release.json'), {
    schemaVersion: 1,
    name: project.name,
    version: project.version,
    platform: 'linux',
    arch: 'x64',
    libc: 'glibc',
    sourceDateEpoch: epoch,
    packaging: 'local Electron distribution + native makepkg (Forge not required)',
    electron: { version: ELECTRON_VERSION, sha256: await hashFile(join(stage, 'atelier')) },
    node: {
      version: deps.nodeVersion,
      sha256: await hashFile(join(runtime, 'bin/node')),
      licenseSha256: NODE_LICENSE_SHA256,
    },
    shunt: shuntRelease,
    sqlite: sqliteRelease,
    terminal: terminalRelease,
    sdk: {
      version: sdk.manifest.version,
      cliPackage: NATIVE_CLI,
      cliVersion: sdk.manifest.claudeCodeVersion,
    },
    build: {
      lockSha256: await hashFile(join(root, 'package-lock.json')),
      esbuild: esbuildManifest.version,
      desktopInputs,
      runtimeSources: entryPoints,
    },
    runtimeDependencyRoots: deps.runtimeRoots,
    runtimeDependencies: stagedDependencies,
  });
  // Record the packager and recipe before freezing the input inventory.
  const pkgbuildTemplate = await ctx.inputText(join(root, 'scripts/linux/PKGBUILD'), 'recipe');
  if (pkgbuildTemplate.split('@VERSION@').length !== 2)
    throw new Error('PKGBUILD must contain exactly one version placeholder.');
  await ctx.rememberInput(packagerEntry, 'packager');
  await ctx.rememberInput(join(root, 'scripts/linux/terminal-resources.mts'), 'packager');
  const terminalProbe = join(work, 'terminal-probe.mjs');
  await build({
    absWorkingDir: root,
    entryPoints: ['scripts/linux/terminal-probe.mts'],
    outfile: terminalProbe,
    bundle: false,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    sourcemap: false,
    plugins: [inputPlugin],
  });
  const inputInventory = {
    schemaVersion: 1,
    sourceDateEpoch: epoch,
    sourcePolicy:
      'Current filesystem inputs only; no git operation or source snapshot is performed.',
    files: [...inputs.values()]
      .sort((a, b) => a.path.localeCompare(b.path, 'en'))
      .map((value) => ({
        ...value,
        // Temporary paths must not make release metadata vary between invocations.
        uses: value.uses
          .map((use) =>
            use.startsWith('copied:') ? use.replace(ctx.inputName(stage), 'atelier') : use,
          )
          .sort(),
      })),
  };
  await putJson(join(stage, 'resources/input-inventory.json'), inputInventory);
  const inventory: InventoryEntry[] = [];
  for (const name of await files(stage)) {
    if (
      name
        .split('/')
        .some(
          (part) =>
            part === '.data' || part.startsWith('.env') || part === '.claude' || part === '.config',
        )
    )
      throw new Error(`Private path entered release: ${name}`);
    const path = join(stage, name);
    const info = await stat(path);
    inventory.push({
      path: name,
      bytes: info.size,
      mode: (info.mode & 0o777).toString(8),
      sha256: await hashFile(path),
    });
  }
  const stagedShunt = inventory.find((item) => item.path === SHUNT.path);
  if (stagedShunt?.sha256 !== SHUNT.sha256 || stagedShunt.mode !== '755')
    throw new Error('Staged Shunt checksum or executable mode does not match the release pin.');
  const resourceInventory: ResourceInventory = {
    schemaVersion: 1,
    sourceDateEpoch: epoch,
    platform: 'linux-x64-glibc',
    totalBytes: inventory.reduce((sum, item) => sum + item.bytes, 0),
    selfExcluded: 'resources/resource-inventory.json',
    files: inventory,
  };
  await putJson(join(stage, 'resources/resource-inventory.json'), resourceInventory);
  await ctx.normalize(stage);

  return {
    pkgbuildTemplate,
    terminalProbe,
    inventory,
    stagedShunt,
    resourceInventory,
    sqliteRelease,
    terminalRelease,
  };
}

export async function publishStage(ctx: PackageContext): Promise<string> {
  // The lock covers promotion; old output survives all earlier failures.
  const previousStage = join(ctx.work, 'previous-atelier');
  const publishedStage = join(ctx.output, 'atelier');
  if (await exists(publishedStage)) {
    const info = await lstat(publishedStage);
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error(`Existing stage must be a real directory: ${publishedStage}`);
    await rename(publishedStage, previousStage);
  }
  try {
    await rename(ctx.stage, publishedStage);
  } catch (error: unknown) {
    if (await exists(previousStage)) await rename(previousStage, publishedStage);
    throw error;
  }
  return publishedStage;
}

export interface EmitArchivesInput {
  validated: ValidatedInputs;
  emitted: EmittedMetadata;
  verification: StagedVerificationResult;
  migrations: StagedAssetHash[];
  shuntRelease: ShuntRelease;
  licenseInventory: LicenseEntry[];
  extraPortablePaths: string[];
  extraArchPaths: string[];
}

export async function emitAndVerifyArchives(
  ctx: PackageContext,
  input: EmitArchivesInput,
): Promise<string[]> {
  const { work, stage, artifacts, output, epoch, environment, deps } = ctx;
  const { validated, emitted, verification, migrations, shuntRelease, licenseInventory } = input;
  const { project, releasePackages } = validated;
  const { pkgbuildTemplate, inventory, stagedShunt, resourceInventory } = emitted;
  const { sqliteRelease, terminalRelease } = emitted;
  const { runtimeIdentity, terminalIdentity, cliOutput } = verification;

  const archiveName = `atelier-${project.version}-linux-x64.tar.zst`;
  const packageArchiveName = `atelier-${project.version}-1-x86_64.pkg.tar.zst`;
  console.log(
    `Staged ${inventory.length + 1} files, ${releasePackages.length} runtime packages; creating archives…`,
  );
  ctx.run('tar', [
    '--sort=name',
    '--format=gnu',
    `--mtime=@${epoch}`,
    '--owner=0',
    '--group=0',
    '--numeric-owner',
    '--use-compress-program=zstd -q -T1 -10',
    '-cf',
    join(artifacts, archiveName),
    '-C',
    work,
    'atelier',
  ]);
  const makeDirectory = join(work, 'makepkg');
  await mkdir(makeDirectory, { recursive: true });
  await put(
    join(makeDirectory, 'PKGBUILD'),
    pkgbuildTemplate.replace('@VERSION@', project.version),
  );
  const config = join(work, 'makepkg.conf');
  await put(
    config,
    `source /etc/makepkg.conf\nPKGEXT='.pkg.tar.zst'\nPACKAGER='atelier local release'\nCOMPRESSZST=(zstd -c -T1 -10 -)\nBUILDENV=(!distcc !color !ccache !check !sign)\nOPTIONS=(!strip docs !libtool !staticlibs emptydirs !zipman !purge !debug !lto)\n`,
  );
  const makepkgOutput = ctx.run(
    'makepkg',
    ['--config', config, '--nodeps', '--nocheck', '--nosign'],
    {
      cwd: makeDirectory,
      env: {
        ...environment,
        ATELIER_STAGE: stage,
        PKGDEST: artifacts,
        BUILDDIR: makeDirectory,
        SRCDEST: makeDirectory,
        SRCPKGDEST: makeDirectory,
        LOGDEST: makeDirectory,
        XDG_CONFIG_HOME: join(work, 'empty-config'),
        MAKEPKG_CONF: config,
      },
    },
  );
  const portableListing = ctx.run('tar', ['-tf', join(artifacts, archiveName)]).split('\n');
  const archListing = ctx.run('bsdtar', ['-tf', join(artifacts, packageArchiveName)]).split('\n');
  const astGrepLinux = deps.astGrepNativeTarget;
  for (const path of [
    'atelier/atelier',
    'atelier/resources/app/main.mjs',
    'atelier/resources/app/preload.cjs',
    'atelier/resources/runtime/bin/node',
    'atelier/resources/runtime/server/main.js',
    'atelier/resources/runtime/dist/client/index.html',
    'atelier/resources/runtime/dist/client/vendor/pdfjs/pdf.worker.min.mjs',
    'atelier/resources/licenses/inventory.json',
    ...[SHUNT.path, ...shuntRelease.texts.map((text) => text.path)].map(
      (path) => `atelier/${path}`,
    ),
    'atelier/resources/input-inventory.json',
    `atelier/resources/runtime/node_modules/${NATIVE_CLI}/claude`,
    `atelier/resources/runtime/node_modules/${astGrepLinux.name}/${astGrepLinux.binary}`,
    `atelier/${sqliteRelease.nativeBinding.path}`,
    `atelier/${terminalRelease.nativeBinding.path}`,
    ...migrations.map((migration) => `atelier/${migration.path}`),
    ...input.extraPortablePaths,
  ])
    if (!portableListing.includes(path)) throw new Error(`Portable archive is missing ${path}`);
  for (const path of [
    '.PKGINFO',
    'opt/atelier/atelier',
    `opt/atelier/${sqliteRelease.nativeBinding.path}`,
    `opt/atelier/${terminalRelease.nativeBinding.path}`,
    ...migrations.map((migration) => `opt/atelier/${migration.path}`),
    ...input.extraArchPaths,
    ...[SHUNT.path, ...shuntRelease.texts.map((text) => text.path)].map(
      (path) => `opt/atelier/${path}`,
    ),
    'usr/bin/atelier',
    'usr/share/applications/atelier.desktop',
    'usr/share/licenses/atelier',
  ])
    if (!archListing.includes(path)) throw new Error(`Arch package is missing ${path}`);
  for (const listing of [portableListing, archListing])
    for (const name of listing) {
      const plain = name.endsWith('/') ? name.slice(0, -1) : name;
      if (
        !safeRelative(plain) ||
        /(?:^|\/)(?:\.data|\.env(?:\.[^/]*)?|\.claude|\.config)(?:\/|$)/.test(name)
      )
        throw new Error(`Invalid/private path entered an archive: ${name}`);
    }
  const pkgInfo = ctx.run('bsdtar', ['-xOf', join(artifacts, packageArchiveName), '.PKGINFO']);
  for (const expected of [
    'pkgname = atelier',
    `pkgver = ${project.version}-1`,
    'arch = x86_64',
    'license = Apache-2.0',
  ])
    if (!pkgInfo.split('\n').includes(expected))
      throw new Error(`Arch metadata is missing ${expected}`);
  const packageInfo = ctx.run('pacman', ['-Qip', join(artifacts, packageArchiveName)]);
  await put(join(artifacts, 'portable-files.txt'), `${portableListing.join('\n')}\n`);
  await put(join(artifacts, 'arch-files.txt'), `${archListing.join('\n')}\n`);
  await put(join(artifacts, 'arch-package-info.txt'), `${packageInfo}\n`);
  await put(join(artifacts, 'makepkg.log'), `${makepkgOutput}\n`);
  await putJson(join(artifacts, 'resource-inventory.json'), resourceInventory);
  // These are generated outputs, so do not add them to the source input inventory.
  for (const [from, to] of [
    ['resources/licenses/inventory.json', 'license-inventory.json'],
    ['resources/release.json', 'release.json'],
    ['resources/input-inventory.json', 'input-inventory.json'],
  ]) {
    if (!from || !to) throw new Error('Incomplete metadata copy mapping.');
    await copyFile(join(stage, from), join(artifacts, to));
  }
  const releaseSize = {
    version: project.version,
    sourceDateEpoch: epoch,
    stagedBytes:
      (await stat(join(stage, 'resources/resource-inventory.json'))).size +
      resourceInventory.totalBytes,
    stagedFiles: inventory.length + 1,
    artifacts: await Promise.all(
      [archiveName, packageArchiveName].map(async (name) => ({
        name,
        bytes: (await stat(join(artifacts, name))).size,
        sha256: await hashFile(join(artifacts, name)),
      })),
    ),
    listingVerified: true,
    stagedChecks: {
      node: runtimeIdentity.node,
      sqlite: runtimeIdentity.sqlite,
      betterSqlite3: runtimeIdentity.betterSqlite3,
      drizzle: runtimeIdentity.drizzle,
      sqliteResources: sqliteRelease,
      terminalResources: terminalRelease,
      terminal: terminalIdentity,
      runtimeImports: true,
      sdkCli: cliOutput,
      shunt: { version: SHUNT.version, sha256: stagedShunt.sha256, mode: stagedShunt.mode },
    },
    missingLicenseTexts: licenseInventory
      .filter((item) => item.missingLicenseText)
      .map((item) => `${item.name}@${item.version}`),
    limitations: [
      'Unsigned local P1 sample. No root install or system menu cache mutation performed.',
      'Portable means relocatable on compatible Linux x64/glibc hosts; system shared libraries are required.',
      'Reproducibility requires identical input bytes, pinned runtimes, SOURCE_DATE_EPOCH and Arch tools/package database; makepkg build paths may vary.',
      'Application source has no declared license; missing upstream license texts are enumerated explicitly.',
    ],
  };
  await putJson(join(artifacts, 'size.json'), releaseSize);
  const checksumFiles = [
    archiveName,
    packageArchiveName,
    'resource-inventory.json',
    'license-inventory.json',
    'input-inventory.json',
    'release.json',
    'size.json',
    'portable-files.txt',
    'arch-files.txt',
    'arch-package-info.txt',
    'makepkg.log',
  ];
  await put(
    join(artifacts, 'SHA256SUMS'),
    `${(await Promise.all(checksumFiles.map(async (name) => `${await hashFile(join(artifacts, name))}  ${name}`))).join('\n')}\n`,
  );
  await ctx.verifyInputs();
  await publishStage(ctx);
  for (const name of [...checksumFiles, 'SHA256SUMS'])
    await rename(join(artifacts, name), join(output, name));
  console.log(JSON.stringify(releaseSize, null, 2));
  return [join(output, archiveName), join(output, packageArchiveName)];
}
