/**
 * @file 维护期精品 LSP 工具锁校验与同步脚本（支持 --check 离线校验与维护期哈希核对）。
 * @implementation 校验 curated-tools-lock.ts 与 BUILTIN_LSP_EXTENSIONS 的 1-to-1 对齐、官方 HTTPS 白名单主机、SHA-256 格式及 Vue 2.2.x 单进程锁定约束。
 * @updated 2026-12-22T04:47:00-08:00
 */
import { createHash } from 'node:crypto';
import { BUILTIN_LSP_EXTENSIONS } from '../shared/editor-extensions/index.js';
import {
  CURATED_TOOLS_LOCK,
  getCuratedToolLockEntry,
} from '../server/modules/editor-extensions/curated-tools-lock.js';
import { isOfficialWhitelistedHost } from '../server/modules/editor-extensions/network-guard.js';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const USER_AGENT =
  'Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)';

function runOfflineCheck(): number {
  const errors: string[] = [];

  for (const manifest of BUILTIN_LSP_EXTENSIONS) {
    const lock = getCuratedToolLockEntry(manifest.id);
    if (!lock) {
      errors.push(`Missing curated lock entry for catalog LSP: ${manifest.id}`);
      continue;
    }
    if (lock.lspServerId !== manifest.lspServerId) {
      errors.push(
        `lspServerId mismatch for ${manifest.id}: lock=${lock.lspServerId} vs catalog=${String(manifest.lspServerId)}`,
      );
    }
  }

  const catalogById = new Map(BUILTIN_LSP_EXTENSIONS.map((m) => [m.id, m]));
  for (const entry of CURATED_TOOLS_LOCK) {
    const manifest = catalogById.get(entry.extensionId);
    if (!manifest) {
      errors.push(`Orphan curated lock entry missing from catalog: ${entry.extensionId}`);
      continue;
    }
    if (entry.installChannel === 'npm-tarball' && entry.npmPackage) {
      if (manifest.packageSpec?.packageName !== entry.npmPackage.packageName) {
        errors.push(`npmPackage mismatch for ${entry.extensionId}`);
      }
      if (manifest.packageSpec?.versionTag && manifest.packageSpec.versionTag !== entry.version) {
        errors.push(
          `versionTag mismatch for ${entry.extensionId}: catalog=${manifest.packageSpec.versionTag} lock=${entry.version}`,
        );
      }
    }
    if (entry.extensionId === 'lsp.vue' && !/^2\.2\./u.test(entry.version)) {
      errors.push(`lsp.vue must stay pinned to 2.2.x single-process mode, got ${entry.version}`);
    }
    if (entry.installChannel === 'native-release') {
      const targets = Object.entries(entry.artifacts ?? {});
      if (targets.length === 0) {
        errors.push(`native-release ${entry.extensionId} defines no platform artifacts`);
      }
      for (const [target, artifact] of targets) {
        let parsed: URL;
        try {
          parsed = new URL(artifact.url);
        } catch {
          errors.push(`Invalid URL for ${entry.extensionId}[${target}]: ${artifact.url}`);
          continue;
        }
        if (parsed.protocol !== 'https:') {
          errors.push(`Non-HTTPS URL for ${entry.extensionId}[${target}]: ${artifact.url}`);
        }
        if (!isOfficialWhitelistedHost(parsed.hostname)) {
          errors.push(
            `Host not in official whitelist for ${entry.extensionId}[${target}]: ${parsed.hostname}`,
          );
        }
        if (
          !/^[0-9a-f]{64}$/u.test(artifact.sha256) ||
          artifact.sha256 === EMPTY_SHA256 ||
          /^([0-9a-f])\1{63}$/u.test(artifact.sha256)
        ) {
          errors.push(
            `Invalid or placeholder SHA-256 for ${entry.extensionId}[${target}]: ${artifact.sha256}`,
          );
        }
        const lowerPath = parsed.pathname.toLowerCase();
        if (
          artifact.format === 'tar.gz' &&
          !lowerPath.endsWith('.tar.gz') &&
          !lowerPath.endsWith('.tgz')
        ) {
          errors.push(
            `Format tar.gz mismatches URL for ${entry.extensionId}[${target}]: ${artifact.url}`,
          );
        }
        if (artifact.format === 'tar.xz' && !lowerPath.endsWith('.tar.xz')) {
          errors.push(
            `Format tar.xz mismatches URL for ${entry.extensionId}[${target}]: ${artifact.url}`,
          );
        }
        if (artifact.format === 'zip' && !lowerPath.endsWith('.zip')) {
          errors.push(
            `Format zip mismatches URL for ${entry.extensionId}[${target}]: ${artifact.url}`,
          );
        }
        if (
          artifact.format === 'gz' &&
          (!lowerPath.endsWith('.gz') || lowerPath.endsWith('.tar.gz'))
        ) {
          errors.push(
            `Format gz mismatches URL for ${entry.extensionId}[${target}]: ${artifact.url}`,
          );
        }
      }
    }
  }

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`[sync-curated-tools] ERROR: ${err}`);
    }
    return 1;
  }

  console.log(
    `[sync-curated-tools] ok (${CURATED_TOOLS_LOCK.length} curated tools verified against ${BUILTIN_LSP_EXTENSIONS.length} built-in LSP manifests)`,
  );
  return 0;
}

async function computeRemoteSha256(url: string): Promise<string> {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${url}`);
  }
  const hash = createHash('sha256');
  const buf = Buffer.from(await response.arrayBuffer());
  hash.update(buf);
  return hash.digest('hex');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--check') || args.length === 0) {
    process.exitCode = runOfflineCheck();
    return;
  }

  const toolIdx = args.indexOf('--hash');
  if (toolIdx >= 0 && args[toolIdx + 1]) {
    const extensionId = args[toolIdx + 1] as string;
    const entry = getCuratedToolLockEntry(extensionId);
    if (!entry?.artifacts) {
      console.error(`[sync-curated-tools] No native-release artifacts found for ${extensionId}`);
      process.exitCode = 1;
      return;
    }
    for (const [target, artifact] of Object.entries(entry.artifacts)) {
      const sha256 = await computeRemoteSha256(artifact.url);
      console.log(`${extensionId}[${target}] ${sha256}  ${artifact.url}`);
    }
    return;
  }

  console.error('Usage: tsx scripts/sync-curated-tools.mts [--check | --hash <extensionId>]');
  process.exitCode = 1;
}

void main();
