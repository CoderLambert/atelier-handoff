/**
 * @file 读取仓库根 .node-version 作为打包链路唯一的 Node 版本来源。
 * @implementation 校验语义化版本号格式，防止打包脚本各自硬编码导致漂移。
 * @updated 2026-12-29T05:30:00-08:00
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SEMVER_RE = /^\d+\.\d+\.\d+$/u;

export function readPinnedNodeVersion(root: string): string {
  const version = readFileSync(join(root, '.node-version'), 'utf8').trim();
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Invalid .node-version "${version}"; expected exact x.y.z version.`);
  }
  return version;
}
