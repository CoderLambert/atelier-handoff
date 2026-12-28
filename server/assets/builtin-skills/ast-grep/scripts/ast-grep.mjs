#!/usr/bin/env node
/**
 * Zero-dependency helper wrapping Atelier's bundled ast-grep binary (AST_GREP_PATH).
 * Provides: offline regex-misuse validation, two-pass safe replace/delete, compact output limits,
 * and --pattern-file / --rewrite-file / --stdin input to avoid shell $VAR expansion traps.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const DEFAULT_LIMIT = 50;
const DEFAULT_MAX_CHARS = 160;
const DEFAULT_TIMEOUT_MS = 30_000;

const REGEX_HINTS = [
  {
    re: /\\(?:w|d|s|b|W|D|S)\b/,
    hint: 'Regex shorthand (\\w, \\d, \\s) is not valid in ast-grep. Use $VAR or $$$.',
  },
  {
    re: /\.\*|\.\+/,
    hint: 'Regex wildcard (.* / .+) is not valid in ast-grep. Use $$$ for multiple nodes or rg for text.',
  },
  {
    re: /\[[a-zA-Z0-9]-[a-zA-Z0-9]\]/,
    hint: 'Regex character class ([a-z]) is not valid in ast-grep. Use $VAR or rg.',
  },
  { re: /^\^|\$$/, hint: 'Regex anchors (^ / $) are not valid in ast-grep patterns.' },
];

function fail(message, code = 2) {
  process.stderr.write(`[ast-grep-helper] ${message}\n`);
  process.exit(code);
}

function resolveBinary() {
  const bin = process.env.AST_GREP_PATH?.trim();
  if (!bin) {
    fail('AST_GREP_PATH is not set in the environment. Bundled ast-grep binary is unavailable.');
  }
  return bin;
}

function validatePattern(pattern, force) {
  if (!pattern || !pattern.trim()) fail('Missing --pattern (or --pattern-file / --stdin).');
  if (force) return;
  for (const { re, hint } of REGEX_HINTS) {
    if (re.test(pattern)) {
      fail(`Pattern looks like regex: ${hint} Pass --force if this is intentional code syntax.`);
    }
  }
}

function truncateLine(text, maxChars) {
  const single = String(text ?? '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (single.length <= maxChars) return single;
  return `${single.slice(0, Math.max(10, maxChars - 1))}…`;
}

function parseArgs(argv) {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === '-h' || subcommand === '--help') {
    process.stdout.write(
      [
        'Usage: node "$AST_GREP_HELPER" <subcommand> [options] [paths...]',
        'Subcommands: search, replace, delete, scan, cst, test, raw',
        'Common options: --pattern, --pattern-file, --stdin, --rewrite, --rewrite-file,',
        '  --lang, --rule, --inline-rules, --config, --globs, --limit, --max-chars,',
        '  --timeout, --apply, --force',
      ].join('\n') + '\n',
    );
    process.exit(0);
  }
  if (subcommand === 'raw') {
    const rawArgs = rest[0] === '--' ? rest.slice(1) : rest;
    return { subcommand, opts: {}, positional: rawArgs };
  }
  const opts = { globs: [] };
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--') {
      positional.push(...rest.slice(i + 1));
      break;
    }
    if (arg === '--apply' || arg === '--force' || arg === '--stdin') {
      opts[arg.slice(2)] = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const val = eq === -1 ? rest[++i] : arg.slice(eq + 1);
      if (val === undefined) fail(`Option --${key} requires a value.`);
      if (key === 'globs' || key === 'glob') opts.globs.push(val);
      else opts[key] = val;
      continue;
    }
    if (arg === '-p' || arg === '-r' || arg === '-l' || arg === '-c') {
      const map = { '-p': 'pattern', '-r': 'rewrite', '-l': 'lang', '-c': 'config' };
      const val = rest[++i];
      if (val === undefined) fail(`Option ${arg} requires a value.`);
      opts[map[arg]] = val;
      continue;
    }
    positional.push(arg);
  }
  return { subcommand, opts, positional };
}

function readPattern(opts) {
  if (opts['pattern-file']) return readFileSync(opts['pattern-file'], 'utf8');
  if (opts.stdin && !opts.pattern) return readFileSync(0, 'utf8');
  return opts.pattern ?? '';
}

function readRewrite(opts) {
  if (opts['rewrite-file']) return readFileSync(opts['rewrite-file'], 'utf8');
  return opts.rewrite;
}

function runAstGrep(bin, args, timeoutMs, allowExitOne = true) {
  try {
    const stdout = execFileSync(bin, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 1;
    const stdout = typeof err?.stdout === 'string' ? err.stdout : '';
    const stderr = typeof err?.stderr === 'string' ? err.stderr : String(err?.message ?? err);
    if (allowExitOne && status === 1) return { status: 1, stdout, stderr };
    fail(stderr.trim() || `ast-grep exited with code ${status}`, status || 1);
  }
}

function parseJsonMatches(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    fail('Failed to parse JSON output from ast-grep.');
  }
}

function formatMatches(matches, limit, maxChars, modeLabel) {
  const files = new Set(matches.map((m) => m.file));
  const shown = matches.slice(0, limit);
  const lines = [
    `${modeLabel}: ${matches.length} match(es) across ${files.size} file(s)` +
      (matches.length > limit ? ` (showing first ${limit})` : ''),
  ];
  for (const m of shown) {
    const startLine = (m.range?.start?.line ?? 0) + 1;
    const startCol = (m.range?.start?.column ?? 0) + 1;
    const ruleTag = m.ruleId ? ` [${m.ruleId}]` : '';
    const snippet = truncateLine(m.text ?? m.lines ?? '', maxChars);
    lines.push(`${m.file}:${startLine}:${startCol}${ruleTag}  ${snippet}`);
    if (typeof m.replacement === 'string') {
      const after = m.replacement === '' ? '(deleted)' : truncateLine(m.replacement, maxChars);
      lines.push(`  -> ${after}`);
    }
  }
  return lines.join('\n') + '\n';
}

function buildGlobArgs(globs) {
  const args = [];
  for (const g of globs ?? []) args.push('--globs', g);
  return args;
}

function main() {
  const { subcommand, opts, positional } = parseArgs(process.argv.slice(2));
  const bin = resolveBinary();
  const limit = Math.max(1, Math.min(500, Number(opts.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT));
  const maxChars = Math.max(
    40,
    Math.min(500, Number(opts['max-chars'] ?? DEFAULT_MAX_CHARS) || DEFAULT_MAX_CHARS),
  );
  const timeoutMs = Math.max(
    1000,
    Math.min(300_000, Number(opts.timeout ?? DEFAULT_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS),
  );
  const targets = positional.length ? positional : ['.'];

  if (subcommand === 'raw') {
    const res = runAstGrep(bin, positional, timeoutMs, true);
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    process.exit(res.status);
  }

  if (subcommand === 'cst') {
    const pattern = readPattern(opts);
    validatePattern(pattern, opts.force);
    const args = ['run', '--pattern', pattern, '--debug-query=cst'];
    if (opts.lang) args.push('--lang', opts.lang);
    const res = runAstGrep(bin, args, timeoutMs, true);
    process.stdout.write(res.stdout || res.stderr);
    process.exit(0);
  }

  if (subcommand === 'test') {
    const args = ['test'];
    if (opts.config) args.push('--config', opts.config);
    if (opts.filter) args.push('--filter', opts.filter);
    const res = runAstGrep(bin, args, timeoutMs, true);
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    process.exit(res.status);
  }

  if (subcommand === 'search') {
    const pattern = readPattern(opts);
    validatePattern(pattern, opts.force);
    const args = ['run', '--pattern', pattern, '--json=compact', ...buildGlobArgs(opts.globs)];
    if (opts.lang) args.push('--lang', opts.lang);
    args.push(...targets);
    const res = runAstGrep(bin, args, timeoutMs, true);
    const matches = parseJsonMatches(res.stdout);
    process.stdout.write(formatMatches(matches, limit, maxChars, 'search'));
    if (matches.length === 0) {
      process.stderr.write(
        'Hint: 0 matches. Verify --lang (use tsx/jsx for JSX files) or inspect AST with `cst`.\n',
      );
    }
    process.exit(0);
  }

  if (subcommand === 'replace' || subcommand === 'delete') {
    const pattern = readPattern(opts);
    validatePattern(pattern, opts.force);
    const rewrite = subcommand === 'delete' ? '' : readRewrite(opts);
    if (rewrite === undefined)
      fail('Missing --rewrite (or --rewrite-file). Use `delete` to remove matches.');
    const baseArgs = [
      'run',
      '--pattern',
      pattern,
      '--rewrite',
      rewrite,
      ...buildGlobArgs(opts.globs),
    ];
    if (opts.lang) baseArgs.push('--lang', opts.lang);

    // Pass 1: always dry-run with --json=compact first (never combine --json and --update-all).
    const preview = runAstGrep(bin, [...baseArgs, '--json=compact', ...targets], timeoutMs, true);
    const matches = parseJsonMatches(preview.stdout);
    const label = opts.apply ? `${subcommand} (applied)` : `${subcommand} (dry-run)`;
    process.stdout.write(formatMatches(matches, limit, maxChars, label));

    if (opts.apply && matches.length > 0) {
      // Pass 2: mutate disk via --update-all without --json.
      runAstGrep(bin, [...baseArgs, '--update-all', ...targets], timeoutMs, false);
    } else if (!opts.apply && matches.length > 0) {
      process.stderr.write(
        `Dry-run only (no files modified). Re-run with --apply to write changes.\n`,
      );
    }
    process.exit(0);
  }

  if (subcommand === 'scan') {
    const baseArgs = ['scan', ...buildGlobArgs(opts.globs)];
    if (opts.config) baseArgs.push('--config', opts.config);
    if (opts.rule) baseArgs.push('--rule', opts.rule);
    if (opts['inline-rules'])
      baseArgs.push('--inline-rules', opts['inline-rules'].replace(/\\n/gu, '\n'));
    const preview = runAstGrep(bin, [...baseArgs, '--json=compact', ...targets], timeoutMs, true);
    const matches = parseJsonMatches(preview.stdout);
    const label = opts.apply ? 'scan (applied)' : 'scan';
    process.stdout.write(formatMatches(matches, limit, maxChars, label));
    if (opts.apply && matches.length > 0) {
      runAstGrep(bin, [...baseArgs, '--update-all', ...targets], timeoutMs, false);
    }
    process.exit(0);
  }

  fail(
    `Unknown subcommand "${subcommand}" (script: ${basename(process.argv[1] ?? 'ast-grep.mjs')}).`,
  );
}

main();
