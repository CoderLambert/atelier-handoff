/**
 * @file 从前台工具终态中识别失败、修复与同命令复验。
 * @implementation 仅接受有限的包管理器命令和非重叠的工具记录，保留分类和证据标识，不执行命令或保存日志。
 * @updated 2027-01-01T01:57:00+08:00
 */
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { recoveryEvidenceSchema, type RecoveryEvidence } from '#shared/memory/experience.js';
import type { ToolCall } from '#shared/types.js';
import { sensitiveText } from '../sensitive.js';

const bashInput = z.strictObject({
  command: z.string().min(1).max(160),
  timeout: z.int().positive().optional(),
  description: z.string().optional(),
  run_in_background: z.literal(false).optional(),
  dangerouslyDisableSandbox: z.literal(false).optional(),
});
const bashOutput = z.strictObject({
  stdout: z.string(),
  stderr: z.string(),
  interrupted: z.literal(false),
  exitCode: z.int().optional(),
  isImage: z.literal(false).optional(),
  backgroundedByUser: z.literal(false).optional(),
  dangerouslyDisableSandbox: z.literal(false).optional(),
  noOutputExpected: z.literal(false).optional(),
});
const path = z.string().trim().min(1);
const editInput = z.strictObject({
  file_path: path,
  old_string: z.string(),
  new_string: z.string(),
  replace_all: z.boolean().optional(),
});
const writeInput = z.strictObject({ file_path: path, content: z.string() });
const editResult = z.object({
  staged: z.literal(false).optional(),
  filePath: path,
  error: z.never().optional(),
  success: z.literal(true).optional(),
  newString: z.string().optional(),
  content: z.string().optional(),
});
const timestamp = z.iso.datetime({ offset: true });

function decode<T>(schema: z.ZodType<T>, text: string): T | undefined {
  try {
    return schema.safeParse(JSON.parse(text)).data;
  } catch {
    return;
  }
}

function timing(tool: ToolCall) {
  if (
    !/^[a-z0-9._:-]{1,160}$/iu.test(tool.id) ||
    sensitiveText(tool.id) ||
    !timestamp.safeParse(tool.startedAt).success ||
    !tool.endedAt ||
    !timestamp.safeParse(tool.endedAt).success ||
    tool.subagentId !== undefined ||
    tool.outputTruncated ||
    tool.output.length > 32000 ||
    tool.inputSummary.length > 4000 ||
    (tool.outputLength !== undefined && tool.outputLength !== tool.output.length) ||
    (tool.bashLog && tool.bashLog.status !== 'complete') ||
    !tool.output.trim() ||
    /truncated|已截断|\[redacted\]|<redacted>/iu.test(tool.output) ||
    sensitiveText(tool.output) ||
    sensitiveText(tool.inputSummary)
  )
    return;
  const start = Date.parse(tool.startedAt);
  const end = Date.parse(tool.endedAt);
  if (start >= 0 && start <= end) return { start, end };
}

function editApplied(tool: ToolCall) {
  if (tool.status !== 'succeeded') return false;
  const args =
    tool.name === 'Edit'
      ? decode(editInput, tool.inputSummary)
      : decode(writeInput, tool.inputSummary);
  if (!args || /(?:^|[/\\])(?:package\.json|tsconfig[^/\\]*\.json|\.npmrc)$/iu.test(args.file_path))
    return false;
  const text = 'content' in args ? args.content : args.new_string;
  if (
    !text.trim() ||
    ('old_string' in args && args.old_string.trim() === text.trim()) ||
    sensitiveText(text) ||
    /@ts-(?:ignore|nocheck|expect-error)|(?:eslint|oxlint)-disable|\.\s*(?:skip|only|todo)\b|\b(?:xit|xdescribe)\s*\(|process\.exit\(0\)/iu.test(
      text,
    )
  )
    return false;
  if (!tool.output.trimStart().startsWith('{'))
    return !/\b(?:staged|denied|failed|no changes?|not written)\b/iu.test(tool.output);
  const result = decode(editResult, tool.output);
  return Boolean(
    result &&
    result.filePath === args.file_path &&
    (result.newString ?? result.content ?? text) === text,
  );
}

function foreground(tool: ToolCall) {
  if (
    tool.bashExecution?.phase !== 'foreground' ||
    tool.bashExecution.controllable !== false ||
    (tool.status !== 'succeeded' && tool.status !== 'failed')
  )
    return;
  const input = decode(bashInput, tool.inputSummary);
  if (!input || (tool.command !== undefined && tool.command !== input.command)) return;
  // PostToolUse records SDK JSON. Failure hooks and stream fallback may carry plain text.
  let text = tool.output;
  if (text.trimStart().startsWith('{')) {
    const result = decode(bashOutput, text);
    if (
      !result ||
      (result.exitCode !== undefined && (result.exitCode === 0) !== (tool.status === 'succeeded'))
    )
      return;
    text = result.stdout + '\n' + result.stderr;
  }
  text = stripVTControlCharacters(text);
  if (
    sensitiveText(text) ||
    !text.trim() ||
    /\b(?:background(?:ed)?|interrupted|timed out|dry[- ]run|no tests (?:found|to run)|bypassed)\b|--(?:if-present|passWithNoTests|skip)|跳过|未执行|已取消/iu.test(
      text,
    )
  )
    return;
  // Common test summaries include zero skip/failure counters even when every test ran.
  const summary = text.replace(
    /\b(?:0[ \t]+(?:skipped|failed|errors?)|(?:skipped|fail(?:ed)?|errors?)[ \t]*:?[ \t]*0)\b/giu,
    '',
  );
  if (/\bskip(?:ped|ping)?\b|\b0 tests\b|\btests\s*:?\s*0\b/iu.test(summary)) return;
  if (
    tool.status === 'succeeded' &&
    /\b(?:exit(?:ed with)? (?:code|status)\s*:?\s*-?[1-9]\d*|fail(?:ed|ure)?|[1-9]\d* errors?|error TS\d+|AssertionError|ERR_ASSERTION|MODULE_NOT_FOUND)\b|\berror:|失败/iu.test(
      summary,
    )
  )
    return;
  return { command: input.command, text };
}

type Check = Pick<RecoveryEvidence, 'manager' | 'check'>;
function verification(command: string): Check | undefined {
  const [manager, verb, script, ...extra] = command.split(' ');
  if (extra.length || (manager !== 'npm' && manager !== 'pnpm' && manager !== 'yarn')) return;
  if (verb !== 'run' && (script !== undefined || (manager === 'npm' && verb !== 'test'))) return;
  const check = recoveryEvidenceSchema.shape.check.safeParse(verb === 'run' ? script : verb);
  if (check.success) return { manager, check: check.data };
}

function symptom(text: string, check: Check['check']) {
  const missing =
    /\bcannot find (?:module|package) ['"]((?:@[\w.-]+\/)?[a-z0-9][\w.-]*)['"]/iu.exec(text);
  if (missing?.[1]) return { cause: 'dependencies' as const, dependency: missing[1] };
  const executable =
    /\b(vite|vitest|tsc|tsx|jest|oxlint|eslint|webpack|rollup|esbuild): (?:command )?not found\b/iu.exec(
      text,
    )?.[1] ??
    /\bcommand not found: (vite|vitest|tsc|tsx|jest|oxlint|eslint|webpack|rollup|esbuild)\b/iu.exec(
      text,
    )?.[1];
  if (executable)
    return {
      cause: 'dependencies' as const,
      dependency: executable === 'tsc' ? 'typescript' : executable,
    };
  if (/\berror TS\d{4,5}:/u.test(text)) return { cause: 'types' as const };
  if (
    (check === 'test' || check === 'check') &&
    /\b(?:AssertionError|ERR_ASSERTION|AssertionFailedError)\b|\bexpect\(.{1,160}\)\.to\w+\(/u.test(
      text,
    )
  )
    return { cause: 'assertion' as const };
  if (
    (check === 'lint' || check === 'check' || check === 'build') &&
    /\b(?:eslint|oxlint)\b.{0,60}\berror\b|\berror\s+.{1,200}\s(?:[\w@/-]+\/)?[a-z]+(?:-[a-z]+)+\b|\bproblems?\s+\([1-9]\d* errors?/iu.test(
      text,
    )
  )
    return { cause: 'lint' as const };
}

function installs(command: string, manager: Check['manager'], dependency: string) {
  if (command === manager + ' install') return true;
  if (manager === 'npm') return command === 'npm ci' || command === 'npm install ' + dependency;
  return (
    command === manager + ' add ' + dependency ||
    command === manager + ' install --frozen-lockfile' ||
    (manager === 'yarn' && command === 'yarn install --immutable')
  );
}

type Attempt = Check & {
  command: string;
  failureId: string;
  cause: RecoveryEvidence['cause'];
  dependency?: string;
  repairId?: string;
  end: number;
};

export function verifiedRecovery(tools: readonly ToolCall[]): RecoveryEvidence | undefined {
  const recent = tools.slice(-64);
  const first = recent[0];
  if (
    !first ||
    !first.runId ||
    !first.sessionId ||
    new Set(recent.map((t) => t.id)).size !== recent.length
  )
    return;
  let pending: Attempt | undefined;
  let verified: RecoveryEvidence | undefined;
  for (const tool of recent) {
    if (tool.runId !== first.runId || tool.sessionId !== first.sessionId) return;
    if (tool.name !== 'Bash' && tool.name !== 'Edit' && tool.name !== 'Write') continue;
    const time = timing(tool);
    if (!time || (pending && time.start < pending.end)) {
      pending = verified = undefined;
      continue;
    }
    if (tool.name !== 'Bash') {
      verified = undefined;
      pending =
        pending && !pending.dependency && editApplied(tool)
          ? { ...pending, repairId: tool.id, end: time.end }
          : undefined;
      continue;
    }
    const shell = foreground(tool);
    if (!shell) {
      pending = verified = undefined;
      continue;
    }
    const check = verification(shell.command);
    if (tool.status === 'failed') {
      // Never recover an older success after a later failure, even if the new symptom is unknown.
      verified = undefined;
      const reason = check && symptom(shell.text, check.check);
      pending =
        check && reason
          ? { ...check, ...reason, command: shell.command, failureId: tool.id, end: time.end }
          : undefined;
    } else if (
      pending?.dependency &&
      installs(shell.command, pending.manager, pending.dependency)
    ) {
      pending = { ...pending, repairId: tool.id, end: time.end };
    } else if (pending && pending.command === shell.command) {
      const { manager, check, cause, failureId, repairId } = pending;
      verified = recoveryEvidenceSchema.safeParse({
        manager,
        check,
        cause,
        failureId,
        repairId,
        repair: pending.dependency ? 'install' : 'edit',
        verificationId: tool.id,
        verifiedAt: time.end,
      }).data;
      pending = undefined;
    } else if (!check) {
      // Unknown shell steps could change the workspace or bypass the original verification.
      pending = verified = undefined;
    }
  }
  return verified;
}
