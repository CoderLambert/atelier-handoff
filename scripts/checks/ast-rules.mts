/**
 * @file 运行仓内内置 ast-grep 规则单测（8/8）与全仓静态扫描门禁。
 * @implementation 通过 resolveBundledAstGrepBinary 单源调用内置二进制，杜绝命中系统 PATH 或 /usr/bin/sg。
 * @updated 2026-12-27T08:57:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBundledAstGrepBinary } from '#server/modules/ast-rules/index.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const configPath = join(repoRoot, 'scripts/checks/ast-rules/sgconfig.yml');
const binary = resolveBundledAstGrepBinary({ devRepoRoot: repoRoot });

function runStep(label: string, args: readonly string[]): void {
  const result = spawnSync(binary, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.stderr.write(`ast-rules check failed at "${label}" (exit=${String(result.status)}).\n`);
    process.exit(result.status ?? 1);
  }
}

runStep('ast-grep test', ['test', '--skip-snapshot-tests', '-c', configPath]);
runStep('ast-grep scan', ['scan', '-c', configPath]);
