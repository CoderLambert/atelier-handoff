/**
 * @file 实现 Playwright 自定义 Markdown 摘要报告器，输出供 Agent 与开发者直读的步骤级 E2E 报告。
 * @implementation 采集每个用例的 project、状态、耗时、步骤明细、附件截图相对路径与失败信息，在测试结束时写入 test-results/e2e-summary.md。
 * @updated 2026-12-30T14:45:00+08:00
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import type {
  FullConfig,
  FullResult,
  Reporter,
  TestCase,
  TestResult,
  TestStep,
} from '@playwright/test/reporter';

interface RecordedStep {
  readonly title: string;
  readonly durationMs: number;
  readonly failed: boolean;
}

interface RecordedCase {
  readonly project: string;
  readonly title: string;
  readonly file: string;
  readonly status: TestResult['status'];
  readonly durationMs: number;
  readonly steps: readonly RecordedStep[];
  readonly screenshots: readonly string[];
  readonly errorMessage?: string;
}

export default class MarkdownSummaryReporter implements Reporter {
  private rootDir = process.cwd();
  private readonly outputFile: string;
  private readonly cases: RecordedCase[] = [];
  private readonly stepsByTestId = new Map<string, RecordedStep[]>();

  constructor(options: { readonly outputFile?: string } = {}) {
    this.outputFile = options.outputFile ?? 'test-results/e2e-summary.md';
  }

  onBegin(config: FullConfig): void {
    this.rootDir = config.rootDir;
  }

  onStepEnd(testCase: TestCase, _result: TestResult, step: TestStep): void {
    if (step.category !== 'test.step') return;
    const list = this.stepsByTestId.get(testCase.id) ?? [];
    list.push({
      title: step.title,
      durationMs: step.duration,
      failed: Boolean(step.error),
    });
    this.stepsByTestId.set(testCase.id, list);
  }

  onTestEnd(testCase: TestCase, result: TestResult): void {
    const projectName = testCase.parent.project()?.name ?? 'default';
    const relFile = relative(this.rootDir, testCase.location.file).replaceAll('\\', '/');
    const screenshots = result.attachments
      .filter((att) => att.contentType === 'image/png' && typeof att.path === 'string')
      .map((att) => {
        const relPath = att.path ? relative(process.cwd(), att.path).replaceAll('\\', '/') : '';
        return `${att.name} (\`${relPath}\`)`;
      });

    const firstError = result.errors[0]?.message;
    this.cases.push({
      project: projectName,
      title: testCase.title,
      file: relFile,
      status: result.status,
      durationMs: result.duration,
      steps: this.stepsByTestId.get(testCase.id) ?? [],
      screenshots,
      ...(firstError ? { errorMessage: firstError.split('\n')[0] } : {}),
    });
  }

  async onEnd(result: FullResult): Promise<void> {
    const passed = this.cases.filter((c) => c.status === 'passed').length;
    const failed = this.cases.filter(
      (c) => c.status === 'failed' || c.status === 'timedOut',
    ).length;
    const skipped = this.cases.filter((c) => c.status === 'skipped').length;

    const lines: string[] = [
      '# Atelier E2E Summary Report',
      '',
      `- **Overall Status**: \`${result.status}\``,
      `- **Totals**: ${String(passed)} passed, ${String(failed)} failed, ${String(skipped)} skipped (${String(this.cases.length)} total)`,
      `- **Duration**: ${(result.duration / 1000).toFixed(2)}s`,
      `- **Generated At**: ${new Date().toISOString()}`,
      '',
      '## Test Cases',
      '',
      '| Project | Case | Status | Duration | File |',
      '| --- | --- | --- | ---: | --- |',
    ];

    for (const item of this.cases) {
      lines.push(
        `| \`${item.project}\` | ${item.title} | \`${item.status}\` | ${(item.durationMs / 1000).toFixed(2)}s | \`${item.file}\` |`,
      );
    }

    lines.push('', '## Step Details & Visual Evidence', '');
    for (const item of this.cases) {
      lines.push(`### [${item.project}] ${item.title} (\`${item.status}\`)`, '');
      if (item.errorMessage) {
        lines.push(`- **Error**: \`${item.errorMessage}\``);
      }
      if (item.steps.length > 0) {
        lines.push('| Step | Status | Duration |', '| --- | --- | ---: |');
        for (const st of item.steps) {
          lines.push(
            `| ${st.title} | \`${st.failed ? 'failed' : 'passed'}\` | ${(st.durationMs / 1000).toFixed(2)}s |`,
          );
        }
      }
      if (item.screenshots.length > 0) {
        lines.push('', '**Screenshots**:');
        for (const shot of item.screenshots) {
          lines.push(`- ${shot}`);
        }
      }
      lines.push('');
    }

    const outPath = resolve(process.cwd(), this.outputFile);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, `${lines.join('\n')}\n`, 'utf8');
  }
}
