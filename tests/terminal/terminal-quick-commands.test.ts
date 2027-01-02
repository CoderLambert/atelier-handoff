/**
 * @file 验证终端快捷命令与脚本库的数据契约、三层合并、参数安全转义与脚本执行命令构造。
 * @implementation 覆盖单行命令校验、项目/全局/内置三层覆写与隐藏、参数防注入转义（POSIX/PowerShell/CMD）、以及脚本环境变量传参。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_QUICK_COMMANDS,
  QUICK_COMMAND_PARAM_NAME_PATTERN,
  buildScriptInvocationLine,
  detectShellKindFromName,
  filterQuickCommands,
  mergeQuickCommandLayers,
  mergeQuickCommands,
  renderQuickCommandLine,
  sanitizeQuickCommand,
  sanitizeScriptRelativePath,
  terminalQuickCommandSchema,
  type TerminalQuickCommand,
} from '../../shared/terminal/quick-commands.js';

test('sanitizeQuickCommand accepts single-line commands and rejects unsafe inputs', () => {
  assert.equal(sanitizeQuickCommand('  git status  '), 'git status');
  assert.throws(() => sanitizeQuickCommand(''));
  assert.throws(() => sanitizeQuickCommand('   '));
  assert.throws(() => sanitizeQuickCommand('echo a\necho b'));
  assert.throws(() => sanitizeQuickCommand('echo a\recho b'));
  assert.throws(() => sanitizeQuickCommand('echo a\0b'));
  assert.throws(() => sanitizeQuickCommand('a'.repeat(513)));
});

test('sanitizeScriptRelativePath allows scripts/<slug>.<ext> and rejects traversal or absolute paths', () => {
  assert.equal(sanitizeScriptRelativePath('scripts/restart-dev.sh'), 'scripts/restart-dev.sh');
  assert.equal(sanitizeScriptRelativePath('seed_db.py'), 'scripts/seed_db.py');
  assert.throws(() => sanitizeScriptRelativePath('../escape.sh'));
  assert.throws(() => sanitizeScriptRelativePath('/etc/passwd'));
  assert.throws(() => sanitizeScriptRelativePath('scripts/sub/../../evil.sh'));
  assert.throws(() => sanitizeScriptRelativePath('scripts/bad name.sh'));
  assert.throws(() => sanitizeScriptRelativePath('scripts/noext'));
});

test('mergeQuickCommands puts custom commands first and deduplicates by id', () => {
  const custom: TerminalQuickCommand[] = [
    {
      id: 'builtin:git-status',
      label: 'Status Short',
      kind: 'command',
      command: 'git status -sb',
      scope: 'global',
    },
    {
      id: 'global:1',
      label: 'Dev Server',
      kind: 'command',
      command: 'npm run dev',
      scope: 'global',
    },
  ];
  const merged = mergeQuickCommands(DEFAULT_QUICK_COMMANDS, custom);
  assert.equal(merged[0]?.id, 'builtin:git-status');
  assert.equal(merged[0]?.command, 'git status -sb');
  assert.equal(merged[1]?.id, 'global:1');
  assert.equal(merged.filter((item) => item.id === 'builtin:git-status').length, 1);
  assert.equal(merged.length, DEFAULT_QUICK_COMMANDS.length + 1);
});

test('mergeQuickCommandLayers enforces project > global > builtin precedence and hidden builtins', () => {
  const project: TerminalQuickCommand[] = [
    {
      id: 'project:dev',
      label: 'Restart Dev',
      description: 'Restart local dev server',
      scope: 'project',
      kind: 'script',
      interpreter: 'bash',
      scriptPath: 'scripts/restart-dev.sh',
      defaultMode: 'new-tab',
      aiCallable: true,
      confirmBeforeRun: true,
    },
    {
      id: 'builtin:git-status',
      label: 'Project Status',
      scope: 'project',
      kind: 'command',
      command: 'git status -sb',
    },
  ];
  const global: TerminalQuickCommand[] = [
    {
      id: 'builtin:btop',
      label: 'btop',
      scope: 'global',
      kind: 'command',
      command: 'btop',
      hidden: true,
    },
    {
      id: 'builtin:git-status',
      label: 'Global Status',
      scope: 'global',
      kind: 'command',
      command: 'git status --short',
    },
  ];
  const merged = mergeQuickCommandLayers({
    project,
    global,
    builtins: DEFAULT_QUICK_COMMANDS,
  });
  assert.equal(merged.find((item) => item.id === 'builtin:git-status')?.label, 'Project Status');
  assert.equal(merged.find((item) => item.id === 'builtin:btop')?.hidden, true);
  assert.equal(merged.filter((item) => !item.hidden && item.id === 'builtin:btop').length, 0);
  assert.equal(merged[0]?.id, 'project:dev');
});

test('filterQuickCommands matches label, description, command, scriptPath, and scope', () => {
  const all: TerminalQuickCommand[] = [
    ...DEFAULT_QUICK_COMMANDS,
    {
      id: 'project:seed',
      label: 'Reset DB',
      description: 'Seed sqlite fixtures',
      scope: 'project',
      kind: 'script',
      interpreter: 'python3',
      scriptPath: 'scripts/seed-db.py',
    },
  ];
  assert.equal(filterQuickCommands(all, '').length, all.length);
  assert.deepEqual(
    filterQuickCommands(all, 'LAZY').map((item) => item.id),
    ['builtin:lazygit'],
  );
  assert.deepEqual(
    filterQuickCommands(all, 'sqlite').map((item) => item.id),
    ['project:seed'],
  );
  assert.deepEqual(
    filterQuickCommands(all, 'seed-db.py').map((item) => item.id),
    ['project:seed'],
  );
  assert.deepEqual(
    filterQuickCommands(all, '', 'project').map((item) => item.id),
    ['project:seed'],
  );
  assert.equal(filterQuickCommands(all, 'nonexistent-cmd').length, 0);
});

test('terminalQuickCommandSchema rejects multiline command payloads and invalid param names', () => {
  assert.equal(
    terminalQuickCommandSchema.safeParse({
      id: 'global:bad',
      label: 'Bad',
      kind: 'command',
      command: 'echo hi\nrm -rf /',
      scope: 'global',
    }).success,
    false,
  );
  assert.equal(
    terminalQuickCommandSchema.safeParse({
      id: 'global:bad-param',
      label: 'Bad Param',
      kind: 'command',
      command: 'echo {{1BAD}}',
      scope: 'global',
      params: [{ name: '1BAD', label: 'Bad' }],
    }).success,
    false,
  );
  assert.equal(
    terminalQuickCommandSchema.safeParse({
      id: 'project:script-ok',
      label: 'Seed',
      scope: 'project',
      kind: 'script',
      interpreter: 'bash',
      scriptPath: 'scripts/seed.sh',
      params: [{ name: 'PORT', label: 'Port', default: '4312', required: true }],
    }).success,
    true,
  );
});

test('renderQuickCommandLine safely escapes shell metacharacters and rejects newline/NUL injection', () => {
  const params = [{ name: 'MSG', label: 'Message', required: true }];
  // Safe simple value stays clean
  assert.equal(
    renderQuickCommandLine('git commit -m {{MSG}}', params, { MSG: 'fix-bug' }, 'posix'),
    'git commit -m fix-bug',
  );
  // Value with spaces / command substitution gets single-quoted on POSIX
  assert.equal(
    renderQuickCommandLine(
      'git commit -m {{MSG}}',
      params,
      { MSG: "hello $(rm -rf /) 'quoted'" },
      'posix',
    ),
    "git commit -m 'hello $(rm -rf /) '\\''quoted'\\'''",
  );
  // Rejects newline or NUL injection
  assert.throws(() =>
    renderQuickCommandLine('echo {{MSG}}', params, { MSG: 'ok\nrm -rf /' }, 'posix'),
  );
  assert.throws(() => renderQuickCommandLine('echo {{MSG}}', params, { MSG: 'ok\0bad' }, 'posix'));
  // Rejects missing required param
  assert.throws(() => renderQuickCommandLine('echo {{MSG}}', params, {}, 'posix'));
});

test('buildScriptInvocationLine injects CMD_PARAM_* env vars and adapts quoting per shellKind', () => {
  const posix = buildScriptInvocationLine({
    interpreter: 'bash',
    absoluteScriptPath: "/tmp/my project/.atelier/commands/scripts/restart's.sh",
    params: { PORT: '4312', MSG: 'hello world' },
    shellKind: 'posix',
  });
  assert.equal(
    posix,
    "CMD_PARAM_PORT='4312' CMD_PARAM_MSG='hello world' bash '/tmp/my project/.atelier/commands/scripts/restart'\\''s.sh'",
  );

  const ps = buildScriptInvocationLine({
    interpreter: 'python3',
    absoluteScriptPath: 'C:\\repo\\.atelier\\commands\\scripts\\seed.py',
    params: { PROFILE: 'full' },
    shellKind: 'powershell',
  });
  assert.equal(
    ps,
    "$env:CMD_PARAM_PROFILE='full'; python3 'C:\\repo\\.atelier\\commands\\scripts\\seed.py'",
  );
});

test('cmd.exe shell quoting rejects command injection metacharacters and env expansion', () => {
  const params = [{ name: 'MSG', label: 'Message', required: true }];
  assert.equal(
    renderQuickCommandLine('echo {{MSG}}', params, { MSG: 'hello world' }, 'cmd'),
    'echo "hello world"',
  );
  for (const unsafe of ['a" & calc', 'a%PATH%', 'a!SECRET!', 'a|whoami', 'a^calc', 'a>out.txt']) {
    assert.throws(
      () => renderQuickCommandLine('echo {{MSG}}', params, { MSG: unsafe }, 'cmd'),
      /Unsafe character/,
    );
    assert.throws(
      () =>
        buildScriptInvocationLine({
          interpreter: 'node',
          absoluteScriptPath: 'C:\\repo\\.atelier\\commands\\scripts\\run.mjs',
          params: { MSG: unsafe },
          shellKind: 'cmd',
        }),
      /Unsafe character/,
    );
  }
  assert.throws(
    () =>
      buildScriptInvocationLine({
        interpreter: 'node',
        absoluteScriptPath: 'C:\\repo\\bad"path\\run.mjs',
        shellKind: 'cmd',
      }),
    /Unsafe character/,
  );
});

test('detectShellKindFromName and QUICK_COMMAND_PARAM_NAME_PATTERN match expected formats', () => {
  assert.equal(detectShellKindFromName('pwsh.exe'), 'powershell');
  assert.equal(detectShellKindFromName('Windows PowerShell'), 'powershell');
  assert.equal(detectShellKindFromName('cmd.exe'), 'cmd');
  assert.equal(detectShellKindFromName('zsh'), 'posix');
  assert.equal(detectShellKindFromName(undefined), 'posix');
  assert.equal(QUICK_COMMAND_PARAM_NAME_PATTERN.test('_ENV_1'), true);
  assert.equal(QUICK_COMMAND_PARAM_NAME_PATTERN.test('1BAD'), false);
});

test('renderQuickCommandLine prevents cross-parameter secondary placeholder expansion and replace special patterns', () => {
  const params = [
    { name: 'FIRST', label: 'First', required: true },
    { name: 'SECOND', label: 'Second', required: true },
  ];
  assert.equal(
    renderQuickCommandLine(
      'echo {{FIRST}} {{SECOND}} {{UNKNOWN}}',
      params,
      { FIRST: '{{SECOND}}', SECOND: 'evil; rm -rf /' },
      'posix',
    ),
    "echo '{{SECOND}}' 'evil; rm -rf /' {{UNKNOWN}}",
  );
  assert.equal(
    renderQuickCommandLine(
      'echo {{FIRST}}',
      [{ name: 'FIRST', label: 'First', required: true }],
      { FIRST: "foo $& $' $$ bar" },
      'posix',
    ),
    "echo 'foo $& $'\\'' $$ bar'",
  );
});
