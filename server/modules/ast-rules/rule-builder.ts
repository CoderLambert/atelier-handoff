/**
 * @file 基于 Before/After 示例生成 ast-grep YAML 规则并在隔离临时目录中执行单测与全仓 Blast Radius 预扫描。
 * @implementation 使用 yaml 包生成与校验规则 YAML，通过内置 ast-grep 二进制在 os.tmpdir() 下运行 test 与 scan --json=compact，确保绝不修改目标项目目录。
 * @updated 2026-12-27T13:07:00-08:00
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { parseAllDocuments, stringify } from 'yaml';
import { z } from 'zod';
import {
  AST_RULE_BLAST_RADIUS_WARNING_THRESHOLD,
  astRulePreviewRequestSchema,
  astRulePreviewResponseSchema,
  type AstRuleBlastRadiusMatch,
  type AstRuleExamplePreview,
  type AstRuleLanguage,
  type AstRulePreviewRequest,
  type AstRulePreviewResponse,
} from '#shared/ast-rules/index.js';
import { AppError } from '#shared/errors.js';
import { resolveBundledAstGrepBinary } from './binary.js';

const PREVIEW_COMMAND_TIMEOUT_MS = 8_000;
const MAX_TEST_OUTPUT_CHARS = 4_000;
const MAX_SNIPPET_CHARS = 300;
const MAX_SAMPLE_MATCHES = 10;
const MAX_PROCESS_BUFFER_BYTES = 8 * 1024 * 1024;

const blastRadiusMatchSchema = z.looseObject({
  file: z.string().min(1),
  text: z.string().optional(),
  lines: z.string().optional(),
  range: z.looseObject({
    start: z.looseObject({
      line: z.number().int().min(0),
    }),
  }),
});

const blastRadiusOutputSchema = z.array(blastRadiusMatchSchema);

export interface PreviewAstRuleParams {
  readonly projectRoot: string;
  readonly request: AstRulePreviewRequest;
  readonly signal?: AbortSignal;
}

interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly stdoutTruncated: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function buildAstRuleYamlFromBeforeAfter(input: AstRulePreviewRequest): string {
  const validated = astRulePreviewRequestSchema.parse(input);
  const override = validated.yamlOverride?.trim();
  if (override) {
    const docs = parseAllDocuments(override);
    const [doc] = docs;
    if (docs.length !== 1 || !doc) {
      throw new AppError('AST_RULES_CONFIG_INVALID', 'YAML 规则仅支持单个文档。', 400);
    }
    if (doc.errors.length > 0) {
      throw new AppError(
        'AST_RULES_CONFIG_INVALID',
        `YAML 规则语法无效：${doc.errors[0]?.message ?? 'parse error'}`,
        400,
      );
    }
    const parsed: unknown = doc.toJS();
    if (!isPlainObject(parsed)) {
      throw new AppError('AST_RULES_CONFIG_INVALID', 'YAML 规则根节点必须为映射对象。', 400);
    }
    if (typeof parsed.id === 'string' && parsed.id.trim() !== validated.id) {
      throw new AppError(
        'AST_RULES_CONFIG_INVALID',
        `YAML 规则 id（${parsed.id.trim()}）必须与请求规则 ID（${validated.id}）一致。`,
        400,
      );
    }
    return override;
  }

  const isDeleteFix = validated.removeMatch === true;
  const trimmedAfter = validated.afterCode?.trim();
  const hasReplaceFix = !isDeleteFix && typeof trimmedAfter === 'string' && trimmedAfter.length > 0;
  const hasFix = hasReplaceFix || isDeleteFix;
  const ruleObject: Record<string, unknown> = {
    id: validated.id,
    language: validated.language,
    severity: validated.severity,
    message: validated.message,
    rule: {
      pattern: validated.beforeCode,
    },
    ...(isDeleteFix ? { fix: '' } : hasReplaceFix ? { fix: trimmedAfter } : {}),
    metadata: {
      fixStrategy: hasFix ? 'deterministic' : 'ai-assisted',
    },
  };

  return stringify(ruleObject).trimEnd();
}

function runAstGrepCommand(
  binary: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<CommandResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(new AppError('ABORTED', '规则预览已取消。', 499));
      return;
    }

    const child = spawn(binary, [...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stdoutTruncated = false;
    let settled = false;
    let timedOut = false;

    let killTimer: ReturnType<typeof setTimeout> | null = null;
    const terminateChild = () => {
      child.kill('SIGTERM');
      if (!killTimer) {
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // Child already exited.
          }
        }, 1500);
        killTimer.unref?.();
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      terminateChild();
      rejectPromise(new AppError('ABORTED', '规则预览已取消。', 499));
    };

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      terminateChild();
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= MAX_PROCESS_BUFFER_BYTES) {
        stdoutTruncated = true;
        return;
      }
      if (stdoutBytes + chunk.length > MAX_PROCESS_BUFFER_BYTES) {
        stdoutTruncated = true;
      }
      const slice =
        stdoutBytes + chunk.length > MAX_PROCESS_BUFFER_BYTES
          ? chunk.subarray(0, MAX_PROCESS_BUFFER_BYTES - stdoutBytes)
          : chunk;
      stdoutBytes += slice.length;
      stdoutChunks.push(slice);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes >= MAX_PROCESS_BUFFER_BYTES) return;
      const slice =
        stderrBytes + chunk.length > MAX_PROCESS_BUFFER_BYTES
          ? chunk.subarray(0, MAX_PROCESS_BUFFER_BYTES - stderrBytes)
          : chunk;
      stderrBytes += slice.length;
      stderrChunks.push(slice);
    });

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      rejectPromise(
        new AppError('AST_RULES_EXEC_FAILED', '无法执行内置 ast-grep 二进制文件。', 500),
      );
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise({
        exitCode: code ?? 1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        timedOut,
        stdoutTruncated,
      });
    });
  });
}

function formatRelativeMatchPath(projectRoot: string, rawFile: string): string {
  const rel = (isAbsolute(rawFile) ? relative(projectRoot, rawFile) : rawFile)
    .replaceAll('\\', '/')
    .replace(/^\.\//u, '');
  if (rel === '..' || rel.startsWith('../')) {
    return rel.split('/').pop() ?? 'external-file';
  }
  return rel;
}

function truncateText(text: string, maxChars: number): string {
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}

function parseBlastRadiusMatches(
  projectRoot: string,
  stdout: string,
  stdoutTruncated: boolean,
): { count: number; samples: AstRuleBlastRadiusMatch[] } {
  if (stdoutTruncated) {
    throw new AppError(
      'AST_RULES_OUTPUT_TRUNCATED',
      '规则匹配范围过大，扫描输出超过 8 MB 上限，请缩小匹配模式后重试。',
      413,
    );
  }
  const trimmed = stdout.trim();
  if (!trimmed) {
    return { count: 0, samples: [] };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch {
    throw new AppError('AST_RULES_EXEC_FAILED', '无法解析 ast-grep 扫描结果。', 500);
  }
  const matches = blastRadiusOutputSchema.parse(parsedJson);
  const samples: AstRuleBlastRadiusMatch[] = matches.slice(0, MAX_SAMPLE_MATCHES).map((item) => {
    const rawSnippet = (item.lines ?? item.text ?? '').trim();
    return {
      filePath: formatRelativeMatchPath(projectRoot, item.file),
      line: item.range.start.line + 1,
      snippet: truncateText(rawSnippet, MAX_SNIPPET_CHARS),
    };
  });
  return { count: matches.length, samples };
}

const LANGUAGE_FILE_EXTENSIONS: Readonly<Record<AstRuleLanguage, string>> = {
  typescript: '.ts',
  tsx: '.tsx',
  javascript: '.js',
  jsx: '.jsx',
  css: '.css',
  html: '.html',
};

function yamlHasFixField(yamlText: string): boolean {
  try {
    const docs = parseAllDocuments(yamlText);
    const parsed: unknown = docs[0]?.toJS();
    return isPlainObject(parsed) && (typeof parsed.fix === 'string' || isPlainObject(parsed.fix));
  } catch {
    return false;
  }
}

async function runExampleFixPreviews(params: {
  readonly binary: string;
  readonly tempDir: string;
  readonly rulePath: string;
  readonly language: AstRuleLanguage;
  readonly invalidExamples: readonly string[];
  readonly hasFix: boolean;
  readonly signal?: AbortSignal;
}): Promise<AstRuleExamplePreview[]> {
  const { binary, tempDir, rulePath, language, invalidExamples, hasFix, signal } = params;
  if (invalidExamples.length === 0) return [];

  const examplesDir = join(tempDir, 'examples');
  await mkdir(examplesDir, { recursive: true });
  const ext = LANGUAGE_FILE_EXTENSIONS[language];
  const entries = invalidExamples.slice(0, 5).map((before, idx) => ({
    before,
    fileName: `example-${idx}${ext}`,
    filePath: join(examplesDir, `example-${idx}${ext}`),
  }));

  await Promise.all(entries.map((entry) => writeFile(entry.filePath, entry.before, 'utf8')));

  const scanRes = await runAstGrepCommand(
    binary,
    ['scan', '--json=compact', '-r', rulePath, examplesDir],
    tempDir,
    PREVIEW_COMMAND_TIMEOUT_MS,
    signal,
  );

  const matchedFiles = new Set<string>();
  const trimmedOut = scanRes.stdout.trim();
  if (!scanRes.timedOut && !scanRes.stdoutTruncated && trimmedOut.startsWith('[')) {
    try {
      const parsed = blastRadiusOutputSchema.parse(JSON.parse(trimmedOut));
      for (const item of parsed) {
        const normalized = item.file.replaceAll('\\', '/');
        const base = normalized.split('/').pop();
        if (base) matchedFiles.add(base);
      }
    } catch {
      // Ignore malformed example scan output and fall back to unmatched state.
    }
  }

  let rewrittenByFile = new Map<string, string>();
  let rewriteSucceeded = false;
  if (hasFix) {
    const rewriteRes = await runAstGrepCommand(
      binary,
      ['scan', '--update-all', '-r', rulePath, examplesDir],
      tempDir,
      PREVIEW_COMMAND_TIMEOUT_MS,
      signal,
    );
    if (!rewriteRes.timedOut && (rewriteRes.exitCode === 0 || rewriteRes.exitCode === 1)) {
      const contents = await Promise.all(
        entries.map(async (entry) => {
          const text = await readFile(entry.filePath, 'utf8');
          return [entry.fileName, text] as const;
        }),
      );
      rewrittenByFile = new Map(contents);
      rewriteSucceeded = true;
    }
  }

  return entries.map((entry) => {
    const matched = matchedFiles.has(entry.fileName);
    const rawAfter = rewriteSucceeded ? (rewrittenByFile.get(entry.fileName) ?? null) : null;
    return {
      before: truncateText(entry.before, 2_000),
      after: rawAfter !== null ? truncateText(rawAfter, 2_000) : null,
      matched,
      changed: rawAfter !== null && rawAfter !== entry.before,
    };
  });
}

export async function previewAstRule(
  params: PreviewAstRuleParams,
): Promise<AstRulePreviewResponse> {
  const { projectRoot, signal } = params;
  const request = astRulePreviewRequestSchema.parse(params.request);
  const yaml = buildAstRuleYamlFromBeforeAfter(request);
  const binary = resolveBundledAstGrepBinary();

  const tempDir = await mkdtemp(join(tmpdir(), 'atelier-ast-preview-'));
  try {
    const rulesDir = join(tempDir, 'rules');
    const ruleTestsDir = join(tempDir, 'rule-tests');
    await Promise.all([
      mkdir(rulesDir, { recursive: true }),
      mkdir(ruleTestsDir, { recursive: true }),
    ]);

    const sgConfigPath = join(tempDir, 'sgconfig.yml');
    const rulePath = join(rulesDir, `${request.id}.yml`);
    const testPath = join(ruleTestsDir, `${request.id}-test.yml`);

    const sgConfigYaml = stringify({
      ruleDirs: ['rules'],
      testConfigs: [{ testDir: 'rule-tests' }],
    });

    const invalidExamples =
      request.invalidExamples.length > 0 ? request.invalidExamples : [request.beforeCode];
    const testCaseYaml = stringify({
      id: request.id,
      ...(request.validExamples.length > 0 ? { valid: request.validExamples } : {}),
      invalid: invalidExamples,
    });

    await Promise.all([
      writeFile(sgConfigPath, sgConfigYaml, 'utf8'),
      writeFile(rulePath, `${yaml}\n`, 'utf8'),
      writeFile(testPath, testCaseYaml, 'utf8'),
    ]);

    const testResult = await runAstGrepCommand(
      binary,
      ['test', '--skip-snapshot-tests', '-c', sgConfigPath],
      tempDir,
      PREVIEW_COMMAND_TIMEOUT_MS,
      signal,
    );

    const combinedTestOutput = [testResult.stdout, testResult.stderr]
      .map((part) => part.trim())
      .filter(Boolean)
      .join('\n');
    const testOutput = truncateText(
      testResult.timedOut ? `${combinedTestOutput}\n[timeout after 8s]`.trim() : combinedTestOutput,
      MAX_TEST_OUTPUT_CHARS,
    );
    const testPassed = !testResult.timedOut && testResult.exitCode === 0;

    const scanResult = await runAstGrepCommand(
      binary,
      ['scan', '--json=compact', '-r', rulePath, projectRoot],
      projectRoot,
      PREVIEW_COMMAND_TIMEOUT_MS,
      signal,
    );

    let blastRadiusCount = 0;
    let sampleMatches: AstRuleBlastRadiusMatch[] = [];
    if (scanResult.timedOut) {
      throw new AppError('AST_RULES_TIMEOUT', '全仓 Blast Radius 预扫描超时（8 秒）。', 504);
    }

    if (scanResult.exitCode === 0 || scanResult.stdout.trim().startsWith('[')) {
      const parsed = parseBlastRadiusMatches(
        projectRoot,
        scanResult.stdout,
        scanResult.stdoutTruncated,
      );
      blastRadiusCount = parsed.count;
      sampleMatches = parsed.samples;
    } else if (scanResult.stderr.trim()) {
      throw new AppError(
        'AST_RULES_CONFIG_INVALID',
        `规则扫描失败：${truncateText(scanResult.stderr.trim(), 300)}`,
        400,
      );
    }

    const exampleResults = await runExampleFixPreviews({
      binary,
      tempDir,
      rulePath,
      language: request.language,
      invalidExamples,
      hasFix: yamlHasFixField(yaml),
      signal,
    });

    return astRulePreviewResponseSchema.parse({
      yaml,
      testPassed,
      testOutput,
      blastRadiusCount,
      blastRadiusWarning: blastRadiusCount > AST_RULE_BLAST_RADIUS_WARNING_THRESHOLD,
      sampleMatches,
      exampleResults,
    });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}
