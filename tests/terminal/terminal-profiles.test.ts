/**
 * @file 验证本地终端 profile 探测、复用器环境隔离与按 profile 创建终端。
 * @implementation 覆盖 HERDR/TMUX/ZELLIJ/STY 环境清洗、POSIX/Windows profile 探测、白名单解析以及 TerminalManager profileId 透传。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  resolvePreferredTerminalProfileId,
  terminalProfileSchema,
} from '../../shared/terminal/profiles.js';
import { terminalCapabilitiesSchema, terminalCreateRequestSchema } from '../../shared/terminal.js';
import { terminalEnvironment } from '../../server/modules/terminal/process.js';
import {
  detectTerminalProfiles,
  resolveProfileSpawnArgs,
  resolveTerminalProfile,
  toPublicTerminalProfile,
  type DetectedTerminalProfile,
} from '../../server/modules/terminal/profiles.js';
import { TerminalManager } from '../../server/modules/terminal/manager.js';
import { terminalFixture } from '../fixtures/terminal-fixture.js';
import { processDoubleProvider } from '../fixtures/terminal-process-double.js';

test('terminalEnvironment strips host multiplexer nesting variables while preserving atelier terminal identity', () => {
  const env = terminalEnvironment(
    {
      PATH: '/opt/homebrew/bin:/usr/bin:/bin',
      HOME: '/Users/dev',
      USER: 'dev',
      HERDR: '1',
      HERDR_SESSION: 'main',
      HERDR_PANE: '%3',
      TMUX: '/tmp/tmux-501/default,1234,0',
      TMUX_PANE: '%1',
      TMUX_PLUGIN_MANAGER_PATH: '/Users/dev/.tmux/plugins',
      ZELLIJ: '0',
      ZELLIJ_SESSION_NAME: 'work',
      STY: '1234.pts-0.host',
      TERM_PROGRAM: 'iTerm.app',
      TERM_PROGRAM_VERSION: '3.5.0',
    },
    undefined,
    'darwin',
  );

  assert.equal(env.HERDR, undefined);
  assert.equal(env.HERDR_SESSION, undefined);
  assert.equal(env.HERDR_PANE, undefined);
  assert.equal(env.TMUX, undefined);
  assert.equal(env.TMUX_PANE, undefined);
  assert.equal(env.TMUX_PLUGIN_MANAGER_PATH, undefined);
  assert.equal(env.ZELLIJ, undefined);
  assert.equal(env.ZELLIJ_SESSION_NAME, undefined);
  assert.equal(env.STY, undefined);
  assert.equal(env.TERM_PROGRAM_VERSION, undefined);

  assert.equal(env.PATH, '/opt/homebrew/bin:/usr/bin:/bin');
  assert.equal(env.HOME, '/Users/dev');
  assert.equal(env.USER, 'dev');
  assert.equal(env.TERM, 'xterm-256color');
  assert.equal(env.COLORTERM, 'truecolor');
  assert.equal(env.TERM_PROGRAM, 'atelier');
});

test('detectTerminalProfiles discovers POSIX shells and local multiplexers with default shell first', () => {
  const available = new Set([
    '/bin/zsh',
    '/bin/bash',
    '/opt/homebrew/bin/fish',
    '/opt/homebrew/bin/herdr',
    '/opt/homebrew/bin/tmux',
    '/Users/dev/.cargo/bin/zellij',
  ]);

  const profiles = detectTerminalProfiles({
    platform: 'darwin',
    env: {
      HOME: '/Users/dev',
      SHELL: '/bin/zsh',
      PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
    },
    loginShell: '/bin/zsh',
    exists: (candidate) => available.has(candidate),
  });

  assert.deepEqual(
    profiles.map((item) => ({
      id: item.id,
      kind: item.kind,
      isDefault: item.isDefault,
      executable: item.executable,
      args: item.args,
    })),
    [
      { id: 'zsh', kind: 'shell', isDefault: true, executable: '/bin/zsh', args: ['-l'] },
      { id: 'bash', kind: 'shell', isDefault: false, executable: '/bin/bash', args: ['-l'] },
      {
        id: 'fish',
        kind: 'shell',
        isDefault: false,
        executable: '/opt/homebrew/bin/fish',
        args: ['-l'],
      },
      {
        id: 'herdr',
        kind: 'multiplexer',
        isDefault: false,
        executable: '/opt/homebrew/bin/herdr',
        args: [],
      },
      {
        id: 'tmux',
        kind: 'multiplexer',
        isDefault: false,
        executable: '/opt/homebrew/bin/tmux',
        args: [],
      },
      {
        id: 'zellij',
        kind: 'multiplexer',
        isDefault: false,
        executable: '/Users/dev/.cargo/bin/zellij',
        args: [],
      },
    ],
  );
});

test('detectTerminalProfiles discovers Windows shells and marks default shell first', () => {
  const available = new Set([
    'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Windows\\System32\\cmd.exe',
  ]);

  const profiles = detectTerminalProfiles({
    platform: 'win32',
    env: {
      ProgramFiles: 'C:\\Program Files',
      SystemRoot: 'C:\\Windows',
      COMSPEC: 'C:\\Windows\\System32\\cmd.exe',
    },
    exists: (candidate) => available.has(candidate),
  });

  assert.deepEqual(
    profiles.map((item) => ({ id: item.id, isDefault: item.isDefault, kind: item.kind })),
    [
      { id: 'pwsh', isDefault: true, kind: 'shell' },
      { id: 'powershell', isDefault: false, kind: 'shell' },
      { id: 'git-bash', isDefault: false, kind: 'shell' },
      { id: 'cmd', isDefault: false, kind: 'shell' },
    ],
  );
});

test('resolveTerminalProfile resolves allowlisted ids and rejects unknown or unsafe ids', () => {
  const profiles: readonly DetectedTerminalProfile[] = [
    {
      id: 'zsh',
      label: 'zsh',
      shellName: 'zsh',
      kind: 'shell',
      isDefault: true,
      executable: '/bin/zsh',
      args: ['-l'],
    },
    {
      id: 'herdr',
      label: 'herdr',
      shellName: 'herdr',
      kind: 'multiplexer',
      isDefault: false,
      executable: '/opt/homebrew/bin/herdr',
      args: [],
    },
  ];

  assert.equal(resolveTerminalProfile(profiles, undefined), undefined);
  assert.equal(resolveTerminalProfile(profiles, 'herdr')?.executable, '/opt/homebrew/bin/herdr');

  assert.throws(() => resolveTerminalProfile(profiles, 'unknown-shell'), {
    code: 'TERMINAL_PROFILE_NOT_FOUND',
    status: 400,
  });
  assert.throws(() => resolveTerminalProfile(profiles, '../bin/sh'), {
    code: 'TERMINAL_PROFILE_NOT_FOUND',
    status: 400,
  });

  const pub = toPublicTerminalProfile(profiles[1]!);
  assert.deepEqual(terminalProfileSchema.parse(pub), {
    id: 'herdr',
    label: 'herdr',
    shellName: 'herdr',
    kind: 'multiplexer',
    isDefault: false,
  });
  assert.equal('executable' in pub, false);
});

test('resolvePreferredTerminalProfileId respects valid saved default and falls back cleanly', () => {
  const profiles = [
    { id: 'zsh', label: 'zsh', shellName: 'zsh', kind: 'shell' as const, isDefault: true },
    {
      id: 'herdr',
      label: 'herdr',
      shellName: 'herdr',
      kind: 'multiplexer' as const,
      isDefault: false,
    },
    {
      id: 'tmux',
      label: 'tmux',
      shellName: 'tmux',
      kind: 'multiplexer' as const,
      isDefault: false,
    },
  ];

  assert.equal(resolvePreferredTerminalProfileId(profiles, 'herdr'), 'herdr');
  assert.equal(resolvePreferredTerminalProfileId(profiles, 'missing-profile'), 'zsh');
  assert.equal(resolvePreferredTerminalProfileId(profiles, null), 'zsh');
  assert.equal(resolvePreferredTerminalProfileId([], 'herdr'), undefined);
});

test('TerminalManager exposes detected profiles in capabilities and spawns selected profileId', async () => {
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const preparedOverrides: Array<{ shell: string; args?: readonly string[] } | undefined> = [];
  const provider = {
    shellName: fake.provider.shellName,
    prepare: (override?: { shell: string; args?: readonly string[] }) => {
      preparedOverrides.push(override);
      return fake.provider.prepare();
    },
  };
  const profiles: readonly DetectedTerminalProfile[] = [
    {
      id: 'zsh',
      label: 'zsh',
      shellName: 'zsh',
      kind: 'shell',
      isDefault: true,
      executable: '/bin/zsh',
      args: ['-l'],
    },
    {
      id: 'herdr',
      label: 'herdr',
      shellName: 'herdr',
      kind: 'multiplexer',
      isDefault: false,
      executable: '/opt/homebrew/bin/herdr',
      args: [],
    },
  ];
  const manager = new TerminalManager({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: provider,
    profiles,
  });

  try {
    const caps = terminalCapabilitiesSchema.parse(manager.capabilities());
    assert.deepEqual(caps.profiles, [
      { id: 'zsh', label: 'zsh', shellName: 'zsh', kind: 'shell', isDefault: true },
      { id: 'herdr', label: 'herdr', shellName: 'herdr', kind: 'multiplexer', isDefault: false },
    ]);

    const parsedRequest = terminalCreateRequestSchema.parse({
      runtimeId: caps.runtimeId,
      terminalId: randomUUID(),
      expectedWorkspaceId: null,
      profileId: 'herdr',
      cols: 80,
      rows: 24,
    });
    const created = await manager.create(f.session.id, parsedRequest);
    assert.equal(created.terminal.shellName, 'herdr');
    const expectedShortId = parsedRequest.terminalId.replace(/[^a-zA-Z0-9]/gu, '').slice(0, 8);
    assert.deepEqual(preparedOverrides, [
      { shell: '/opt/homebrew/bin/herdr', args: ['--session', `atelier-${expectedShortId}`] },
    ]);

    await assert.rejects(
      manager.create(f.session.id, {
        runtimeId: caps.runtimeId,
        terminalId: randomUUID(),
        expectedWorkspaceId: null,
        profileId: 'nonexistent',
        cols: 80,
        rows: 24,
      }),
      { code: 'TERMINAL_PROFILE_NOT_FOUND' },
    );
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});

test('resolveProfileSpawnArgs always isolates every herdr pane with an explicit atelier-<shortId> --session', () => {
  const herdrProfile: DetectedTerminalProfile = {
    id: 'herdr',
    label: 'herdr',
    shellName: 'herdr',
    kind: 'multiplexer',
    isDefault: false,
    executable: '/usr/local/bin/herdr',
    args: [],
  };
  assert.deepEqual(
    resolveProfileSpawnArgs(herdrProfile, {
      terminalId: '12345678-aaaa-4bbb-8ccc-111111111111',
      activeCountForProfile: 0,
    }),
    ['--session', 'atelier-12345678'],
  );
  assert.deepEqual(
    resolveProfileSpawnArgs(herdrProfile, {
      terminalId: '12345678-aaaa-4bbb-8ccc-111111111111',
      activeCountForProfile: 1,
    }),
    ['--session', 'atelier-12345678'],
  );

  const zshProfile: DetectedTerminalProfile = {
    id: 'zsh',
    label: 'zsh',
    shellName: 'zsh',
    kind: 'shell',
    isDefault: true,
    executable: '/bin/zsh',
    args: ['-l'],
  };
  assert.deepEqual(
    resolveProfileSpawnArgs(zshProfile, {
      terminalId: '12345678-aaaa-4bbb-8ccc-111111111111',
      activeCountForProfile: 2,
    }),
    ['-l'],
  );
});
