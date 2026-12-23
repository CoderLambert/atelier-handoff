/**
 * @file 零 npm 纯 Node 递归依赖解析与安装器（用于托管 npm Tarball LSP 扩展的传递运行时依赖）。
 * @implementation 通过 npm abbreviated packument（application/vnd.npm.install-v1+json）按 SemVer 范围解析最优版本，经 SSRF 防护与 SHA-512 校验后安全解压至扁平/嵌套 node_modules，内置包数与总字节上限防炸弹。
 * @updated 2026-12-22T05:16:00-08:00
 */
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { assertSafeExternalHttpsUrl, safeFetchBuffer } from './network-guard.js';

const MAX_TRANSITIVE_PACKAGES = 150;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const METADATA_TIMEOUT_MS = 20_000;
const TARBALL_TIMEOUT_MS = 60_000;
const MAX_SINGLE_TARBALL_BYTES = 40 * 1024 * 1024;
const MAX_CONCURRENCY = 6;

interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly string[];
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/u, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

export function compareSemver(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const ai = a.prerelease[i];
    const bi = b.prerelease[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/u.test(ai);
    const bNum = /^\d+$/u.test(bi);
    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);
      if (diff !== 0) return diff;
    } else if (aNum) {
      return -1;
    } else if (bNum) {
      return 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

function parsePartialVersion(raw: string): {
  readonly major: number;
  readonly minor?: number;
  readonly patch?: number;
  readonly prerelease: readonly string[];
} | null {
  const cleaned = raw.trim().replace(/^v/u, '');
  const [corePart, prePart] = cleaned.split('-', 2);
  const parts = (corePart ?? '').split('.');
  if (parts.length === 0 || parts.length > 3) return null;
  const isWildcard = (s: string | undefined) =>
    s === undefined || s === '*' || s === 'x' || s === 'X';
  if (isWildcard(parts[0])) return null;
  const major = Number(parts[0]);
  if (!Number.isInteger(major) || major < 0) return null;
  const minor = isWildcard(parts[1]) ? undefined : Number(parts[1]);
  if (minor !== undefined && (!Number.isInteger(minor) || minor < 0)) return null;
  const patch = isWildcard(parts[2]) ? undefined : Number(parts[2]);
  if (patch !== undefined && (!Number.isInteger(patch) || patch < 0)) return null;
  return {
    major,
    ...(minor !== undefined ? { minor } : {}),
    ...(patch !== undefined ? { patch } : {}),
    prerelease: prePart ? prePart.split('.') : [],
  };
}

function matchesComparator(ver: ParsedSemver, comp: string): boolean {
  const trimmed = comp.trim();
  if (!trimmed || trimmed === '*' || trimmed === 'x' || trimmed === 'X' || trimmed === 'latest') {
    return ver.prerelease.length === 0;
  }
  if (trimmed.startsWith('^')) {
    const base = parsePartialVersion(trimmed.slice(1));
    if (!base) return false;
    const lower: ParsedSemver = {
      major: base.major,
      minor: base.minor ?? 0,
      patch: base.patch ?? 0,
      prerelease: base.prerelease,
    };
    if (compareSemver(ver, lower) < 0) return false;
    let upper: ParsedSemver;
    if (base.major > 0) {
      upper = { major: base.major + 1, minor: 0, patch: 0, prerelease: [] };
    } else if (base.minor !== undefined && base.minor > 0) {
      upper = { major: 0, minor: base.minor + 1, patch: 0, prerelease: [] };
    } else if (base.minor === undefined) {
      upper = { major: 1, minor: 0, patch: 0, prerelease: [] };
    } else if (base.patch !== undefined) {
      upper = { major: 0, minor: 0, patch: base.patch + 1, prerelease: [] };
    } else {
      upper = { major: 0, minor: 1, patch: 0, prerelease: [] };
    }
    return compareSemver(ver, upper) < 0;
  }
  if (trimmed.startsWith('~')) {
    const base = parsePartialVersion(trimmed.slice(1));
    if (!base) return false;
    const lower: ParsedSemver = {
      major: base.major,
      minor: base.minor ?? 0,
      patch: base.patch ?? 0,
      prerelease: base.prerelease,
    };
    if (compareSemver(ver, lower) < 0) return false;
    const upper: ParsedSemver =
      base.minor === undefined
        ? { major: base.major + 1, minor: 0, patch: 0, prerelease: [] }
        : { major: base.major, minor: base.minor + 1, patch: 0, prerelease: [] };
    return compareSemver(ver, upper) < 0;
  }
  const opMatch = /^(>=|<=|>|<|=)?\s*(.+)$/u.exec(trimmed);
  if (!opMatch) return false;
  const op = opMatch[1] ?? '=';
  const base = parsePartialVersion(opMatch[2] ?? '');
  if (!base) return false;
  if (op === '=' && (base.minor === undefined || base.patch === undefined)) {
    if (ver.major !== base.major) return false;
    if (base.minor !== undefined && ver.minor !== base.minor) return false;
    return true;
  }
  const target: ParsedSemver = {
    major: base.major,
    minor: base.minor ?? 0,
    patch: base.patch ?? 0,
    prerelease: base.prerelease,
  };
  const cmp = compareSemver(ver, target);
  if (op === '=') return cmp === 0;
  if (op === '>=') return cmp >= 0;
  if (op === '<=') return cmp <= 0;
  if (op === '>') return cmp > 0;
  if (op === '<') return cmp < 0;
  return false;
}

export function satisfiesSemverRange(version: string, range: string): boolean {
  const ver = parseSemver(version);
  if (!ver) return false;
  const trimmedRange = range.trim();
  if (!trimmedRange || trimmedRange === '*' || trimmedRange === 'latest') {
    return ver.prerelease.length === 0;
  }
  const allowsPrerelease = trimmedRange.includes('-');
  if (ver.prerelease.length > 0 && !allowsPrerelease) return false;

  const orBranches = trimmedRange.split('||');
  for (const branch of orBranches) {
    const b = branch.trim();
    if (!b) continue;
    const hyphen = /^([^\s]+)\s+-\s+([^\s]+)$/u.exec(b);
    if (hyphen) {
      if (matchesComparator(ver, `>=${hyphen[1]}`) && matchesComparator(ver, `<=${hyphen[2]}`)) {
        return true;
      }
      continue;
    }
    const tokens = b
      .replace(/([<>]=?|=|\^|~)\s+/gu, '$1')
      .split(/\s+/u)
      .filter(Boolean);
    if (tokens.length > 0 && tokens.every((tok) => matchesComparator(ver, tok))) {
      return true;
    }
  }
  return false;
}

interface PackumentVersionEntry {
  readonly version: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly dist?: { readonly tarball?: string; readonly integrity?: string };
}

interface AbbreviatedPackument {
  readonly 'dist-tags'?: Readonly<Record<string, string>>;
  readonly versions?: Readonly<Record<string, PackumentVersionEntry>>;
}

function encodePackageName(packageName: string): string {
  return packageName.startsWith('@')
    ? `@${encodeURIComponent(packageName.slice(1))}`
    : encodeURIComponent(packageName);
}

function isUnsupportedProtocol(range: string): boolean {
  const lower = range.trim().toLowerCase();
  return (
    lower.startsWith('git+') ||
    lower.startsWith('git:') ||
    lower.startsWith('http:') ||
    lower.startsWith('https:') ||
    lower.startsWith('file:') ||
    lower.startsWith('github:') ||
    lower.startsWith('workspace:')
  );
}

export interface TransitiveDepInstallParams {
  readonly stagingDir: string;
  readonly registries: readonly string[];
  readonly fetchImpl?: typeof fetch;
  readonly verifySha512Integrity: (buffer: Buffer, integrity: string) => boolean;
  readonly extractTarGzSafely: (tarGzBuffer: Buffer, destDir: string) => Promise<number>;
}

async function readPkgDeps(
  pkgDir: string,
): Promise<Array<{ readonly name: string; readonly range: string }>> {
  let raw: string;
  try {
    raw = await readFile(join(pkgDir, 'package.json'), 'utf8');
  } catch {
    return [];
  }
  const parsed = JSON.parse(raw) as {
    dependencies?: Record<string, unknown>;
    optionalDependencies?: Record<string, unknown>;
  };
  if (!parsed.dependencies || typeof parsed.dependencies !== 'object') return [];
  const optionalSet =
    parsed.optionalDependencies && typeof parsed.optionalDependencies === 'object'
      ? new Set(Object.keys(parsed.optionalDependencies))
      : new Set<string>();
  const deps: Array<{ readonly name: string; readonly range: string }> = [];
  for (const [name, value] of Object.entries(parsed.dependencies)) {
    if (optionalSet.has(name)) continue;
    if (typeof value === 'string' && value.trim()) {
      deps.push({ name, range: value.trim() });
    }
  }
  return deps;
}

export async function installTransitiveNpmDependencies(
  params: TransitiveDepInstallParams,
): Promise<number> {
  const packumentCache = new Map<string, Promise<AbbreviatedPackument>>();
  const installedRootVersions = new Map<string, string>();
  const queuedTargets = new Set<string>();
  let totalInstalled = 0;
  let totalBytes = 0;

  let orderedRegistries = [...params.registries];
  const promoteRegistry = (winner: string) => {
    if (orderedRegistries[0] === winner) return;
    orderedRegistries = [winner, ...orderedRegistries.filter((r) => r !== winner)];
  };

  const fetchPackument = (packageName: string): Promise<AbbreviatedPackument> => {
    const cached = packumentCache.get(packageName);
    if (cached) return cached;
    const promise = (async () => {
      let lastErr: unknown = null;
      for (const registryUrl of [...orderedRegistries]) {
        try {
          const url = `${registryUrl}/${encodePackageName(packageName)}`;
          const { buffer } = await safeFetchBuffer({
            url,
            label: 'Registry 依赖元数据地址',
            headers: { Accept: 'application/vnd.npm.install-v1+json, application/json' },
            timeoutMs: METADATA_TIMEOUT_MS,
            maxBytes: 12 * 1024 * 1024,
            fetchImpl: params.fetchImpl,
          });
          const data = JSON.parse(buffer.toString('utf8')) as AbbreviatedPackument;
          if (
            data &&
            typeof data === 'object' &&
            data.versions &&
            typeof data.versions === 'object'
          ) {
            promoteRegistry(registryUrl);
            return data;
          }
          throw new Error(`Invalid packument for ${packageName}`);
        } catch (error) {
          lastErr = error;
        }
      }
      const detail = lastErr instanceof Error ? lastErr.message : String(lastErr);
      throw new AppError(
        'INVALID_INPUT',
        `扩展包声明了未内置的运行时依赖 (${packageName})，自动解析失败: ${detail}`,
        400,
      );
    })();
    packumentCache.set(packageName, promise);
    return promise;
  };

  const resolveVersionEntry = async (
    packageName: string,
    rawRange: string,
  ): Promise<PackumentVersionEntry> => {
    let targetName = packageName;
    let range = rawRange;
    if (range.startsWith('npm:')) {
      const spec = range.slice(4);
      const atIdx = spec.lastIndexOf('@');
      if (atIdx > 0) {
        targetName = spec.slice(0, atIdx);
        range = spec.slice(atIdx + 1);
      } else {
        targetName = spec;
        range = 'latest';
      }
    }
    if (isUnsupportedProtocol(range)) {
      throw new AppError(
        'INVALID_INPUT',
        `扩展包声明了不受支持的依赖协议 (${packageName}: ${range})。`,
        400,
      );
    }
    const packument = await fetchPackument(targetName);
    const versions = packument.versions ?? {};
    const distTags = packument['dist-tags'] ?? {};
    if (range === 'latest' || range === '*') {
      const tagged = distTags.latest;
      if (tagged && versions[tagged]) return versions[tagged];
    }
    const taggedVer = distTags[range];
    if (taggedVer && versions[taggedVer]) {
      return versions[taggedVer];
    }
    const exact = versions[range];
    if (exact) return exact;

    let best: { readonly entry: PackumentVersionEntry; readonly parsed: ParsedSemver } | null =
      null;
    for (const [verStr, entry] of Object.entries(versions)) {
      if (!satisfiesSemverRange(verStr, range)) continue;
      const parsed = parseSemver(verStr);
      if (!parsed) continue;
      if (!best || compareSemver(parsed, best.parsed) > 0) {
        best = { entry, parsed };
      }
    }
    if (!best) {
      throw new AppError(
        'INVALID_INPUT',
        `扩展包声明了未内置的运行时依赖 (${packageName}@${range})，未找到匹配版本。`,
        400,
      );
    }
    return best.entry;
  };

  interface QueueItem {
    readonly parentDir: string;
    readonly name: string;
    readonly range: string;
  }

  const rootDeps = await readPkgDeps(params.stagingDir);
  if (rootDeps.length === 0) return 0;

  let currentWave: QueueItem[] = rootDeps.map((d) => ({
    parentDir: params.stagingDir,
    name: d.name,
    range: d.range,
  }));

  while (currentWave.length > 0) {
    const nextWave: QueueItem[] = [];
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < currentWave.length) {
        const item = currentWave[cursor];
        cursor += 1;
        if (!item) continue;

        const hoistedDir = resolve(params.stagingDir, 'node_modules', item.name);
        if (!isPathInside(params.stagingDir, hoistedDir)) {
          throw new AppError('INVALID_INPUT', `依赖路径越界: ${item.name}`, 400);
        }

        // Check if already installed at hoisted root and compatible
        const existingRootVer = installedRootVersions.get(item.name);
        if (existingRootVer && satisfiesSemverRange(existingRootVer, item.range)) {
          continue;
        }
        const alreadyExistsOnDisk =
          !existingRootVer &&
          (await stat(join(hoistedDir, 'package.json'))
            .then(() => true)
            .catch(() => false));
        if (alreadyExistsOnDisk) {
          try {
            const existingRaw = await readFile(join(hoistedDir, 'package.json'), 'utf8');
            const existingParsed = JSON.parse(existingRaw) as { version?: string };
            if (typeof existingParsed.version === 'string') {
              installedRootVersions.set(item.name, existingParsed.version);
              if (satisfiesSemverRange(existingParsed.version, item.range)) {
                continue;
              }
            }
          } catch {
            // Re-install if corrupted
          }
        }

        const entry = await resolveVersionEntry(item.name, item.range);
        const tarballUrl = entry.dist?.tarball;
        const integrity = entry.dist?.integrity;
        if (typeof tarballUrl !== 'string' || typeof integrity !== 'string') {
          throw new AppError(
            'INVALID_INPUT',
            `依赖 ${item.name}@${entry.version} 缺少 tarball 或 integrity 元数据。`,
            400,
          );
        }
        assertSafeExternalHttpsUrl(tarballUrl, '依赖 Tarball 下载地址');

        // Decide hoisted vs nested target directory
        let targetDir = hoistedDir;
        const curRootVer = installedRootVersions.get(item.name);
        if (curRootVer) {
          if (satisfiesSemverRange(curRootVer, item.range)) {
            continue;
          }
          targetDir = resolve(item.parentDir, 'node_modules', item.name);
          if (!isPathInside(params.stagingDir, targetDir)) {
            throw new AppError('INVALID_INPUT', `嵌套依赖路径越界: ${item.name}`, 400);
          }
        } else {
          installedRootVersions.set(item.name, entry.version);
        }

        const targetKey = `${targetDir}::${entry.version}`;
        if (queuedTargets.has(targetKey)) continue;
        queuedTargets.add(targetKey);

        totalInstalled += 1;
        if (totalInstalled > MAX_TRANSITIVE_PACKAGES) {
          throw new AppError(
            'INVALID_INPUT',
            `扩展传递依赖数量超过安全上限 (${MAX_TRANSITIVE_PACKAGES})，已中止安装。`,
            400,
          );
        }

        let tarGzBuffer: Buffer | null = null;
        let lastTarErr: unknown = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const fetched = await safeFetchBuffer({
              url: tarballUrl,
              label: '依赖 Tarball 下载地址',
              timeoutMs: TARBALL_TIMEOUT_MS,
              maxBytes: MAX_SINGLE_TARBALL_BYTES,
              fetchImpl: params.fetchImpl,
            });
            tarGzBuffer = fetched.buffer;
            break;
          } catch (error) {
            lastTarErr = error;
            if (
              error instanceof AppError &&
              error.code !== 'UPSTREAM_ERROR' &&
              error.code !== 'TIMEOUT'
            ) {
              throw error;
            }
          }
        }
        if (!tarGzBuffer) {
          throw lastTarErr;
        }
        totalBytes += tarGzBuffer.length;
        if (totalBytes > MAX_TOTAL_BYTES) {
          throw new AppError('INVALID_INPUT', '扩展传递依赖总大小超过安全上限 (150MB)。', 400);
        }
        if (!params.verifySha512Integrity(tarGzBuffer, integrity)) {
          throw new AppError(
            'INVALID_INPUT',
            `依赖 ${item.name}@${entry.version} SHA-512 完整性校验失败，已拒绝安装。`,
            400,
          );
        }

        await params.extractTarGzSafely(tarGzBuffer, targetDir);

        const childDeps = await readPkgDeps(targetDir);
        for (const child of childDeps) {
          nextWave.push({ parentDir: targetDir, name: child.name, range: child.range });
        }
      }
    };

    const workerCount = Math.min(MAX_CONCURRENCY, currentWave.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    currentWave = nextWave;
  }

  return totalInstalled;
}
