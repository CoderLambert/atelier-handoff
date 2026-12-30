/**
 * @file 本地自托管 Runner E2E 报告合并与本机归档脚本。
 * @implementation 将 L2/L3/L4 各套件生成的 Playwright blob 报告通过官方 merge-reports 合并为单份交互式 HTML 报告，与筛选决策表、各层 Markdown 摘要及失败产物一并归档至本机目录（默认 ~/atelier-e2e-reports），维护 latest 软链并按保留数量自动清理旧记录。
 * @updated 2026-12-31T04:00:00+08:00
 */
import { execFile } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const SCRIPT_DIR = fileURLToPath(new URL('.', import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const DEFAULT_KEEP_COUNT = 20;

export interface ArchiveMetadata {
  runId: string;
  runAttempt: string;
  jobStatus: string;
  suite: string;
  refName: string;
  prNumber: string;
  headSha: string;
  now?: Date;
}

export interface ArchiveOptions {
  repoRoot?: string;
  archiveRoot?: string;
  keepCount?: number;
  stepSummaryPath?: string;
  metadata: ArchiveMetadata;
  mergeBlobReports?: (blobDir: string, htmlOutputDir: string) => Promise<void>;
}

export interface ArchiveResult {
  archiveDir: string;
  latestLink: string;
  summaryFile: string;
  htmlIndexFile: string | null;
  prunedCount: number;
}

interface AffectedPlanSummary {
  base?: string;
  changedFilesCount?: number;
  degradedToAll?: boolean;
  l2?: { mode: string; files: string[]; reasons: string[] };
  l3?: { mode: string; files: string[]; reasons: string[] };
  l4?: { mode: string; files: string[]; reasons: string[] };
}

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 48) : fallback;
}

function formatLocalTimestamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hour = pad(date.getHours());
  const minute = pad(date.getMinutes());
  const second = pad(date.getSeconds());
  return `${year}${month}${day}-${hour}${minute}${second}`;
}

export function formatRunFolderName(meta: ArchiveMetadata): string {
  const stamp = formatLocalTimestamp(meta.now ?? new Date());
  const status = sanitizeSegment(meta.jobStatus || 'unknown', 'unknown').toLowerCase();
  const suite = sanitizeSegment(meta.suite || 'e2e', 'e2e').toLowerCase();
  const runId = sanitizeSegment(meta.runId || 'local', 'local');
  const shortSha = sanitizeSegment((meta.headSha || '').slice(0, 8), 'head');
  return `${stamp}-${status}-${suite}-run${runId}-${shortSha}`;
}

function readOptionalText(filePath: string): string | null {
  if (!existsSync(filePath)) {
    return null;
  }
  const content = readFileSync(filePath, 'utf8').trim();
  return content.length > 0 ? content : null;
}

function formatPlanTable(plan: AffectedPlanSummary, suite: string): string {
  const lines = [
    '## Affected E2E Selection Plan',
    '',
    '| Field | Value |',
    '| :--- | :--- |',
    `| Suite Mode | \`${suite || 'unknown'}\` |`,
    `| Base Ref | \`${plan.base ?? 'unknown'}\` (changed files: ${plan.changedFilesCount ?? 0}, degradedToAll: ${Boolean(plan.degradedToAll)}) |`,
  ];
  if (plan.l2) {
    lines.push(
      `| L2 Component | \`${plan.l2.mode}\` (${plan.l2.files.length} files) — ${plan.l2.reasons.join('; ')} |`,
    );
  }
  if (plan.l3) {
    lines.push(
      `| L3 Web E2E | \`${plan.l3.mode}\` (${plan.l3.files.length} files) — ${plan.l3.reasons.join('; ')} |`,
    );
  }
  if (plan.l4) {
    lines.push(
      `| L4 Desktop | \`${plan.l4.mode}\` (${plan.l4.files.length} files) — ${plan.l4.reasons.join('; ')} |`,
    );
  }
  return lines.join('\n');
}

export function buildCombinedSummaryMarkdown(params: {
  meta: ArchiveMetadata;
  archiveDir: string;
  hasHtmlReport: boolean;
  planJsonText: string | null;
  l2Summary: string | null;
  l3Summary: string | null;
  desktopSummary: string | null;
}): string {
  const { meta, archiveDir, hasHtmlReport, planJsonText, l2Summary, l3Summary, desktopSummary } =
    params;
  const generatedAt = (meta.now ?? new Date()).toISOString();
  const refLabel = meta.prNumber
    ? `PR #${meta.prNumber} (${meta.refName || 'branch'})`
    : meta.refName || 'unknown';
  const sections: string[] = [
    '# Atelier Local E2E Report',
    '',
    `- **Generated At**: ${generatedAt}`,
    `- **Status**: \`${meta.jobStatus || 'unknown'}\``,
    `- **Suite**: \`${meta.suite || 'unknown'}\``,
    `- **Ref**: ${refLabel}`,
    `- **Commit**: \`${(meta.headSha || 'unknown').slice(0, 12)}\``,
    `- **Run**: #${meta.runId || 'local'} (attempt ${meta.runAttempt || '1'})`,
    `- **Archive Dir**: \`${archiveDir}\``,
    `- **HTML Report**: ${hasHtmlReport ? `\`${path.join(archiveDir, 'html', 'index.html')}\`` : '_not generated (0 tests executed)_'}`,
  ];

  if (planJsonText) {
    try {
      const parsed = JSON.parse(planJsonText) as AffectedPlanSummary;
      sections.push('', formatPlanTable(parsed, meta.suite));
    } catch {
      sections.push('', '## Affected E2E Selection Plan', '', '_Invalid affected-plan.json_');
    }
  }

  if (l2Summary) {
    sections.push('', '## L2 Component Browser Suite', '', l2Summary);
  }
  if (l3Summary) {
    sections.push('', '## L3 Web E2E Suite', '', l3Summary);
  }
  if (desktopSummary) {
    sections.push('', '## L4 Desktop E2E Suite', '', desktopSummary);
  }

  if (!l2Summary && !l3Summary && !desktopSummary) {
    sections.push('', '_No E2E suites were executed in this run (all suites skipped)._');
  }

  return `${sections.join('\n')}\n`;
}

export function pruneOldArchiveDirs(archiveRoot: string, keepCount: number): number {
  if (!existsSync(archiveRoot) || keepCount < 1) {
    return 0;
  }
  const runDirs = readdirSync(archiveRoot)
    .filter((entry) => entry !== 'latest')
    .filter((entry) => {
      const fullPath = path.join(archiveRoot, entry);
      try {
        const stat = lstatSync(fullPath);
        return stat.isDirectory() && !stat.isSymbolicLink();
      } catch {
        return false;
      }
    })
    .sort((a, b) => b.localeCompare(a));

  const stale = runDirs.slice(keepCount);
  for (const dirName of stale) {
    rmSync(path.join(archiveRoot, dirName), { recursive: true, force: true });
  }
  return stale.length;
}

function updateLatestSymlink(archiveRoot: string, folderName: string): string {
  const latestLink = path.join(archiveRoot, 'latest');
  if (existsSync(latestLink)) {
    const stat = lstatSync(latestLink);
    if (stat.isSymbolicLink() || stat.isFile()) {
      unlinkSync(latestLink);
    } else {
      rmSync(latestLink, { recursive: true, force: true });
    }
  } else {
    try {
      // Remove dangling symlink if present
      lstatSync(latestLink);
      unlinkSync(latestLink);
    } catch {
      // No existing entry
    }
  }
  symlinkSync(folderName, latestLink, 'dir');
  return latestLink;
}

async function defaultMergeBlobReports(
  repoRoot: string,
  blobDir: string,
  htmlOutputDir: string,
): Promise<void> {
  const playwrightCli = path.join(repoRoot, 'node_modules', '@playwright', 'test', 'cli.js');
  await execFileAsync(
    process.execPath,
    [playwrightCli, 'merge-reports', '--reporter=html', blobDir],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        PLAYWRIGHT_HTML_OPEN: 'never',
        PLAYWRIGHT_HTML_REPORT: htmlOutputDir,
      },
      windowsHide: true,
    },
  );
}

function hasNonEmptyDirectory(dirPath: string): boolean {
  if (!existsSync(dirPath)) {
    return false;
  }
  return readdirSync(dirPath).length > 0;
}

export async function archiveLocalE2EReport(options: ArchiveOptions): Promise<ArchiveResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const archiveRoot =
    options.archiveRoot ??
    (process.env.ATELIER_E2E_LOCAL_REPORT_DIR?.trim() ||
      path.join(os.homedir(), 'atelier-e2e-reports'));
  const keepCount = Math.max(1, options.keepCount ?? DEFAULT_KEEP_COUNT);

  mkdirSync(archiveRoot, { recursive: true });
  const folderName = formatRunFolderName(options.metadata);
  const archiveDir = path.join(archiveRoot, folderName);
  mkdirSync(archiveDir, { recursive: true });

  const testResultsDir = path.join(repoRoot, 'test-results');
  const blobDir = path.join(testResultsDir, 'blob-reports');
  const repoHtmlReportDir = path.join(repoRoot, 'playwright-report');
  const archivedHtmlDir = path.join(archiveDir, 'html');

  let htmlIndexFile: string | null = null;
  const blobFiles = existsSync(blobDir)
    ? readdirSync(blobDir).filter((file) => file.endsWith('.zip'))
    : [];

  if (blobFiles.length > 0) {
    const mergeFn =
      options.mergeBlobReports ??
      ((srcBlobDir: string, outHtmlDir: string) =>
        defaultMergeBlobReports(repoRoot, srcBlobDir, outHtmlDir));
    await mergeFn(blobDir, archivedHtmlDir);
    if (existsSync(path.join(archivedHtmlDir, 'index.html'))) {
      htmlIndexFile = path.join(archivedHtmlDir, 'index.html');
      rmSync(repoHtmlReportDir, { recursive: true, force: true });
      cpSync(archivedHtmlDir, repoHtmlReportDir, { recursive: true });
    }
  } else if (existsSync(path.join(repoHtmlReportDir, 'index.html'))) {
    cpSync(repoHtmlReportDir, archivedHtmlDir, { recursive: true });
    htmlIndexFile = path.join(archivedHtmlDir, 'index.html');
  }

  const planPath = path.join(testResultsDir, 'affected-plan.json');
  const planJsonText = readOptionalText(planPath);
  if (planJsonText) {
    cpSync(planPath, path.join(archiveDir, 'affected-plan.json'));
  }

  const l2Summary = readOptionalText(path.join(testResultsDir, 'e2e-summary-l2.md'));
  const l3Summary = readOptionalText(path.join(testResultsDir, 'e2e-summary-l3.md'));
  const desktopSummary = readOptionalText(path.join(testResultsDir, 'e2e-summary-desktop.md'));

  const summaryMarkdown = buildCombinedSummaryMarkdown({
    meta: options.metadata,
    archiveDir,
    hasHtmlReport: htmlIndexFile !== null,
    planJsonText,
    l2Summary,
    l3Summary,
    desktopSummary,
  });
  const summaryFile = path.join(archiveDir, 'summary.md');
  writeFileSync(summaryFile, summaryMarkdown, 'utf8');

  const artifactsDir = path.join(testResultsDir, 'playwright-artifacts');
  if (hasNonEmptyDirectory(artifactsDir)) {
    cpSync(artifactsDir, path.join(archiveDir, 'playwright-artifacts'), { recursive: true });
  }

  const latestLink = updateLatestSymlink(archiveRoot, folderName);
  const prunedCount = pruneOldArchiveDirs(archiveRoot, keepCount);

  if (options.stepSummaryPath) {
    const summaryLines = [
      '## Local Machine Report Archive',
      '',
      `- **Latest HTML**: \`${path.join(latestLink, 'html', 'index.html')}\``,
      `- **Latest Markdown**: \`${path.join(latestLink, 'summary.md')}\``,
      `- **Run Archive**: \`${archiveDir}\` (retained latest ${keepCount} runs)`,
      '',
    ];
    appendFileSync(options.stepSummaryPath, summaryLines.join('\n'), 'utf8');
  }

  return {
    archiveDir,
    latestLink,
    summaryFile,
    htmlIndexFile,
    prunedCount,
  };
}

function parseKeepCount(raw: string | undefined): number {
  if (!raw) {
    return DEFAULT_KEEP_COUNT;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_KEEP_COUNT;
  }
  return Math.min(parsed, 200);
}

async function runCli(): Promise<void> {
  const result = await archiveLocalE2EReport({
    keepCount: parseKeepCount(process.env.ATELIER_E2E_LOCAL_REPORT_KEEP),
    stepSummaryPath: process.env.GITHUB_STEP_SUMMARY?.trim() || undefined,
    metadata: {
      runId: process.env.RUN_ID ?? 'local',
      runAttempt: process.env.RUN_ATTEMPT ?? '1',
      jobStatus: process.env.JOB_STATUS ?? 'completed',
      suite: process.env.SUITE ?? 'affected',
      refName: process.env.REF_NAME ?? '',
      prNumber: process.env.PR_NUMBER ?? '',
      headSha: process.env.HEAD_SHA ?? '',
    },
  });

  process.stdout.write(
    `Archived local E2E report to ${result.archiveDir} (latest -> ${result.latestLink}, pruned: ${result.prunedCount})\n`,
  );
}

const entryArg = process.argv[1];
const isEntrypoint =
  typeof entryArg === 'string' && path.resolve(entryArg) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  await runCli();
}
