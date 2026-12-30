/**
 * @file Linux 发布包构建上下文与公共文件/依赖/编译辅助方法。
 * @implementation 封装命令执行、输入哈希追踪、安全拷贝、时间戳归一化、依赖闭包解析与 Electron 入口打包。
 * @updated 2026-12-29T18:46:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  access,
  chmod,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { build, type Plugin } from 'esbuild';
import { manifestSchema, packageName, type Manifest } from '../release-manifest.mjs';
import { selectPtyPackageFiles } from '../terminal-resources.mjs';
import {
  CONFIG_NAME,
  FORBIDDEN_DIRECTORIES,
  LICENSE_NAME,
  NATIVE_CLI,
  PLAYWRIGHT_NOTICE,
  RELEASE_EXTENSIONS,
  SQLITE_NATIVE_BINDING,
} from './constants.mjs';
import {
  safeRelative,
  type ExternalReleaseDeps,
  type InputEntry,
  type Lock,
  type PackageContext,
  type ReleasePackage,
  type RunOptions,
} from './types.mjs';

export function parseJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  return value;
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function hashFile(path: string): Promise<string> {
  const digest = createHash('sha256');
  await pipeline(createReadStream(path), digest);
  return digest.digest('hex');
}

export async function put(path: string, data: string, mode = 0o644): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data, { mode });
  await chmod(path, mode);
}

export async function putJson(path: string, data: unknown): Promise<void> {
  await put(path, `${JSON.stringify(data, null, 2)}\n`);
}

export async function files(directory: string, prefix = ''): Promise<string[]> {
  const result: string[] = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  )) {
    const path = join(directory, entry.name);
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink())
      throw new Error(`Symlinks are not allowed in release input: ${path}`);
    if (entry.isDirectory()) result.push(...(await files(path, name)));
    else if (entry.isFile()) result.push(name);
    else throw new Error(`Unexpected release input type: ${path}`);
  }
  return result;
}

export async function safeOutputDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new Error(`Output must be a real directory: ${path}`);
}

export function runCommand(
  root: string,
  environment: NodeJS.ProcessEnv,
  command: string,
  args: string[],
  options: RunOptions = {},
): string {
  const result = spawnSync(command, args, {
    cwd: root,
    env: environment,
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
  return result.stdout.trim();
}

function platformAllowed(values: string[] | undefined, target: string): boolean {
  return (
    !values ||
    (!values.includes(`!${target}`) &&
      (!values.some((value) => !value.startsWith('!')) || values.includes(target)))
  );
}

function onPlatform(value: Manifest): boolean {
  return (
    platformAllowed(value.os, 'linux') &&
    platformAllowed(value.cpu, 'x64') &&
    platformAllowed(value.libc, 'glibc')
  );
}

export interface CreatePackageContextOptions {
  root: string;
  output: string;
  work: string;
  epoch: number;
  stageOnly: boolean;
  packagerEntry: string;
  environment: NodeJS.ProcessEnv;
  deps: ExternalReleaseDeps;
}

export function createPackageContext(options: CreatePackageContextOptions): PackageContext {
  const { root, output, work, epoch, stageOnly, packagerEntry, environment, deps } = options;
  const stage = join(work, 'atelier');
  const runtime = join(stage, 'resources/runtime');
  const artifacts = join(work, 'artifacts');
  const inputs = new Map<string, InputEntry>();

  const run = (command: string, args: string[], runOptions: RunOptions = {}): string =>
    runCommand(root, environment, command, args, runOptions);

  const inputName = (path: string): string => {
    const name = relative(root, path);
    return name.startsWith(`..${sep}`) || isAbsolute(name) ? path : name;
  };

  const rememberInput = async (path: string, use: string): Promise<string> => {
    const info = await lstat(path);
    if (!info.isFile()) throw new Error(`Release input must be a regular file: ${path}`);
    const sha256 = await hashFile(path);
    const previous = inputs.get(path);
    if (previous && previous.sha256 !== sha256)
      throw new Error(`Input changed during packaging: ${path}`);
    if (previous) {
      if (!previous.uses.includes(use)) previous.uses.push(use);
    } else inputs.set(path, { path: inputName(path), bytes: info.size, sha256, uses: [use] });
    return sha256;
  };

  const inputText = async (path: string, use = 'metadata'): Promise<string> => {
    const expected = await rememberInput(path, use);
    const text = await readFile(path, 'utf8');
    if (createHash('sha256').update(text).digest('hex') !== expected)
      throw new Error(`Input changed while reading: ${path}`);
    return text;
  };

  const manifest = async (path: string): Promise<Manifest> =>
    manifestSchema.parse(parseJson(await inputText(join(path, 'package.json'))));

  const copy = async (source: string, destination: string, mode?: number): Promise<void> => {
    const expected = await rememberInput(source, `copied:${inputName(destination)}`);
    const info = await lstat(source);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(source, destination);
    await chmod(destination, mode ?? (info.mode & 0o111 ? 0o755 : 0o644));
    if ((await hashFile(destination)) !== expected)
      throw new Error(`Input changed while copying: ${source}`);
  };

  const normalize = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await normalize(path);
      await utimes(path, epoch, epoch);
    }
    await chmod(directory, 0o755);
    await utimes(directory, epoch, epoch);
  };

  const verifyInputs = async (): Promise<void> => {
    for (const [path, value] of inputs)
      if ((await hashFile(path)) !== value.sha256)
        throw new Error(`Input changed during packaging; rebuild from stable source: ${path}`);
  };

  const dependency = async (name: string, from: string): Promise<string> => {
    packageName.parse(name);
    for (let directory = from; ; directory = dirname(directory)) {
      const candidate = join(directory, 'node_modules', name);
      if (await exists(join(candidate, 'package.json'))) return candidate;
      if (directory === root) break;
      const parent = dirname(directory);
      if (parent !== root && !safeRelative(relative(root, parent))) break;
    }
    throw new Error(
      `Missing locked release dependency ${name}, requested from ${relative(root, from)}`,
    );
  };

  const closure = async (seeds: string[], lock: Lock, strict = true): Promise<ReleasePackage[]> => {
    const packages = new Map<string, ReleasePackage>();
    async function visit(path: string): Promise<void> {
      if (packages.has(path)) return;
      const value = await manifest(path);
      if (!onPlatform(value))
        throw new Error(`Required dependency does not support Linux x64/glibc: ${path}`);
      const lockPath = relative(root, path);
      const locked = lock.packages[lockPath];
      if (locked?.link && (!locked.resolved || !safeRelative(locked.resolved)))
        throw new Error(`Invalid workspace link in package-lock.json: ${lockPath}`);
      const resolvedLock =
        locked?.link && locked.resolved ? lock.packages[locked.resolved] : locked;
      if (!resolvedLock || resolvedLock.version !== value.version)
        throw new Error(`Installed package does not match package-lock.json: ${lockPath}`);
      if (resolvedLock.dev) {
        if (!strict) return;
        throw new Error(`Developer dependency would enter release: ${lockPath}`);
      }
      packages.set(path, { path: lockPath, manifest: value });
      const names = new Set([
        ...Object.keys(value.dependencies ?? {}),
        ...Object.keys(value.peerDependencies ?? {}).filter(
          (name) => !value.peerDependenciesMeta?.[name]?.optional,
        ),
      ]);
      if (value.name === '@anthropic-ai/claude-agent-sdk') names.add(NATIVE_CLI);
      // The server runtime imports only the react-free /schema subpath, so staging
      // React itself would only widen the runtime boundary; the renderer bundles it via Vite.
      if (value.name === '@json-render/react') names.delete('react');
      for (const name of [...names].sort()) await visit(await dependency(name, path));
    }
    for (const name of seeds) await visit(await dependency(name, root));
    return [...packages.values()].sort((a, b) => a.path.localeCompare(b.path, 'en'));
  };

  const packageFiles = async (
    directory: string,
    value: Manifest,
    prefix = '',
  ): Promise<string[]> => {
    if (value.name === 'node-pty') return selectPtyPackageFiles(directory);
    const selected: string[] = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      // Package roots may contain development trees; nested names such as
      // yaml/dist/doc are executable modules and must not be mistaken for docs.
      if (
        entry.name.startsWith('.') ||
        entry.name === 'node_modules' ||
        (prefix === '' && FORBIDDEN_DIRECTORIES.has(entry.name))
      )
        continue;
      const path = join(directory, entry.name);
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink())
        throw new Error(`Dependency contains unexpected symlink: ${path}`);
      if (value.name === 'better-sqlite3') {
        // v13 loads an N-API prebuild directly. Exclude local node-gyp builds,
        // sources and other platforms so a host build cannot override this pin.
        if (prefix === '' && entry.isDirectory() && !['lib', 'prebuilds'].includes(entry.name))
          continue;
        if (extname(name) === '.node' && name !== SQLITE_NATIVE_BINDING) continue;
      }
      if (entry.isDirectory()) selected.push(...(await packageFiles(path, value, name)));
      else if (entry.isFile()) {
        const legal =
          LICENSE_NAME.test(entry.name) ||
          (value.name === 'playwright-core' && PLAYWRIGHT_NOTICE.test(name)) ||
          (value.name.startsWith('@anthropic-ai/claude-agent-sdk') && name === 'README.md');
        const code =
          RELEASE_EXTENSIONS.has(extname(entry.name)) &&
          !CONFIG_NAME.test(entry.name) &&
          !/(?:^|[.-])(?:test|spec|bench)(?:[.-]|$)/i.test(entry.name) &&
          !entry.name.endsWith('.map');
        const pdfTextAsset =
          value.name === 'pdfjs-dist' &&
          /^(?:cmaps\/[^/]+\.bcmap|standard_fonts\/[^/]+\.(?:pfb|ttf))$/.test(name);
        const astGrepLinux = deps.astGrepNativeTarget;
        if (
          legal ||
          code ||
          pdfTextAsset ||
          (value.name === NATIVE_CLI && name === 'claude') ||
          (value.name === astGrepLinux.name && name === astGrepLinux.binary)
        )
          selected.push(name);
      } else throw new Error(`Unexpected dependency input type: ${path}`);
    }
    return selected.sort();
  };

  const requirePackage = (packages: ReleasePackage[], name: string): ReleasePackage => {
    const result = packages.find(
      (item) => item.manifest.name === name && item.path === `node_modules/${name}`,
    );
    if (!result) throw new Error(`Missing release root package: ${name}`);
    return result;
  };

  const inputPlugin: Plugin = {
    name: 'record-release-inputs',
    setup(context) {
      context.onLoad({ filter: /\.(?:[cm]?[jt]s|json)$/ }, async ({ path }) => {
        await rememberInput(path, 'compiled');
        return undefined;
      });
    },
  };

  const compileDesktop = async (
    entry: string,
    outfile: string,
    preload: boolean,
  ): Promise<string[]> => {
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
      plugins: [inputPlugin],
    });
    const builtins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);
    for (const value of Object.values(result.metafile.outputs)) {
      for (const imported of value.imports) {
        if (
          !imported.external ||
          (imported.path !== 'electron' && (preload || !builtins.has(imported.path)))
        )
          throw new Error(
            `Unexpected ${preload ? 'sandbox preload' : 'main'} import: ${imported.path}`,
          );
      }
    }
    // A sandboxed preload can require Electron only. Shared schema dependencies
    // must be bundled rather than left for its restricted require implementation.
    return Object.keys(result.metafile.inputs).sort();
  };

  return {
    root,
    output,
    work,
    stage,
    runtime,
    artifacts,
    epoch,
    stageOnly,
    packagerEntry,
    environment,
    deps,
    inputs,
    inputPlugin,
    run,
    inputName,
    rememberInput,
    inputText,
    manifest,
    copy,
    normalize,
    verifyInputs,
    dependency,
    closure,
    packageFiles,
    requirePackage,
    compileDesktop,
  };
}
