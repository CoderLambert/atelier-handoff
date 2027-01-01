/**
 * @file Linux 发布包构建输入与运行时身份校验。
 * @implementation 校验 package.json、lockfile、Electron/Node/Shunt 二进制身份与许可，以及固定版本依赖闭包。
 * @updated 2027-01-01T18:15:00+08:00
 */
import { open, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { ptyPackagePath, terminalRuntimeVersions } from '../terminal-resources.mjs';
import {
  ELECTRON_VERSION,
  NATIVE_CLI,
  NODE_LICENSE_SHA256,
  ORM_VERSION,
  SHUNT,
  SQLITE_DRIVER_VERSION,
} from './constants.mjs';
import { exists, hashFile, parseJson } from './context.mjs';
import {
  createElectronIdentitySchema,
  createNodeIdentitySchema,
  lockSchema,
  type PackageContext,
  type ValidatedInputs,
} from './types.mjs';

export interface ShuntResolutionOptions {
  explicit?: string;
  pathEnv?: string;
  homeDir?: string;
  expectedSha256?: string;
  version?: string;
}

export async function resolvePinnedShunt(options: ShuntResolutionOptions = {}): Promise<{
  path: string;
  sha256: string;
}> {
  const expectedSha256 = options.expectedSha256 ?? SHUNT.sha256;
  const version = options.version ?? SHUNT.version;
  const explicit = options.explicit;
  const homeDir = options.homeDir ?? homedir();
  const candidates = explicit
    ? [resolve(explicit)]
    : [
        ...(options.pathEnv ?? '')
          .split(delimiter)
          .filter(Boolean)
          .map((directory) => resolve(directory, 'shunt')),
        join(homeDir, '.cargo/bin/shunt'),
        join(homeDir, '.local/opt/atelier/current', SHUNT.path),
      ];
  const seen = new Set<string>();
  const mismatches: Array<{ path: string; sha256: string }> = [];
  let matched: { path: string; sha256: string } | undefined;

  for (const candidate of candidates) {
    if (!(await exists(candidate))) continue;
    const path = await realpath(candidate);
    if (seen.has(path)) continue;
    seen.add(path);
    const info = await stat(path);
    if (!info.isFile() || !(info.mode & 0o111)) continue;
    const sha256 = await hashFile(path);
    if (sha256 === expectedSha256) {
      matched = { path, sha256 };
      break;
    }
    mismatches.push({ path, sha256 });
  }
  if (!matched) {
    if (mismatches.length > 0) {
      const checked = mismatches.map((item) => `${item.path} (got ${item.sha256})`).join('; ');
      throw new Error(
        `Shunt ${version} SHA-256 mismatch: expected ${expectedSha256}, checked ${checked}. Set ATELIER_BUILD_SHUNT (or .local/desktop-update.json buildShunt) to the pinned Linux x64 binary.`,
      );
    }
    throw new Error(
      `Missing Shunt ${version} Linux x64 executable; set ATELIER_BUILD_SHUNT (or .local/desktop-update.json buildShunt) to the pinned binary, or install it on PATH or in ~/.cargo/bin/shunt.`,
    );
  }
  const handle = await open(matched.path, 'r');
  try {
    const header = Buffer.alloc(20);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (
      bytesRead !== header.length ||
      !header.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) ||
      header[4] !== 2 || // ELF64
      header[5] !== 1 || // Little endian
      ![0, 3].includes(header[7] ?? -1) || // System V or Linux ABI
      ![2, 3].includes(header.readUInt16LE(16)) || // Executable or PIE
      header.readUInt16LE(18) !== 62 // AMD x86-64
    )
      throw new Error(`Shunt must be a Linux x64 ELF executable: ${matched.path}`);
  } finally {
    await handle.close();
  }
  return matched;
}

async function shuntInput(ctx: PackageContext): Promise<string> {
  const resolved = await resolvePinnedShunt({
    explicit: process.env.ATELIER_BUILD_SHUNT,
    pathEnv: ctx.environment.PATH,
  });
  const sha256 = await ctx.rememberInput(resolved.path, 'shunt-identity');
  if (sha256 !== SHUNT.sha256)
    throw new Error(
      `Shunt ${SHUNT.version} SHA-256 changed while staging at ${resolved.path}: expected ${SHUNT.sha256}, got ${sha256}.`,
    );
  return resolved.path;
}

export async function validatePackageInputs(ctx: PackageContext): Promise<ValidatedInputs> {
  const { root, environment, deps } = ctx;
  const nodeVersion = deps.nodeVersion;
  const electronIdentitySchema = createElectronIdentitySchema(ELECTRON_VERSION);
  const nodeIdentitySchema = createNodeIdentitySchema(nodeVersion);

  const project = await ctx.manifest(root);
  const lock = lockSchema.parse(parseJson(await ctx.inputText(join(root, 'package-lock.json'))));
  if (!/^\d+\.\d+\.\d+$/.test(project.version))
    throw new Error('Expected a numeric release version.');
  if (!project.dependencies) throw new Error('Application dependencies are missing.');
  if (
    project.devDependencies?.electron !== ELECTRON_VERSION ||
    lock.packages['node_modules/electron']?.version !== ELECTRON_VERSION
  )
    throw new Error(`Electron must be pinned to ${ELECTRON_VERSION}.`);
  const electronPackage = await ctx.manifest(join(root, 'node_modules/electron'));
  const electronDist = join(root, 'node_modules/electron/dist');
  if (
    electronPackage.version !== ELECTRON_VERSION ||
    (await ctx.inputText(join(electronDist, 'version'))).trim() !== ELECTRON_VERSION
  )
    throw new Error('Installed Electron package/distribution version mismatch.');
  electronIdentitySchema.parse(
    parseJson(
      ctx.run(
        join(electronDist, 'electron'),
        [
          '-p',
          'JSON.stringify({version:process.versions.electron,arch:process.arch,platform:process.platform})',
        ],
        { env: { ...environment, ELECTRON_RUN_AS_NODE: '1' } },
      ),
    ),
  );

  const explicitNode = process.env.ATELIER_BUILD_NODE ?? process.env.ATELIER_NODE_BINARY;
  if (
    process.env.ATELIER_BUILD_NODE &&
    process.env.ATELIER_NODE_BINARY &&
    resolve(process.env.ATELIER_BUILD_NODE) !== resolve(process.env.ATELIER_NODE_BINARY)
  )
    throw new Error('ATELIER_BUILD_NODE and ATELIER_NODE_BINARY disagree.');
  const candidates = explicitNode
    ? [resolve(explicitNode)]
    : [
        process.execPath,
        join(homedir(), `.local/share/mise/installs/node/${nodeVersion}/bin/node`),
        `/opt/node-v${nodeVersion}-linux-x64/bin/node`,
      ];
  let node: string | undefined;
  const candidateNotes: string[] = [];
  for (const candidate of candidates) {
    if (!(await exists(candidate))) {
      candidateNotes.push(`${candidate} (missing)`);
      continue;
    }
    const rawIdentity = parseJson(
      ctx.run(candidate, [
        '-p',
        'JSON.stringify({version:process.versions.node,arch:process.arch,platform:process.platform,glibc:process.report.getReport().header.glibcVersionRuntime})',
      ]),
    ) as { version?: unknown; arch?: unknown; platform?: unknown; glibc?: unknown };
    const identity = nodeIdentitySchema.safeParse(rawIdentity);
    if (identity.success) {
      node = await realpath(candidate);
      break;
    }
    candidateNotes.push(
      `${candidate} (got version=${String(rawIdentity.version)}, arch=${String(rawIdentity.arch)}, platform=${String(rawIdentity.platform)}, glibc=${String(rawIdentity.glibc ?? 'none')})`,
    );
  }
  if (!node) {
    const sourceHint = explicitNode
      ? ' (from ATELIER_BUILD_NODE/ATELIER_NODE_BINARY or .local/desktop-update.json buildNode)'
      : '';
    throw new Error(
      `Install Node ${nodeVersion} Linux x64/glibc or set ATELIER_BUILD_NODE to its exact binary. Checked${sourceHint}: ${candidateNotes.join('; ')}.`,
    );
  }
  const nodeLicense = process.env.ATELIER_NODE_LICENSE
    ? resolve(process.env.ATELIER_NODE_LICENSE)
    : join(dirname(dirname(node)), 'LICENSE');
  if ((await hashFile(nodeLicense)) !== NODE_LICENSE_SHA256)
    throw new Error(
      `Node ${nodeVersion} LICENSE does not match the pinned distribution; set ATELIER_NODE_LICENSE.`,
    );
  for (const path of [
    'dist/client/index.html',
    'dist/client/vendor/pdfjs/pdf.worker.min.mjs',
    'desktop/main.mts',
    'desktop/preload.cts',
  ])
    if (!(await exists(join(root, path))))
      throw new Error(
        `Missing build input ${path}; finish desktop sources and run npm run build first.`,
      );

  const shunt = await shuntInput(ctx);
  const releasePackages = await ctx.closure(deps.runtimeRoots, lock);
  const sdk = ctx.requirePackage(releasePackages, '@anthropic-ai/claude-agent-sdk');
  const cli = ctx.requirePackage(releasePackages, NATIVE_CLI);
  const orm = ctx.requirePackage(releasePackages, 'drizzle-orm');
  const sqliteDriver = ctx.requirePackage(releasePackages, 'better-sqlite3');
  for (const [name, version] of Object.entries(terminalRuntimeVersions)) {
    const dependency = ctx.requirePackage(releasePackages, name);
    if (project.dependencies[name] !== version || dependency.manifest.version !== version)
      throw new Error(`${name} must be pinned to ${version}.`);
    if (name === 'node-pty' && dependency.path !== ptyPackagePath)
      throw new Error(`PTY runtime must resolve from ${ptyPackagePath}.`);
  }
  for (const [item, version] of [
    [orm, ORM_VERSION],
    [sqliteDriver, SQLITE_DRIVER_VERSION],
  ] as const)
    if (project.dependencies[item.manifest.name] !== version || item.manifest.version !== version)
      throw new Error(`${item.manifest.name} must be pinned to ${version}.`);
  if (sdk.manifest.version !== cli.manifest.version || !sdk.manifest.claudeCodeVersion)
    throw new Error(
      'SDK and Linux x64 CLI package versions must match and declare the CLI version.',
    );

  return {
    project,
    lock,
    electronDist,
    node,
    nodeLicense,
    shunt,
    releasePackages,
    sdk,
    cli,
    orm,
    sqliteDriver,
  };
}
