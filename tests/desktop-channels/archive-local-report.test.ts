/**
 * @file scripts/e2e/archive-local-report.mts 单元测试。
 * @implementation 验证本机报告目录命名、合并 Markdown 摘要生成、blob 报告合并回写、latest 软链更新与超过保留上限的旧归档自动清理。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  archiveLocalE2EReport,
  buildCombinedSummaryMarkdown,
  formatRunFolderName,
  pruneOldArchiveDirs,
} from '../../scripts/e2e/archive-local-report.mjs';

describe('archive-local-report', () => {
  it('formats sanitized timestamped run folder names', () => {
    const folder = formatRunFolderName({
      runId: '52824970108',
      runAttempt: '1',
      jobStatus: 'Success',
      suite: 'main-post-merge',
      refName: 'main',
      prNumber: '',
      headSha: '748710bae9a9926db6',
      now: new Date(2026, 11, 31, 4, 5, 6),
    });
    assert.equal(folder, '20261231-040506-success-main-post-merge-run52824970108-748710ba');
  });

  it('builds combined summary markdown with selection plan and suite sections', () => {
    const md = buildCombinedSummaryMarkdown({
      meta: {
        runId: '42',
        runAttempt: '1',
        jobStatus: 'success',
        suite: 'affected',
        refName: 'feat/test',
        prNumber: '262',
        headSha: 'abcdef1234567890',
        now: new Date('2026-12-30T20:00:00.000Z'),
      },
      archiveDir: '/tmp/reports/run42',
      hasHtmlReport: true,
      planJsonText: JSON.stringify({
        base: 'origin/main',
        changedFilesCount: 2,
        degradedToAll: false,
        l2: { mode: 'subset', files: ['a.browser.test.ts'], reasons: ['affected'] },
        l3: { mode: 'none', files: [], reasons: ['no web changes'] },
        l4: { mode: 'none', files: [], reasons: ['no desktop changes'] },
      }),
      l2Summary: 'L2 passed: 1/1',
      l3Summary: null,
      desktopSummary: null,
    });

    assert.match(md, /PR #262 \(feat\/test\)/);
    assert.match(md, /\| L2 Component \| `subset` \(1 files\)/);
    assert.match(md, /## L2 Component Browser Suite/);
    assert.match(md, /L2 passed: 1\/1/);
    assert.doesNotMatch(md, /## L3 Web E2E Suite/);
  });

  it('archives merged HTML report, summaries, artifacts, updates latest symlink, and prunes old runs', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'atelier-report-archive-'));
    try {
      const repoRoot = path.join(sandbox, 'repo');
      const archiveRoot = path.join(sandbox, 'reports');
      const testResultsDir = path.join(repoRoot, 'test-results');
      const blobDir = path.join(testResultsDir, 'blob-reports');
      const artifactsDir = path.join(testResultsDir, 'playwright-artifacts');
      mkdirSync(blobDir, { recursive: true });
      mkdirSync(artifactsDir, { recursive: true });
      mkdirSync(archiveRoot, { recursive: true });

      // Pre-populate 3 older archive runs + 1 unrelated file
      mkdirSync(path.join(archiveRoot, '20261201-000001-success-affected-run1-aaaaaaaa'));
      mkdirSync(path.join(archiveRoot, '20261202-000001-success-affected-run2-bbbbbbbb'));
      mkdirSync(path.join(archiveRoot, '20261203-000001-success-affected-run3-cccccccc'));
      writeFileSync(path.join(archiveRoot, 'README.txt'), 'keep me', 'utf8');

      writeFileSync(path.join(blobDir, 'l2.zip'), 'fake-blob-l2', 'utf8');
      writeFileSync(path.join(blobDir, 'l3.zip'), 'fake-blob-l3', 'utf8');
      writeFileSync(path.join(testResultsDir, 'e2e-summary-l2.md'), 'L2 summary body', 'utf8');
      writeFileSync(path.join(testResultsDir, 'e2e-summary-l3.md'), 'L3 summary body', 'utf8');
      writeFileSync(
        path.join(testResultsDir, 'affected-plan.json'),
        JSON.stringify({ base: 'origin/main', changedFilesCount: 1, degradedToAll: false }),
        'utf8',
      );
      writeFileSync(path.join(artifactsDir, 'trace.zip'), 'trace-bytes', 'utf8');
      const stepSummaryPath = path.join(sandbox, 'step-summary.md');

      const mergedCalls: Array<{ blobDir: string; htmlOutputDir: string }> = [];
      const result = await archiveLocalE2EReport({
        repoRoot,
        archiveRoot,
        keepCount: 2,
        stepSummaryPath,
        metadata: {
          runId: '999',
          runAttempt: '1',
          jobStatus: 'success',
          suite: 'all',
          refName: 'main',
          prNumber: '',
          headSha: '1234567890abcdef',
          now: new Date(2026, 11, 31, 4, 10, 0),
        },
        mergeBlobReports: async (srcBlobDir, outHtmlDir) => {
          mergedCalls.push({ blobDir: srcBlobDir, htmlOutputDir: outHtmlDir });
          mkdirSync(outHtmlDir, { recursive: true });
          writeFileSync(path.join(outHtmlDir, 'index.html'), '<html>merged</html>', 'utf8');
        },
      });

      assert.equal(mergedCalls.length, 1);
      assert.equal(result.prunedCount, 2);
      assert.ok(result.htmlIndexFile && existsSync(result.htmlIndexFile));
      assert.equal(readFileSync(result.htmlIndexFile, 'utf8'), '<html>merged</html>');
      // Also mirrored back to repoRoot/playwright-report for failure upload step
      assert.equal(
        readFileSync(path.join(repoRoot, 'playwright-report', 'index.html'), 'utf8'),
        '<html>merged</html>',
      );
      assert.ok(existsSync(path.join(result.archiveDir, 'affected-plan.json')));
      assert.ok(existsSync(path.join(result.archiveDir, 'playwright-artifacts', 'trace.zip')));
      assert.match(readFileSync(result.summaryFile, 'utf8'), /L2 summary body/);
      assert.match(readFileSync(result.summaryFile, 'utf8'), /L3 summary body/);

      // latest symlink points to the newest folder
      const latestStat = lstatSync(result.latestLink);
      assert.ok(latestStat.isSymbolicLink());
      assert.equal(readlinkSync(result.latestLink), path.basename(result.archiveDir));

      // Retention kept newest 2 directories + latest + unrelated README.txt
      const remaining = readdirSync(archiveRoot).sort();
      assert.deepEqual(remaining, [
        '20261203-000001-success-affected-run3-cccccccc',
        '20261231-041000-success-all-run999-12345678',
        'README.txt',
        'latest',
      ]);

      // Step summary includes local archive pointer
      const stepSummary = readFileSync(stepSummaryPath, 'utf8');
      assert.match(stepSummary, /Local Machine Report Archive/);
      assert.match(stepSummary, /latest\/html\/index\.html/);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('pruneOldArchiveDirs handles missing directory safely', () => {
    assert.equal(pruneOldArchiveDirs('/nonexistent/atelier-reports-path', 10), 0);
  });
});
