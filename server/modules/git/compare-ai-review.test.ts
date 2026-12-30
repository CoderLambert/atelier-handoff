/**
 * @file 验证分支对比 AI 预审后端模块（compare-ai-review.ts）。
 * @implementation 使用真实临时 Git 仓库覆盖安全/写敏感路径/契约/缺测试/大规模风险检测、干净差异兜底、promptContext 长度上限与代理对安全截断及非法引用拒绝。
 * @updated 2026-12-29T21:50:00-06:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { LocalGit } from './git-cli.js';
import { buildComparePreReview, compareAiReviewResponse } from './compare-ai-review.js';
import { clearGitOpenCache } from './git-open-cache.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function withRepo(work: (repo: string) => Promise<void>) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-compare-ai-'));
  try {
    git(repo, ['init', '-b', 'main']);
    git(repo, ['config', 'user.name', 'Test User']);
    git(repo, ['config', 'user.email', 'test@example.com']);
    clearGitOpenCache();
    await work(repo);
  } finally {
    clearGitOpenCache();
    await rm(repo, { recursive: true, force: true });
  }
}

describe('compare-ai-review', () => {
  it('detects security, schema, missing tests, and scale risks', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'README.md'), 'init\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      git(repo, ['checkout', '-b', 'feat/risky']);
      await mkdir(join(repo, 'server/http'), { recursive: true });
      await mkdir(join(repo, 'shared/api'), { recursive: true });
      await writeFile(
        join(repo, 'server/http/auth-middleware.ts'),
        'export const verifyToken = () => true;\n',
        'utf8',
      );
      await writeFile(join(repo, 'shared/api/contract.ts'), 'export const VERSION = 2;\n', 'utf8');
      const largeLines = Array.from({ length: 420 }, (_, i) => `export const line${i} = ${i};`);
      await writeFile(join(repo, 'package.json'), '{"name":"demo","version":"1.0.0"}\n', 'utf8');
      await writeFile(join(repo, 'big-module.ts'), largeLines.join('\n') + '\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'risky changes']);

      const local = await LocalGit.open(repo);
      const result = await buildComparePreReview(local, {
        baseRef: 'main',
        headRef: 'feat/risky',
      });
      compareAiReviewResponse.parse(result);

      assert.equal(result.baseRef, 'main');
      assert.equal(result.headRef, 'feat/risky');
      assert.equal(result.ahead, 1);
      assert.equal(result.behind, 0);
      assert.equal(result.fileCount, 4);
      assert.ok(result.totalAdded > 400);

      const securityItem = result.checklist.find((item) => item.category === 'security');
      assert.ok(securityItem);
      assert.equal(securityItem.severity, 'high');
      assert.ok(securityItem.paths.includes('server/http/auth-middleware.ts'));

      const schemaItem = result.checklist.find((item) => item.category === 'schema');
      assert.ok(schemaItem);
      assert.equal(schemaItem.severity, 'medium');
      assert.ok(schemaItem.paths.includes('shared/api/contract.ts'));
      assert.ok(schemaItem.paths.includes('package.json'));

      const testsItem = result.checklist.find((item) => item.category === 'tests');
      assert.ok(testsItem);
      assert.equal(testsItem.severity, 'medium');
      assert.ok(testsItem.paths.includes('big-module.ts'));

      const scaleItem = result.checklist.find((item) => item.category === 'scale');
      assert.ok(scaleItem);
      assert.equal(scaleItem.severity, 'medium');

      assert.ok(result.promptContext.length <= 12_000);
      assert.ok(result.promptContext.includes('main'));
      assert.ok(result.promptContext.includes('feat/risky'));
    });
  });

  it('returns general info item when no elevated risk triggers', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'README.md'), 'init\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      git(repo, ['checkout', '-b', 'feat/docs']);
      await writeFile(join(repo, 'README.md'), 'init\nupdated docs\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'docs update']);

      const local = await LocalGit.open(repo);
      const result = await buildComparePreReview(local, {
        baseRef: 'main',
        headRef: 'feat/docs',
      });
      assert.equal(result.checklist.length, 1);
      assert.equal(result.checklist[0]?.category, 'general');
      assert.equal(result.checklist[0]?.severity, 'info');
    });
  });

  it('does not flag missing tests when a test file is changed alongside source', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'README.md'), 'init\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      git(repo, ['checkout', '-b', 'feat/tested']);
      await writeFile(
        join(repo, 'math.ts'),
        'export const add = (a: number, b: number) => a + b;\n',
      );
      await writeFile(join(repo, 'math.test.ts'), 'import { add } from "./math"; void add;\n');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'add math with test']);

      const local = await LocalGit.open(repo);
      const result = await buildComparePreReview(local, {
        baseRef: 'main',
        headRef: 'feat/tested',
      });
      assert.equal(
        result.checklist.find((item) => item.category === 'tests'),
        undefined,
      );
      assert.equal(result.checklist[0]?.category, 'general');
    });
  });

  it('caps promptContext at 12000 characters for very long file lists', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'README.md'), 'init\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      git(repo, ['checkout', '-b', 'feat/many-files']);
      const longDir = 'packages/' + 'segment-'.repeat(12) + 'nested';
      await mkdir(join(repo, longDir), { recursive: true });
      for (let i = 0; i < 25; i += 1) {
        await writeFile(join(repo, longDir, `auth-module-${i}.ts`), `export const v${i} = ${i};\n`);
      }
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'add many files']);

      const local = await LocalGit.open(repo);
      const result = await buildComparePreReview(local, {
        baseRef: 'main',
        headRef: 'feat/many-files',
        maxFiles: 25,
      });
      assert.ok(result.promptContext.length <= 12_000);
      assert.ok(result.checklist.some((item) => item.category === 'scale'));
      assert.ok(result.checklist.some((item) => item.category === 'security'));
    });
  });

  it('rejects invalid git refs', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'README.md'), 'init\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      const local = await LocalGit.open(repo);
      await assert.rejects(
        () =>
          buildComparePreReview(local, {
            baseRef: 'main..HEAD',
            headRef: 'HEAD',
          }),
        /Invalid|Too|Zod/i,
      );
    });
  });

  it('flags command/write-sensitive git modules in security checklist', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'README.md'), 'init\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      git(repo, ['checkout', '-b', 'feat/sensitive-git']);
      await mkdir(join(repo, 'lib'), { recursive: true });
      const sensitiveFiles = [
        'lib/git-hunk-ops.ts',
        'lib/git-conflict-write.ts',
        'lib/git-tags.ts',
        'lib/exec-helper.ts',
        'lib/spawn-runner.ts',
      ];
      for (const file of sensitiveFiles) {
        await writeFile(join(repo, file), 'export const ok = true;\n', 'utf8');
      }
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'touch write-sensitive modules']);

      const local = await LocalGit.open(repo);
      const result = await buildComparePreReview(local, {
        baseRef: 'main',
        headRef: 'feat/sensitive-git',
      });
      const securityItem = result.checklist.find((item) => item.category === 'security');
      assert.ok(securityItem);
      assert.equal(securityItem.severity, 'high');
      for (const file of sensitiveFiles) {
        assert.ok(
          securityItem.paths.includes(file),
          `expected security paths to include ${file}, got ${securityItem.paths.join(', ')}`,
        );
      }
    });
  });

  it('never splits UTF-16 surrogate pairs when truncating promptContext', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'README.md'), 'init\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'init']);

      git(repo, ['checkout', '-b', 'feat/surrogate-truncate']);
      // Build enough emoji-heavy paths to exceed 12,000 UTF-16 code units (note OS filename max is 255 bytes, so use nested dirs).
      const segment = '🚀'.repeat(40);
      const longDir = `src/${segment}/${segment}/${segment}/${segment}/${segment}`;
      await mkdir(join(repo, longDir), { recursive: true });
      for (let i = 0; i < 30; i += 1) {
        const file = `${'🔥'.repeat(40)}-${i}.ts`;
        await writeFile(join(repo, longDir, file), `export const v${i} = ${i};\n`);
      }
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'add emoji paths']);

      const local = await LocalGit.open(repo);
      const result = await buildComparePreReview(local, {
        baseRef: 'main',
        headRef: 'feat/surrogate-truncate',
        maxFiles: 30,
      });
      assert.ok(result.promptContext.length <= 12_000);
      assert.ok(result.promptContext.includes('... [truncated]'));
      assert.equal(
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(result.promptContext),
        false,
        'promptContext must not contain lone UTF-16 surrogates',
      );
    });
  });
});
