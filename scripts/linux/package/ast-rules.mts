/**
 * @file Linux 运行时内置 ast-rules 资产选择、装配与完整性校验。
 * @implementation 严格过滤 YAML 规则与测试文件，拒绝符号链接与空文件，并校验 staging 后集合完全一致。
 * @updated 2026-12-29T18:46:00-08:00
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

export const LINUX_AST_RULES_ASSET_DIR = 'server/assets/ast-rules';
const AST_RULES_YAML_PATTERN = /\.ya?ml$/iu;

async function hashAstRuleFile(path: string): Promise<string> {
  const digest = createHash('sha256');
  await pipeline(createReadStream(path), digest);
  return digest.digest('hex');
}

export async function selectLinuxRuntimeAstRulesFiles(sourceRoot: string): Promise<string[]> {
  const baseDir = join(sourceRoot, LINUX_AST_RULES_ASSET_DIR);
  const baseInfo = await lstat(baseDir).catch(() => null);
  if (!baseInfo) {
    throw new Error(`Linux runtime ast-rules directory is missing: ${LINUX_AST_RULES_ASSET_DIR}`);
  }
  if (baseInfo.isSymbolicLink()) {
    throw new Error(
      `Linux runtime ast-rules directory cannot be a symlink: ${LINUX_AST_RULES_ASSET_DIR}`,
    );
  }
  if (!baseInfo.isDirectory()) {
    throw new Error(
      `Linux runtime ast-rules path is not a directory: ${LINUX_AST_RULES_ASSET_DIR}`,
    );
  }

  const selected: string[] = [];
  let sgconfigSize = 0;

  async function walk(relPrefix: string): Promise<void> {
    const currentDir = join(sourceRoot, relPrefix);
    for (const entry of await readdir(currentDir, { withFileTypes: true })) {
      const relPath = `${relPrefix}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        throw new Error(`Linux runtime ast-rules contains unexpected symlink: ${relPath}`);
      }
      if (entry.name.startsWith('.')) {
        continue;
      }
      if (entry.isDirectory()) {
        await walk(relPath);
      } else if (entry.isFile()) {
        if (!AST_RULES_YAML_PATTERN.test(entry.name)) {
          continue;
        }
        const fileInfo = await lstat(join(sourceRoot, relPath));
        if (fileInfo.isSymbolicLink() || !fileInfo.isFile()) {
          throw new Error(`Linux runtime ast-rules entry must be a regular file: ${relPath}`);
        }
        if (fileInfo.size === 0) {
          throw new Error(`Linux runtime ast-rules YAML file is empty: ${relPath}`);
        }
        if (relPath === `${LINUX_AST_RULES_ASSET_DIR}/sgconfig.yml`) {
          sgconfigSize = fileInfo.size;
        }
        selected.push(relPath);
      } else {
        throw new Error(`Linux runtime ast-rules contains unexpected entry type: ${relPath}`);
      }
    }
  }

  await walk(LINUX_AST_RULES_ASSET_DIR);
  const sorted = selected.sort();
  if (!sorted.includes(`${LINUX_AST_RULES_ASSET_DIR}/sgconfig.yml`) || sgconfigSize === 0) {
    throw new Error(
      `Linux runtime ast-rules bundle is missing non-empty ${LINUX_AST_RULES_ASSET_DIR}/sgconfig.yml.`,
    );
  }
  if (
    !sorted.some(
      (file) =>
        file.startsWith(`${LINUX_AST_RULES_ASSET_DIR}/rules/`) && AST_RULES_YAML_PATTERN.test(file),
    )
  ) {
    throw new Error(
      `Linux runtime ast-rules bundle is missing YAML files under ${LINUX_AST_RULES_ASSET_DIR}/rules/.`,
    );
  }
  if (
    !sorted.some(
      (file) =>
        file.startsWith(`${LINUX_AST_RULES_ASSET_DIR}/rule-tests/`) &&
        AST_RULES_YAML_PATTERN.test(file),
    )
  ) {
    throw new Error(
      `Linux runtime ast-rules bundle is missing YAML files under ${LINUX_AST_RULES_ASSET_DIR}/rule-tests/.`,
    );
  }
  return sorted;
}

export async function assertLinuxBundledAstRulesIntegrity(
  runtimeDir: string,
  expectedFiles?: readonly string[],
): Promise<string[]> {
  const actualFiles = await selectLinuxRuntimeAstRulesFiles(runtimeDir);
  if (expectedFiles) {
    const actualSet = new Set(actualFiles);
    const expectedSet = new Set(expectedFiles);
    const missing = expectedFiles.filter((file) => !actualSet.has(file));
    if (missing.length > 0) {
      throw new Error(
        `Linux runtime ast-rules bundle is missing expected files: ${missing.join(', ')}`,
      );
    }
    const extra = actualFiles.filter((file) => !expectedSet.has(file));
    if (extra.length > 0) {
      throw new Error(
        `Linux runtime ast-rules bundle contains unexpected extra files: ${extra.join(', ')}`,
      );
    }
  }
  return actualFiles;
}

export async function stageLinuxRuntimeAstRules(
  sourceRoot: string,
  runtimeDir: string,
  copyAsset?: (source: string, destination: string) => Promise<void>,
): Promise<{ path: string; sha256: string }[]> {
  const selected = await selectLinuxRuntimeAstRulesFiles(sourceRoot);
  const staged: { path: string; sha256: string }[] = [];
  for (const relPath of selected) {
    const source = join(sourceRoot, relPath);
    const destination = join(runtimeDir, relPath);
    if (copyAsset) {
      await copyAsset(source, destination);
    } else {
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(source, destination);
      await chmod(destination, 0o644);
    }
    staged.push({
      path: `resources/runtime/${relPath}`,
      sha256: await hashAstRuleFile(destination),
    });
  }
  await assertLinuxBundledAstRulesIntegrity(runtimeDir, selected);
  return staged;
}
