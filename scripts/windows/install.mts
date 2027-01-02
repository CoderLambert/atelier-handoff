#!/usr/bin/env node
/**
 * @file 一键编译、校验、安装并启动 Windows x64 本地桌面应用。
 * @implementation 组装 Windows 桌面、预览滚轮脚本和运行时并原子切换本地安装目录。
 * @updated 2027-01-02T13:58:27+08:00
 */
import { spawn, spawnSync, type StdioOptions } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readPinnedNodeVersion } from '../node-version.mjs';
import {
  access,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { z } from 'zod';
import { renameWithRetry, rmWithRetry } from '#server/infra/platform/fs-safe.js';
import { TRAY_ICON_PNG_BASE64 } from '#shared/desktop/icon.js';
import { keyringNativeTargets, keyringPackage } from '../desktop-credential-release.mjs';
import { astGrepNativeTargets } from '../desktop-ast-grep-release.mjs';
import {
  manifestSchema,
  packageName,
  RUNTIME_MIGRATIONS,
  type Manifest,
} from '../linux/release-manifest.mjs';
import { ptyPackagePath, terminalRuntimeVersions } from '../linux/terminal-resources.mjs';
import {
  assertPe64Header,
  buildPngIco,
  buildShortcutScript,
  buildStopProcessesScript,
  encodePowerShellCommand,
  resolveInstallLayout,
  selectWindowsRuntimePackageFiles,
  stageWindowsRuntimeAstRules,
  WINDOWS_NATIVE_CLI,
  WINDOWS_PTY_PREBUILD_PREFIX,
  WINDOWS_RUNTIME_ROOTS,
  WINDOWS_SQLITE_BINDING,
} from './package-helpers.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ELECTRON_VERSION = '45.4.1';
const PREFERRED_NODE_VERSION = readPinnedNodeVersion(root);
const SQLITE_DRIVER_VERSION = '13.2.0';
const ORM_VERSION = '0.45.4';
const CLIENT_ASSET_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.svg',
  '.png',
  '.webp',
  '.jpg',
  '.jpeg',
  '.woff',
  '.woff2',
  '.ttf',
  '.ico',
]);
const EXAMPLE_EXTENSIONS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.svg',
  '.csv',
]);

const lockSchema = z.looseObject({
  lockfileVersion: z.literal(3),
  packages: z.record(
    z.string(),
    z.looseObject({
      version: z.string().optional(),
      link: z.boolean().optional(),
      resolved: z.string().optional(),
      dev: z.boolean().optional(),
    }),
  ),
});
type Lock = z.infer<typeof lockSchema>;

const nodeIdentitySchema = z.object({
  version: z.string().min(1),
  major: z.number().int().min(24),
  arch: z.literal('x64'),
  platform: z.literal('win32'),
});

interface ReleasePackage {
  path: string;
  manifest: Manifest;
}

const { values } = parseArgs({
  options: {
    help: { type: 'boolean', default: false },
    'package-only': { type: 'boolean', default: false },
    'install-dir': { type: 'string' },
    'no-desktop-shortcut': { type: 'boolean', default: false },
    'no-launch': { type: 'boolean', default: false },
    'skip-build': { type: 'boolean', default: false },
    'with-check': { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(`npm run install:windows -- [options]
  --package-only          Build standalone app in dist/windows/atelier without installing
  --install-dir PATH      Custom absolute install directory (default: %LOCALAPPDATA%\\Programs\\atelier)
  --no-desktop-shortcut   Only create Start Menu shortcut, skip Desktop shortcut
  --no-launch             Install and create shortcuts without starting atelier.exe
  --skip-build            Reuse existing dist/client output instead of running npm run build
  --with-check            Run npm run check before packaging`);
  process.exit(0);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function sha256(path: string): Promise<string> {
  const digest = createHash('sha256');
  await pipeline(createReadStream(path), digest);
  return digest.digest('hex');
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function putJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function copyRegular(source: string, destination: string): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
}

async function listFiles(directory: string, prefix = ''): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Unexpected symlink in release input: ${path}`);
    if (entry.isDirectory()) result.push(...(await listFiles(path, name)));
    else if (entry.isFile()) result.push(name);
  }
  return result.sort();
}

function runCommand(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    shell?: boolean;
    stdio?: StdioOptions;
    timeout?: number;
  } = {},
): string {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 10 * 60 * 1000,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} exited ${result.status} (signal ${result.signal}):\n${result.stdout ?? ''}${result.stderr ?? ''}`,
    );
  }
  return typeof result.stdout === 'string' ? result.stdout.trim() : '';
}

function runNpmScript(script: string): void {
  const npmExec = process.env.npm_execpath;
  if (npmExec && npmExec.endsWith('.js')) {
    runCommand(process.execPath, [npmExec, 'run', script], { stdio: 'inherit' });
    return;
  }
  runCommand(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', script], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

function runPowerShell(script: string): void {
  const encoded = encodePowerShellCommand(script);
  runCommand(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout: 60_000 },
  );
}

async function verifyPeFile(path: string, label: string): Promise<void> {
  const handle = await open(path, 'r');
  const header = Buffer.alloc(1024);
  try {
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    assertPe64Header(header.subarray(0, bytesRead), label);
  } finally {
    await handle.close();
  }
}

function platformAllowed(valuesList: string[] | undefined, target: string): boolean {
  return (
    !valuesList ||
    (!valuesList.includes(`!${target}`) &&
      (!valuesList.some((value) => !value.startsWith('!')) || valuesList.includes(target)))
  );
}

async function resolveDependencyPath(name: string, from: string): Promise<string> {
  packageName.parse(name);
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, 'node_modules', name);
    if (await exists(join(candidate, 'package.json'))) return candidate;
    if (directory === root) break;
    const parent = dirname(directory);
    if (parent !== root && relative(root, parent).startsWith(`..${sep}`)) break;
  }
  throw new Error(
    `Missing locked dependency ${name} requested from ${relative(root, from)}; run npm ci first.`,
  );
}

async function resolveWindowsClosure(lock: Lock): Promise<ReleasePackage[]> {
  const packages = new Map<string, ReleasePackage>();
  async function visit(pkgDir: string): Promise<void> {
    if (packages.has(pkgDir)) return;
    const value = manifestSchema.parse(await readJson(join(pkgDir, 'package.json')));
    if (!platformAllowed(value.os, 'win32') || !platformAllowed(value.cpu, 'x64')) {
      throw new Error(`Dependency does not support win32/x64: ${pkgDir}`);
    }
    const lockPath = relative(root, pkgDir).replaceAll('\\', '/');
    const locked = lock.packages[lockPath];
    if (locked?.link && !locked.resolved) {
      throw new Error(`Invalid workspace link in package-lock.json: ${lockPath}`);
    }
    const resolvedLock = locked?.link && locked.resolved ? lock.packages[locked.resolved] : locked;
    if (!resolvedLock || resolvedLock.version !== value.version) {
      throw new Error(`Installed package does not match package-lock.json: ${lockPath}`);
    }
    if (resolvedLock.dev) throw new Error(`Dev dependency would enter runtime: ${lockPath}`);
    packages.set(pkgDir, { path: lockPath, manifest: value });
    const deps = new Set([
      ...Object.keys(value.dependencies ?? {}),
      ...Object.keys(value.peerDependencies ?? {}).filter(
        (name) => !value.peerDependenciesMeta?.[name]?.optional,
      ),
    ]);
    if (value.name === '@anthropic-ai/claude-agent-sdk') deps.add(WINDOWS_NATIVE_CLI);
    // The server runtime imports only the react-free /schema subpath, so staging
    // React itself would only widen the runtime boundary; the renderer bundles it via Vite.
    if (value.name === '@json-render/react') deps.delete('react');
    for (const dep of [...deps].sort()) {
      await visit(await resolveDependencyPath(dep, pkgDir));
    }
  }
  for (const seed of WINDOWS_RUNTIME_ROOTS) {
    await visit(await resolveDependencyPath(seed, root));
  }
  return [...packages.values()].sort((a, b) => a.path.localeCompare(b.path, 'en'));
}

async function compileDesktopEntry(
  entry: string,
  outfile: string,
  preload: boolean,
): Promise<void> {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    outfile,
    bundle: true,
    packages: 'bundle',
    external: ['electron'],
    platform: 'node',
    format: preload ? 'cjs' : 'esm',
    target: 'node24',
    sourcemap: false,
    legalComments: 'eof',
    metafile: true,
  });
  const builtins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);
  for (const output of Object.values(result.metafile.outputs)) {
    for (const imported of output.imports) {
      if (
        !imported.external ||
        (imported.path !== 'electron' && (preload || !builtins.has(imported.path)))
      ) {
        throw new Error(`Unexpected ${preload ? 'preload' : 'main'} external: ${imported.path}`);
      }
    }
  }
}

async function copyElectronDist(stageDir: string): Promise<void> {
  const electronDist = join(root, 'node_modules/electron/dist');
  const electronExe = join(electronDist, 'electron.exe');
  if (!(await exists(electronExe))) {
    throw new Error('Missing node_modules/electron/dist/electron.exe; run npm ci on Windows.');
  }
  const versionText = (await readFile(join(electronDist, 'version'), 'utf8')).trim();
  if (versionText !== ELECTRON_VERSION) {
    throw new Error(`Expected Electron ${ELECTRON_VERSION}, found ${versionText}.`);
  }
  await verifyPeFile(electronExe, 'electron.exe');
  for (const rel of await listFiles(electronDist)) {
    if (rel === 'resources/default_app.asar') continue;
    const targetName = rel === 'electron.exe' ? 'atelier.exe' : rel;
    await copyRegular(join(electronDist, rel), join(stageDir, targetName));
  }
  const icoBuffer = buildPngIco(Buffer.from(TRAY_ICON_PNG_BASE64, 'base64'));
  await writeFile(join(stageDir, 'atelier.ico'), icoBuffer);
}

async function resolveWindowsNodeBinary(): Promise<{ path: string; version: string }> {
  const explicit = process.env.ATELIER_BUILD_NODE ?? process.env.ATELIER_NODE_BINARY;
  const candidate = explicit ? resolve(explicit) : process.execPath;
  if (!(await exists(candidate))) {
    throw new Error(`Node executable not found: ${candidate}`);
  }
  await verifyPeFile(candidate, candidate);
  const raw = runCommand(candidate, [
    '-p',
    'JSON.stringify({version:process.versions.node,major:Number(process.versions.node.split(".")[0]),arch:process.arch,platform:process.platform})',
  ]);
  const identity = nodeIdentitySchema.parse(JSON.parse(raw));
  if (identity.version !== PREFERRED_NODE_VERSION) {
    console.warn(
      `[install:windows] Using Node ${identity.version} (CI pinned version is ${PREFERRED_NODE_VERSION}).`,
    );
  }
  return { path: await realpath(candidate), version: identity.version };
}

async function stageWindowsApp(stageDir: string): Promise<void> {
  const project = manifestSchema.parse(await readJson(join(root, 'package.json')));
  const lock = lockSchema.parse(await readJson(join(root, 'package-lock.json')));
  if (project.dependencies?.['better-sqlite3'] !== SQLITE_DRIVER_VERSION) {
    throw new Error(`better-sqlite3 must be pinned to ${SQLITE_DRIVER_VERSION}.`);
  }
  if (project.dependencies?.['drizzle-orm'] !== ORM_VERSION) {
    throw new Error(`drizzle-orm must be pinned to ${ORM_VERSION}.`);
  }
  const nodeBinary = await resolveWindowsNodeBinary();
  await copyElectronDist(stageDir);

  const appDir = join(stageDir, 'resources/app');
  await mkdir(appDir, { recursive: true });
  await Promise.all([
    compileDesktopEntry('desktop/main.mts', join(appDir, 'main.mjs'), false),
    compileDesktopEntry(
      'desktop/browser/preview-wheel.cts',
      join(appDir, 'preview-wheel.cjs'),
      true,
    ),
    compileDesktopEntry('desktop/preload.cts', join(appDir, 'preload.cjs'), true),
  ]);
  await putJson(join(appDir, 'package.json'), {
    name: project.name,
    productName: 'atelier',
    version: project.version,
    type: 'module',
    main: 'main.mjs',
  });

  const runtimeDir = join(stageDir, 'resources/runtime');
  await mkdir(runtimeDir, { recursive: true });
  const serverEntries: string[] = [];
  for (const directory of ['server', 'shared']) {
    for (const file of await listFiles(join(root, directory))) {
      if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
        serverEntries.push(`${directory}/${file}`);
      }
    }
  }
  await build({
    absWorkingDir: root,
    entryPoints: serverEntries,
    outdir: runtimeDir,
    outbase: root,
    bundle: false,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    sourcemap: false,
    legalComments: 'eof',
  });

  for (const migration of RUNTIME_MIGRATIONS) {
    await copyRegular(join(root, migration), join(runtimeDir, migration));
  }
  await stageWindowsRuntimeAstRules(root, runtimeDir);
  for (const rel of await listFiles(join(root, 'dist/client'))) {
    if (
      rel.split('/').some((part) => part.startsWith('.')) ||
      !CLIENT_ASSET_EXTENSIONS.has(extname(rel).toLowerCase())
    ) {
      throw new Error(`Unexpected dist/client asset: ${rel}`);
    }
    await copyRegular(join(root, 'dist/client', rel), join(runtimeDir, 'dist/client', rel));
  }
  for (const file of ['index.html', 'app.js', 'styles.css']) {
    await copyRegular(join(root, 'prototype', file), join(runtimeDir, 'prototype', file));
  }
  if (await exists(join(root, 'examples'))) {
    for (const rel of await listFiles(join(root, 'examples'))) {
      if (EXAMPLE_EXTENSIONS.has(extname(rel).toLowerCase())) {
        await copyRegular(join(root, 'examples', rel), join(runtimeDir, 'examples', rel));
      }
    }
  }

  const releasePackages = await resolveWindowsClosure(lock);
  for (const pkg of releasePackages) {
    const files = await selectWindowsRuntimePackageFiles(join(root, pkg.path), pkg.manifest);
    for (const file of files) {
      await copyRegular(join(root, pkg.path, file), join(runtimeDir, pkg.path, file));
    }
  }

  await putJson(join(runtimeDir, 'package.json'), {
    name: `${project.name}-runtime`,
    version: project.version,
    type: 'module',
    imports: Object.fromEntries(
      Object.entries(project.imports ?? {}).filter(([key]) => !key.startsWith('#desktop/')),
    ),
    dependencies: Object.fromEntries(
      WINDOWS_RUNTIME_ROOTS.map((name) => {
        const match = releasePackages.find(
          (item) => item.manifest.name === name && item.path === `node_modules/${name}`,
        );
        if (!match) throw new Error(`Missing runtime root package: ${name}`);
        return [name, match.manifest.version];
      }),
    ),
  });

  const stagedNode = join(runtimeDir, 'bin/node.exe');
  await copyRegular(nodeBinary.path, stagedNode);
  await verifyPeFile(stagedNode, 'staged node.exe');
  await verifyPeFile(
    join(runtimeDir, 'node_modules/better-sqlite3', WINDOWS_SQLITE_BINDING),
    'better-sqlite3 win32-x64.node',
  );
  await verifyPeFile(
    join(runtimeDir, ptyPackagePath, `${WINDOWS_PTY_PREBUILD_PREFIX}conpty.node`),
    'node-pty conpty.node',
  );
  await verifyPeFile(
    join(runtimeDir, ptyPackagePath, `${WINDOWS_PTY_PREBUILD_PREFIX}pty.node`),
    'node-pty pty.node',
  );
  await verifyPeFile(
    join(
      runtimeDir,
      'node_modules',
      keyringNativeTargets['win32-x64'].name,
      keyringNativeTargets['win32-x64'].binding,
    ),
    'keyring.win32-x64-msvc.node',
  );
  const cliBinary = join(runtimeDir, 'node_modules', WINDOWS_NATIVE_CLI, 'claude.exe');
  await verifyPeFile(cliBinary, 'claude.exe');
  const astGrepBinary = join(
    runtimeDir,
    'node_modules',
    astGrepNativeTargets['win32-x64'].name,
    astGrepNativeTargets['win32-x64'].binary,
  );
  await verifyPeFile(astGrepBinary, astGrepNativeTargets['win32-x64'].binary);
  const astGrepVersion = runCommand(astGrepBinary, ['--version'], { cwd: runtimeDir }).trim();
  if (!astGrepVersion.startsWith('ast-grep ')) {
    throw new Error(`Unexpected staged ast-grep --version output: ${astGrepVersion}`);
  }

  for (const checkTarget of [
    join(appDir, 'main.mjs'),
    join(appDir, 'preload.cjs'),
    join(runtimeDir, 'server/main.js'),
  ]) {
    runCommand(stagedNode, ['--check', checkTarget], { cwd: runtimeDir });
  }

  const probeDir = await mkdtemp(join(dirname(stageDir), '.atelier-probe-'));
  try {
    const probeScript = `
      import { registerHooks } from 'node:module';
      import { resolve, sep } from 'node:path';
      import { pathToFileURL } from 'node:url';
      const stagedRoot = pathToFileURL(resolve(process.argv[2]) + sep).href.toLowerCase();
      registerHooks({
        resolve(specifier, context, next) {
          const result = next(specifier, context);
          if (result.url.startsWith('file:') && !result.url.toLowerCase().startsWith(stagedRoot)) {
            throw new Error('Runtime dependency resolved outside staged package: ' + specifier);
          }
          return result;
        },
      });
      await import('./server/app.js');
      await import('./server/modules/plugins/orca/catalog.js');
      await import('./server/modules/plugins/orca/inspection.js');
      const { Store } = await import('./server/store.js');
      const store = new Store(process.argv[1]);
      store.close();
      const { AsyncEntry } = await import(${JSON.stringify(keyringPackage)});
      if (typeof AsyncEntry !== 'function') throw new Error('Keyring AsyncEntry unavailable');
      const pty = await import('node-pty');
      if (typeof pty.spawn !== 'function') throw new Error('node-pty spawn unavailable');
      const { DatabaseSync } = await import('node:sqlite');
      const mem = new DatabaseSync(':memory:');
      if (mem.prepare('select 1 as ok').get()?.ok !== 1) throw new Error('node:sqlite failed');
      mem.close();
      const { default: Database } = await import('better-sqlite3');
      const native = new Database(':memory:');
      native.exec('CREATE TABLE probe(ok INTEGER NOT NULL) STRICT');
      native.prepare('INSERT INTO probe(ok) VALUES (1)').run();
      if (native.prepare('SELECT ok FROM probe').get()?.ok !== 1) throw new Error('better-sqlite3 failed');
      native.close();
    `;
    runCommand(stagedNode, ['--input-type=module', '-e', probeScript, probeDir, runtimeDir], {
      cwd: runtimeDir,
    });
  } finally {
    await rmWithRetry(probeDir, { recursive: true, force: true });
  }
  const cliVersion = runCommand(cliBinary, ['--version'], { cwd: runtimeDir });

  await putJson(join(stageDir, 'resources/release.json'), {
    schemaVersion: 1,
    name: project.name,
    version: project.version,
    platform: 'win32',
    arch: 'x64',
    packaging: 'local Windows x64 standalone installation',
    electron: { version: ELECTRON_VERSION, sha256: await sha256(join(stageDir, 'atelier.exe')) },
    node: { version: nodeBinary.version, sha256: await sha256(stagedNode) },
    sdk: { cliPackage: WINDOWS_NATIVE_CLI, cliVersion },
    terminal: {
      supported: true,
      pty: { name: 'node-pty', version: terminalRuntimeVersions['node-pty'] },
    },
  });
}

async function promoteStage(stageDir: string, targetDir: string): Promise<void> {
  const backupDir = join(
    dirname(targetDir),
    `.atelier-previous-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  let movedExisting = false;
  if (await exists(targetDir)) {
    const info = await lstat(targetDir);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error(`Target install path must be a regular directory: ${targetDir}`);
    }
    await renameWithRetry(targetDir, backupDir);
    movedExisting = true;
  }
  try {
    await renameWithRetry(stageDir, targetDir);
  } catch (error: unknown) {
    if (movedExisting && !(await exists(targetDir)) && (await exists(backupDir))) {
      await renameWithRetry(backupDir, targetDir);
    }
    throw error;
  }
  if (movedExisting) {
    await rmWithRetry(backupDir, { recursive: true, force: true }).catch((error: unknown) => {
      console.warn(`[install:windows] Could not remove old backup ${backupDir}:`, error);
    });
  }
}

async function main(): Promise<void> {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('install:windows requires Windows x64.');
  }
  const packageOnly = values['package-only'];
  const layout = packageOnly
    ? undefined
    : resolveInstallLayout(process.env, {
        installDir: values['install-dir'],
        desktopShortcut: !values['no-desktop-shortcut'],
      });
  const targetDir = layout ? layout.installDir : join(root, 'dist/windows/atelier');
  const parentDir = dirname(targetDir);
  await mkdir(parentDir, { recursive: true });

  if (values['with-check']) {
    console.log('[install:windows] Running npm run check…');
    runNpmScript('check');
  }
  if (!values['skip-build']) {
    console.log('[install:windows] Building frontend and markdown packages…');
    runNpmScript('build');
  }
  for (const required of [
    'dist/client/index.html',
    'dist/client/vendor/pdfjs/pdf.worker.min.mjs',
  ]) {
    if (!(await exists(join(root, required)))) {
      throw new Error(`Missing ${required}; run without --skip-build.`);
    }
  }

  const stageDir = await mkdtemp(join(parentDir, '.atelier-staging-'));
  try {
    console.log('[install:windows] Staging standalone Windows x64 runtime…');
    await stageWindowsApp(stageDir);

    if (!packageOnly) {
      console.log(`[install:windows] Stopping any running instances in ${targetDir}…`);
      runPowerShell(buildStopProcessesScript(targetDir));
    }

    console.log(`[install:windows] Publishing to ${targetDir}…`);
    await promoteStage(stageDir, targetDir);
  } catch (error: unknown) {
    await rmWithRetry(stageDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }

  const exePath = join(targetDir, 'atelier.exe');
  if (packageOnly || !layout) {
    console.log(`[install:windows] Packaged standalone app at ${exePath}`);
    return;
  }

  const shortcuts = [
    layout.startMenuShortcut,
    ...(layout.desktopShortcut ? [layout.desktopShortcut] : []),
  ];
  console.log('[install:windows] Creating Windows shortcuts…');
  runPowerShell(
    buildShortcutScript({
      targetExe: exePath,
      workingDirectory: targetDir,
      iconPath: join(targetDir, 'atelier.ico'),
      shortcutPaths: shortcuts,
    }),
  );

  console.log(`[install:windows] Installed: ${exePath}`);
  console.log(`[install:windows] Start Menu: ${layout.startMenuShortcut}`);
  if (layout.desktopShortcut) console.log(`[install:windows] Desktop: ${layout.desktopShortcut}`);

  if (!values['no-launch']) {
    console.log('[install:windows] Launching atelier.exe…');
    const launchEnv: NodeJS.ProcessEnv = { ...process.env };
    delete launchEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(exePath, [], {
      cwd: targetDir,
      env: launchEnv,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
