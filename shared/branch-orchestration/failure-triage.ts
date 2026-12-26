/**
 * @file 提供单分支验收失败的纯函数共性/基线故障归因分析（Failure Triage）。
 * @implementation 从失败命令输出提取仓内相对文件路径，对比任务 changedFiles/exclusivePaths/sharedAppendPaths，并结合同波次多分支同命令失败信号，给出 sub_branch / likely_baseline / unknown 归因提示。
 * @updated 2026-12-26T16:30:00+08:00
 */
import type { TaskVerificationTriage, VerificationCommandResult } from './api.js';

const REPO_PATH_PREFIXES = [
  'frontend/',
  'server/',
  'shared/',
  'desktop/',
  'scripts/',
  'tests/',
  'packages/',
  'examples/',
  'docs/',
  '.github/',
  '.claude/',
];

const REPO_PATH_REGEX = new RegExp(
  `(?:^|[\\s(\`'"\\[:/\\\\])((?:${REPO_PATH_PREFIXES.map((p) => p.replace('.', '\\.')).join('|')})[A-Za-z0-9._/@-]+\\.(?:ts|tsx|mts|cts|js|mjs|cjs|css|json|sql|yml|yaml|md))`,
  'g',
);

const ROOT_FILE_REGEX =
  /(?:^|[\s(`'"[:])(package\.json|tsconfig(?:\.[a-z]+)?\.json|DESIGN\.md)(?=$|[\s)`'",:\]])/g;

function normalizePath(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function globToRegex(pattern: string): RegExp {
  const norm = normalizePath(pattern);
  let regexStr = '^';
  for (let i = 0; i < norm.length; i += 1) {
    const ch = norm[i] ?? '';
    if (ch === '*' && norm[i + 1] === '*') {
      if (norm[i + 2] === '/') {
        regexStr += '(?:.*/)?';
        i += 2;
      } else {
        regexStr += '.*';
        i += 1;
      }
    } else if (ch === '*') {
      regexStr += '[^/]*';
    } else if (ch === '?') {
      regexStr += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
  }
  regexStr += '$';
  return new RegExp(regexStr);
}

function matchesAnyScope(filePath: string, patterns: readonly string[]): boolean {
  const norm = normalizePath(filePath);
  for (const raw of patterns) {
    const pat = normalizePath(raw);
    if (!pat) continue;
    if (norm === pat) return true;
    if (pat.includes('*') || pat.includes('?')) {
      if (globToRegex(pat).test(norm)) return true;
    } else if (norm.startsWith(`${pat}/`)) {
      return true;
    }
  }
  return false;
}

export function extractReferencedRepoPaths(output: string): string[] {
  const found = new Set<string>();
  for (const match of output.matchAll(REPO_PATH_REGEX)) {
    const candidate = match[1];
    if (candidate) found.add(normalizePath(candidate));
  }
  for (const match of output.matchAll(ROOT_FILE_REGEX)) {
    const candidate = match[1];
    if (candidate) found.add(normalizePath(candidate));
  }
  return Array.from(found).slice(0, 32);
}

export interface AnalyzeVerificationFailureInput {
  readonly commandResults: readonly VerificationCommandResult[];
  readonly changedFiles: readonly string[];
  readonly exclusivePaths: readonly string[];
  readonly sharedAppendPaths: readonly string[];
  readonly outOfScopeFiles: readonly string[];
  readonly siblingFailedCommands?: readonly string[];
}

export function analyzeVerificationFailure(
  input: AnalyzeVerificationFailureInput,
): TaskVerificationTriage {
  const failedCommands = input.commandResults.filter((c) => c.exitCode !== 0 || c.timedOut);
  if (failedCommands.length === 0 && input.outOfScopeFiles.length === 0) {
    return { kind: 'unknown', reasons: [], referencedOutsidePaths: [] };
  }

  const reasons: string[] = [];
  const allowedPatterns = [
    ...input.exclusivePaths,
    ...input.sharedAppendPaths,
    ...input.changedFiles,
  ];
  const referencedAll = new Set<string>();
  for (const cmd of failedCommands) {
    for (const p of extractReferencedRepoPaths(cmd.output)) {
      referencedAll.add(p);
    }
  }

  const referencedOutsidePaths: string[] = [];
  const referencedInsidePaths: string[] = [];
  for (const path of referencedAll) {
    if (allowedPatterns.length > 0 && matchesAnyScope(path, allowedPatterns)) {
      referencedInsidePaths.push(path);
    } else if (allowedPatterns.length > 0) {
      referencedOutsidePaths.push(path);
    }
  }

  const siblingSet = new Set((input.siblingFailedCommands ?? []).map((c) => c.trim()));
  const sharedFailedCmds = failedCommands
    .map((c) => c.command.trim())
    .filter((cmd) => siblingSet.has(cmd));

  if (sharedFailedCmds.length > 0) {
    reasons.push(`同波次另有子分支在同一门禁命令失败：${sharedFailedCmds.join('、')}`);
  }
  if (referencedOutsidePaths.length > 0) {
    reasons.push(`失败日志指向子分支范围外路径：${referencedOutsidePaths.slice(0, 5).join('、')}`);
  }

  // If out-of-scope files exist with no failed commands, that's clearly a sub-branch issue.
  if (input.outOfScopeFiles.length > 0 && failedCommands.length === 0) {
    return {
      kind: 'sub_branch',
      reasons: [`子分支修改了白名单外文件：${input.outOfScopeFiles.slice(0, 5).join('、')}`],
      referencedOutsidePaths: [],
    };
  }

  // Likely baseline when either sibling tasks fail on the same command, OR all referenced paths are outside task scope.
  if (
    sharedFailedCmds.length > 0 ||
    (referencedOutsidePaths.length > 0 && referencedInsidePaths.length === 0)
  ) {
    return {
      kind: 'likely_baseline',
      reasons,
      referencedOutsidePaths: referencedOutsidePaths.slice(0, 12),
    };
  }

  if (referencedInsidePaths.length > 0) {
    return {
      kind: 'sub_branch',
      reasons: [`失败日志指向子分支范围内文件：${referencedInsidePaths.slice(0, 5).join('、')}`],
      referencedOutsidePaths: referencedOutsidePaths.slice(0, 12),
    };
  }

  return {
    kind: 'unknown',
    reasons,
    referencedOutsidePaths: referencedOutsidePaths.slice(0, 12),
  };
}
