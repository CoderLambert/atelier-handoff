/**
 * @file 验证 Phase 1 共享终端只读观测子系统：OSC 语义跟踪、双语光标行密码检测、双坐标系空行折叠、定时指纹静默、插件门禁与 6KB 摘要保护。
 * @implementation 按 ADR 2026-12-24 逐项验证跨 chunk OSC 133/633/7、cursorX 钳制、nvim 61 行折叠、折叠前 pattern 匹配、alternate waitForIdle 降级、ConPTY 空帧去抖、双语 sudo 检测、atelier.terminal 停用拦截与 output-context 结构化摘要。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { TerminalOscTracker } from '../../server/modules/terminal/agent/osc-tracker.js';
import {
  isInteractiveInputPrompt,
  isSensitivePasswordPrompt,
} from '../../server/modules/terminal/agent/prompt-detector.js';
import { TerminalScreen } from '../../server/modules/terminal/screen.js';
import { TerminalManager } from '../../server/modules/terminal/manager.js';
import { registerTerminalTools } from '../../server/modules/runs/mcp-tools/terminal-tools.js';
import type { ToolRegistration } from '../../server/modules/runs/mcp-tools/types.js';
import { customOutputSummary } from '../../server/infra/tools/output-context.js';
import { terminalFixture } from '../fixtures/terminal-fixture.js';
import { processDoubleProvider, TerminalSink } from '../fixtures/terminal-process-double.js';

test('TerminalOscTracker parses OSC 133/633 command phases, exit codes, OSC 633 Cwd escaping, and OSC 7 host isolation', () => {
  const tracker = new TerminalOscTracker({ localHostname: 'devbox', platform: 'linux' });

  tracker.handleOsc(133, 'A');
  assert.equal(tracker.snapshot().integrationActive, true);
  assert.equal(tracker.snapshot().phase, 'prompt');

  tracker.handleOsc(133, 'C');
  assert.equal(tracker.snapshot().phase, 'executing');

  tracker.handleOsc(133, 'D;42');
  assert.equal(tracker.snapshot().phase, 'prompt');
  assert.equal(tracker.snapshot().lastExitCode, 42);

  // OSC 633 P;Cwd uses VS Code escaping (not decodeURIComponent, so literal % must not throw)
  tracker.handleOsc(633, 'P;Cwd=/tmp/100%work\\x3bdir');
  assert.equal(tracker.snapshot().liveCwd, '/tmp/100%work;dir');
  assert.equal(tracker.snapshot().remoteHost, null);

  // OSC 7 local host updates liveCwd
  tracker.handleOsc(7, 'file://devbox/home/dev/my%20repo');
  assert.equal(tracker.snapshot().liveCwd, '/home/dev/my repo');
  assert.equal(tracker.snapshot().remoteHost, null);

  // OSC 7 remote SSH host records remoteHost without overwriting local liveCwd
  tracker.handleOsc(7, 'file://prod-server/var/log/app');
  assert.equal(tracker.snapshot().remoteHost, 'prod-server');
  assert.equal(tracker.snapshot().liveCwd, '/home/dev/my repo');

  // Windows OSC 7 file:///C:/Users/... restores drive path
  const winTracker = new TerminalOscTracker({ localHostname: 'winbox', platform: 'win32' });
  winTracker.handleOsc(7, 'file:///C:/Users/dev/project%20one');
  assert.equal(winTracker.snapshot().liveCwd, 'C:\\Users\\dev\\project one');
  assert.equal(winTracker.snapshot().remoteHost, null);
});

test('isSensitivePasswordPrompt checks cursor-line prefix with bilingual patterns and avoids false positives', () => {
  // Bilingual sudo / ssh / su prompts
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: '[sudo] password for lambert: ',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: '[sudo] lambert 的密码：',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: "root@prod.example.com's password: ",
      bufferType: 'normal',
      commandPhase: 'unknown',
    }),
    true,
  );
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: '密码：',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );

  // Excluded when back at shell prompt or in alternate-screen TUI code editor
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: 'Password:',
      bufferType: 'normal',
      commandPhase: 'prompt',
    }),
    false,
  );
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: '  Password:',
      bufferType: 'alternate',
      commandPhase: 'executing',
    }),
    false,
  );
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: 'console.log("Password: ok")',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    false,
  );
});

test('TerminalScreen handles cross-chunk OSC, cursorX pending-wrap clamp, modes, and dual-coordinate blank folding', async () => {
  const screen = new TerminalScreen(10, 6);
  try {
    // Pending wrap: writing 10 chars into a 10-col terminal puts cursorX === 10; 1-based col must clamp to 10
    await screen.write('0123456789');
    assert.deepEqual(screen.cursorPosition(), { row: 1, col: 10 });

    // Modes: enable bracketed paste + DECCKM application cursor keys
    await screen.write('\x1b[?2004h\x1b[?1h');
    assert.deepEqual(screen.readModes(), {
      bracketedPasteMode: true,
      applicationCursorKeysMode: true,
    });

    // Cross-chunk OSC 133 & 633 via native parser.registerOscHandler
    await screen.write('\x1b]133;');
    await screen.write('D;0\x07');
    await screen.write('\x1b]633;P;Cwd=/work');
    await screen.write('/repo\x1b\\');
    assert.equal(screen.oscState().integrationActive, true);
    assert.equal(screen.oscState().phase, 'prompt');
    assert.equal(screen.oscState().lastExitCode, 0);
    assert.equal(screen.oscState().liveCwd, '/work/repo');

    // Normal tail folding uses (N blank lines), never [rows X..Y blank]
    await screen.write('\r\nA\r\n\r\n\r\n\r\n\r\nB\r\n');
    const tail = screen.readSnapshot({ view: 'tail', maxLines: 50 });
    assert.equal(tail.bufferType, 'normal');
    assert.ok(tail.text.includes('... (4 blank lines) ...'));
    assert.equal(tail.text.includes('[rows'), false);
    assert.equal(tail.rawText.includes('blank lines'), false);
    assert.equal(tail.collapsedBlankLines, 4);

    // Alternate TUI viewport folding uses 1-based [rows X..Y blank] preserving top & middle physical row alignment
    await screen.write('\x1b[?1049h\x1b[1;1Hhello\x1b[6;1HNORMAL');
    const tui = screen.readSnapshot({ view: 'viewport' });
    assert.equal(tui.bufferType, 'alternate');
    assert.equal(tui.text, 'hello\n... [rows 2..5 blank] ...\nNORMAL');
    assert.equal(tui.cursor.row, 6);
    assert.equal(tui.collapsedBlankLines, 4);
    assert.equal(tui.rawText.includes('[rows'), false);
  } finally {
    screen.dispose();
  }
});

test('TerminalManager listForAgent and snapshot handle pre-fold pattern, alternate waitForIdle fallback, initial quietTimer, and ConPTY flicker debounce', async () => {
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const manager = new TerminalManager({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: fake.provider,
  });

  try {
    const runtimeId = manager.capabilities().runtimeId;
    const terminalId = randomUUID();
    await manager.create(f.session.id, {
      runtimeId,
      terminalId,
      expectedWorkspaceId: null,
      cols: 80,
      rows: 10,
    });
    const sink = new TerminalSink();
    const attachment = manager.attach(f.session.id, terminalId, sink);
    const snapFrame = await sink.frame('snapshot');
    attachment.receive({
      type: 'ready',
      attachmentId: attachment.attachmentId,
      seq: snapFrame.seq,
    });
    await sink.frame('readyAccepted');

    const proc = fake.processes[0];
    assert.ok(proc);
    proc.output('\x1b]133;C\x07line1\r\n\r\n\r\n\r\n\r\nline2\r\n');
    await sink.frame('output');

    // listForAgent exposes enriched agent metadata without mutating HTTP list()
    const agentList = manager.listForAgent(f.session.id);
    assert.equal(agentList.length, 1);
    assert.equal(agentList[0]?.commandPhase, 'executing');
    assert.equal(agentList[0]?.bufferType, 'normal');

    // Pattern matching runs BEFORE folding: searching "blank" must NOT false-positive on "... (4 blank lines) ..."
    const noFalsePositive = await manager.snapshot(f.session.id, terminalId, {
      pattern: 'blank',
      timeoutMs: 120,
    });
    assert.equal(noFalsePositive.matched, false);
    assert.equal(noFalsePositive.reason, 'timeout');

    // settleMs > 0 starts quietTimer immediately even when NO new output arrives
    const startQuiet = Date.now();
    const settled = await manager.snapshot(f.session.id, terminalId, {
      settleMs: 120,
      timeoutMs: 2000,
    });
    assert.equal(settled.reason, 'quiet');
    assert.ok(Date.now() - startQuiet < 1000);

    // Pure control sequence flicker (cursor hide/show) does not reset settleMs infinitely
    const flickerTimer = setInterval(() => {
      proc.output('\x1b[?25l\x1b[?25h');
    }, 30);
    try {
      const debounced = await manager.snapshot(f.session.id, terminalId, {
        settleMs: 150,
        timeoutMs: 1500,
      });
      assert.equal(debounced.reason, 'quiet');
    } finally {
      clearInterval(flickerTimer);
    }

    // Alternate buffer forces waitForIdle to fall back to settleMs instead of hanging on OSC 133;C
    proc.output('\x1b[?1049h\x1b[1;1Hnvim content\x1b[10;1HNORMAL');
    const altIdle = await manager.snapshot(f.session.id, terminalId, {
      waitForIdle: true,
      settleMs: 120,
      timeoutMs: 2000,
    });
    assert.equal(altIdle.bufferType, 'alternate');
    assert.equal(altIdle.reason, 'quiet');

    // Exit alternate buffer & emit OSC 133;D;0 -> waitForIdle returns 'idle' immediately
    proc.output('\x1b[?1049l\x1b]133;D;0\x07');
    const normalIdle = await manager.snapshot(f.session.id, terminalId, {
      waitForIdle: true,
      timeoutMs: 1000,
    });
    assert.equal(normalIdle.reason, 'idle');
    assert.equal(normalIdle.lastExitCode, 0);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});

test('registerTerminalTools enforces atelier.terminal plugin gate and consolidates to terminal_list + terminal_snapshot', async () => {
  const makeReg = () => {
    const registered = new Map<
      string,
      {
        handler: (args: Record<string, unknown>) => Promise<unknown>;
        extras?: { annotations?: Record<string, unknown> };
      }
    >();
    const registration: ToolRegistration = {
      custom: ((name, _description, _schema, handler, extras) => {
        registered.set(name, {
          handler: handler as (args: Record<string, unknown>) => Promise<unknown>,
          extras: extras as { annotations?: Record<string, unknown> } | undefined,
        });
        return { name } as unknown as ToolRegistration['mcpTools'][number];
      }) as ToolRegistration['custom'],
      path: z.string(),
      reason: z.string(),
      mcpTools: [],
    };
    return { registered, registration };
  };

  const sessionId = randomUUID();
  const projectId = randomUUID();
  const terminalId = randomUUID();
  let pluginEnabled = false;
  const ac = new AbortController();

  const stubTerminals = {
    listForAgent: () => [
      {
        terminalId,
        shellName: 'zsh',
        state: 'running' as const,
        cols: 120,
        rows: 30,
        initialCwd: '/repo',
        liveCwd: '/repo',
        remoteHost: null,
        bufferType: 'normal' as const,
        commandPhase: 'prompt' as const,
        lastExitCode: 0,
        exitCode: null,
        awaitingPasswordPrompt: false,
        createdAt: new Date().toISOString(),
      },
    ],
    snapshot: async () => ({
      terminalId,
      shellName: 'zsh',
      state: 'running' as const,
      reason: 'immediate' as const,
      matched: false,
      screenHash: '000000000000',
      bufferType: 'normal' as const,
      cols: 120,
      rows: 30,
      cursor: { row: 2, col: 1 },
      liveCwd: '/repo',
      remoteHost: null,
      commandPhase: 'prompt' as const,
      lastExitCode: 0,
      exitCode: null,
      awaitingPasswordPrompt: false,
      totalLines: 2,
      returnedLines: 2,
      collapsedBlankLines: 0,
      truncated: false,
      text: 'ANTHROPIC_API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789\nready',
    }),
    sendInput: async () => {
      throw new Error('not used');
    },
  };

  // When plugin disabled at registration time, zero tools registered
  const regDisabled = makeReg();
  registerTerminalTools(
    {
      run: { sessionId } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      allowed: () => true,
      isPluginEnabled: () => pluginEnabled,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regDisabled.registration,
  );
  assert.equal(regDisabled.registered.size, 0);

  // When plugin enabled at registration time, registers ONLY terminal_list + terminal_snapshot
  pluginEnabled = true;
  const regEnabled = makeReg();
  registerTerminalTools(
    {
      run: { sessionId } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      allowed: () => true,
      isPluginEnabled: () => pluginEnabled,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regEnabled.registration,
  );
  assert.deepEqual([...regEnabled.registered.keys()].sort(), [
    'terminal_list',
    'terminal_snapshot',
    'terminal_wait_any',
  ]);

  const snap = (await regEnabled.registered.get('terminal_snapshot')!.handler({})) as {
    text: string;
  };
  assert.equal(snap.text.includes('sk-ant-api03-'), false);
  assert.ok(snap.text.includes('ready'));

  // Disabling plugin mid-run blocks execution with 403 PLUGIN_DISABLED
  pluginEnabled = false;
  await assert.rejects(regEnabled.registered.get('terminal_list')!.handler({}), {
    code: 'PLUGIN_DISABLED',
    status: 403,
  });
});

test('customOutputSummary preserves structured JSON metadata for oversized terminal_snapshot receipts', () => {
  const bigText = Array.from({ length: 200 }, (_, i) => `log line ${i}: ${'x'.repeat(40)}`).join(
    '\n',
  );
  const receipt = {
    terminalId: randomUUID(),
    shellName: 'zsh',
    state: 'running',
    reason: 'immediate',
    matched: false,
    screenHash: '000000000000',
    bufferType: 'normal',
    cols: 120,
    rows: 40,
    cursor: { row: 40, col: 1 },
    liveCwd: '/repo',
    remoteHost: null,
    commandPhase: 'executing',
    lastExitCode: null,
    exitCode: null,
    awaitingPasswordPrompt: false,
    totalLines: 200,
    returnedLines: 200,
    collapsedBlankLines: 0,
    truncated: false,
    text: bigText,
  };
  const raw = JSON.stringify(receipt);
  assert.ok(raw.length > 6000);

  const summary = customOutputSummary('mcp__atelier__terminal_snapshot', 'call-123', receipt, raw);
  assert.ok(summary);
  const parsed = JSON.parse(summary) as Record<string, unknown>;
  assert.equal(parsed.terminalId, receipt.terminalId);
  assert.equal(parsed.reason, 'immediate');
  assert.deepEqual(parsed.cursor, { row: 40, col: 1 });
  assert.equal(parsed.commandPhase, 'executing');
  assert.equal(parsed.truncated, true);
  assert.equal(typeof parsed.readOutputHint, 'string');
  assert.ok(String(parsed.text).length < bigText.length);
  assert.ok(String(parsed.text).includes('log line 199'));
});

test('viewport maxLines < rows preserves physical 1-based row numbers in blank-line placeholders', async () => {
  const screen = new TerminalScreen(40, 12);
  await screen.write('\x1b[?1049h\x1b[1;1Hheader\x1b[7;1Hmid\x1b[12;1Hfooter');
  // Slicing last 6 rows covers physical rows 7..12: row 7='mid', rows 8..11 blank, row 12='footer'
  const snap = screen.readSnapshot({ view: 'viewport', maxLines: 6 });
  assert.equal(snap.truncated, true);
  assert.equal(snap.totalLines, 12);
  assert.equal(snap.returnedLines, 6);
  try {
    assert.ok(snap.text.includes('... [rows 8..11 blank] ...'), `got: ${snap.text}`);
  } finally {
    screen.dispose();
  }
});

test('waitForIdle pure OSC mode converges early on awaiting_password, mid-wait alternate TUI debounce, exit, invalid regex, and AbortSignal', async () => {
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const manager = new TerminalManager({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: fake.provider,
  });

  try {
    const runtimeId = manager.capabilities().runtimeId;
    const terminalId = randomUUID();
    await manager.create(f.session.id, {
      runtimeId,
      terminalId,
      expectedWorkspaceId: null,
      cols: 80,
      rows: 10,
    });
    const sink = new TerminalSink();
    const attachment = manager.attach(f.session.id, terminalId, sink);
    const snapFrame = await sink.frame('snapshot');
    attachment.receive({
      type: 'ready',
      attachmentId: attachment.attachmentId,
      seq: snapFrame.seq,
    });
    await sink.frame('readyAccepted');

    const proc = fake.processes[0];
    assert.ok(proc);
    proc.output('\x1b]133;C\x07running sudo...');
    await sink.frame('output');

    // 1. Invalid regex throws 400 INVALID_INPUT
    await assert.rejects(
      manager.snapshot(f.session.id, terminalId, { pattern: '[unclosed', isRegex: true }),
      { code: 'INVALID_INPUT', status: 400 },
    );

    // 2. AbortSignal cancels pending wait cleanly
    const ac = new AbortController();
    const abortedWait = manager.snapshot(f.session.id, terminalId, {
      waitForIdle: true,
      timeoutMs: 3000,
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(new Error('cancelled-by-test')), 40);
    await assert.rejects(abortedWait, /cancelled-by-test/);

    // 3. Pure OSC waitForIdle (settleMs=0) converges early on password prompt
    const pwWait = manager.snapshot(f.session.id, terminalId, {
      waitForIdle: true,
      timeoutMs: 2500,
    });
    setTimeout(() => proc.output('\r\n[sudo] password for lambert: '), 30);
    const pwSnap = await pwWait;
    assert.equal(pwSnap.reason, 'awaiting_password');
    assert.equal(pwSnap.awaitingPasswordPrompt, true);

    // Clear password line back to normal executing state
    proc.output('\r\nok\r\n');
    await sink.frame('output');

    // 4. Mid-wait switch into alternate TUI uses viewport-fingerprint debounce (does not cut off while rendering)
    const tuiWait = manager.snapshot(f.session.id, terminalId, {
      waitForIdle: true,
      timeoutMs: 3500,
    });
    setTimeout(() => proc.output('\x1b[?1049h\x1b[1;1Hframe-1'), 30);
    setTimeout(() => proc.output('\x1b[1;1Hframe-2'), 400);
    const tuiSnap = await tuiWait;
    assert.equal(tuiSnap.reason, 'quiet');
    assert.equal(tuiSnap.bufferType, 'alternate');
    assert.ok(tuiSnap.text.includes('frame-2'));

    // 5. Mid-wait exit converges immediately to reason='exited'
    proc.output('\x1b[?1049l');
    await sink.frame('output');
    const exitWait = manager.snapshot(f.session.id, terminalId, {
      waitForIdle: true,
      timeoutMs: 2500,
    });
    setTimeout(() => proc.exit(0), 30);
    const exitSnap = await exitWait;
    assert.equal(exitSnap.reason, 'exited');
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});

test('customOutputSummary enforces <= 6000 char cap under heavy JSON escaping and oversized metadata', () => {
  // Heavy escaping: every newline and quote doubles in JSON, control chars expand 6x
  const heavyText = Array.from({ length: 400 }, (_, i) => `"line ${i}"\u0007\t\n`).join('');
  const receipt = {
    terminalId: randomUUID(),
    shellName: 'zsh',
    state: 'running',
    reason: 'immediate',
    matched: false,
    screenHash: '000000000000',
    bufferType: 'normal',
    cols: 120,
    rows: 40,
    cursor: { row: 40, col: 1 },
    liveCwd: '/repo',
    remoteHost: null,
    commandPhase: 'executing',
    lastExitCode: null,
    exitCode: null,
    awaitingPasswordPrompt: false,
    totalLines: 400,
    returnedLines: 400,
    collapsedBlankLines: 0,
    truncated: false,
    text: heavyText,
  };
  const raw = JSON.stringify(receipt);
  const summary = customOutputSummary('mcp__atelier__terminal_snapshot', 'call-esc', receipt, raw);
  assert.ok(summary);
  assert.ok(summary.length <= 6000, `Expected <= 6000, got ${summary.length}`);
  const parsed = JSON.parse(summary) as Record<string, unknown>;
  assert.equal(parsed.truncated, true);
  assert.ok(String(parsed.text).includes('line 399'));

  // Oversized metadata leaves text empty instead of appending a 256-char floor
  const hugeMetaReceipt = {
    ...receipt,
    title: 'T'.repeat(5900),
    text: 'some trailing output',
  };
  const hugeRaw = JSON.stringify(hugeMetaReceipt);
  const hugeSummary = customOutputSummary(
    'mcp__atelier__terminal_snapshot',
    'call-meta',
    hugeMetaReceipt,
    hugeRaw,
  );
  assert.ok(hugeSummary);
  const parsedHuge = JSON.parse(hugeSummary) as Record<string, unknown>;
  assert.equal(parsedHuge.text, '');
});

test('OSC tracker edge cases, passwd prompts, and terminal tool error/capability guards', async () => {
  // OSC edge cases: invalid URL, %2F rejection, >4096 payload ignored, OSC 133;D without code resets lastExitCode
  const tracker = new TerminalOscTracker({ localHostname: 'devbox', platform: 'linux' });
  tracker.handleOsc(7, 'not-a-valid-url');
  assert.equal(tracker.snapshot().liveCwd, null);
  tracker.handleOsc(7, 'file://devbox/tmp/bad%2Fpath');
  assert.equal(tracker.snapshot().liveCwd, null);
  tracker.handleOsc(7, `file://devbox/${'a'.repeat(5000)}`);
  assert.equal(tracker.snapshot().liveCwd, null);
  tracker.handleOsc(133, 'D;1');
  assert.equal(tracker.snapshot().lastExitCode, 1);
  tracker.handleOsc(133, 'D');
  assert.equal(tracker.snapshot().lastExitCode, null);

  // passwd prompts
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: 'Current password: ',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );
  assert.equal(
    isSensitivePasswordPrompt({
      cursorLinePrefix: 'Retype new password: ',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );

  // Tool capability & terminalId resolution errors
  const ac = new AbortController();
  const makeReg = () => {
    const registered = new Map<
      string,
      { handler: (args: Record<string, unknown>) => Promise<unknown> }
    >();
    const registration = {
      mcpTools: [],
      custom: (
        name: string,
        _desc: string,
        _schema: unknown,
        handler: (args: Record<string, unknown>) => Promise<unknown>,
      ) => {
        registered.set(name, { handler });
        return {} as never;
      },
    } as unknown as Parameters<typeof registerTerminalTools>[1];
    return { registered, registration };
  };

  let items: ReturnType<
    NonNullable<Parameters<typeof registerTerminalTools>[0]['terminals']>['listForAgent']
  > = [];
  const stubTerminals: NonNullable<Parameters<typeof registerTerminalTools>[0]['terminals']> = {
    listForAgent: () => items,
    snapshot: async () => {
      throw new Error('should not be called');
    },
    sendInput: async () => {
      throw new Error('should not be called');
    },
  };

  // Disallowed capability registers 0 tools
  const regDenied = makeReg();
  registerTerminalTools(
    {
      run: { sessionId: randomUUID() } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId: randomUUID(),
      allowed: () => false,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regDenied.registration,
  );
  assert.equal(regDenied.registered.size, 0);

  // 0 terminals -> 404 TERMINAL_NOT_FOUND; 2 terminals without terminalId -> 400 INVALID_INPUT
  const reg = makeReg();
  registerTerminalTools(
    {
      run: { sessionId: randomUUID() } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId: randomUUID(),
      allowed: () => true,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    reg.registration,
  );
  await assert.rejects(reg.registered.get('terminal_snapshot')!.handler({}), {
    code: 'TERMINAL_NOT_FOUND',
    status: 404,
  });

  items = [
    {
      terminalId: randomUUID(),
      shellName: 'zsh',
      state: 'running',
      cols: 80,
      rows: 24,
      initialCwd: '/repo',
      liveCwd: null,
      remoteHost: null,
      bufferType: 'normal',
      commandPhase: 'unknown',
      lastExitCode: null,
      exitCode: null,
      awaitingPasswordPrompt: false,
      createdAt: new Date().toISOString(),
    },
    {
      terminalId: randomUUID(),
      shellName: 'bash',
      state: 'running',
      cols: 80,
      rows: 24,
      initialCwd: '/repo',
      liveCwd: null,
      remoteHost: null,
      bufferType: 'normal',
      commandPhase: 'unknown',
      lastExitCode: null,
      exitCode: null,
      awaitingPasswordPrompt: false,
      createdAt: new Date().toISOString(),
    },
  ];
  await assert.rejects(reg.registered.get('terminal_snapshot')!.handler({}), {
    code: 'INVALID_INPUT',
    status: 400,
  });
});

test('Phase 2.5: OSC commandStartedAtMs, interactive input prompt detection, patterns, sinceHash dedup, awaiting_input, maxSilenceMs stalled, and 300s AbortSignal', async () => {
  // 1. OSC tracker commandStartedAtMs lifecycle
  let fakeNow = 10_000;
  const tracker = new TerminalOscTracker({
    localHostname: 'devbox',
    platform: 'linux',
    now: () => fakeNow,
  });
  assert.equal(tracker.snapshot().commandStartedAtMs, null);
  tracker.handleOsc(133, 'C');
  assert.equal(tracker.snapshot().commandStartedAtMs, 10_000);
  fakeNow = 15_000;
  tracker.handleOsc(133, 'D;0');
  assert.equal(tracker.snapshot().commandStartedAtMs, null);

  // 2. Interactive non-password prompt detection
  assert.equal(
    isInteractiveInputPrompt({
      cursorLinePrefix: ':: Proceed with installation? [Y/n] ',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );
  assert.equal(
    isInteractiveInputPrompt({
      cursorLinePrefix: 'Enter a selection (default=all): ',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );
  assert.equal(
    isInteractiveInputPrompt({
      cursorLinePrefix: '按回车继续',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    true,
  );
  // Password prompts must NOT be classified as generic interactive input
  assert.equal(
    isInteractiveInputPrompt({
      cursorLinePrefix: '[sudo] password for lambert: ',
      bufferType: 'normal',
      commandPhase: 'executing',
    }),
    false,
  );
  // Alternate buffer and prompt phase excluded
  assert.equal(
    isInteractiveInputPrompt({
      cursorLinePrefix: 'Proceed? [Y/n]',
      bufferType: 'alternate',
      commandPhase: 'executing',
    }),
    false,
  );
  assert.equal(
    isInteractiveInputPrompt({
      cursorLinePrefix: 'Proceed? [Y/n]',
      bufferType: 'normal',
      commandPhase: 'prompt',
    }),
    false,
  );

  // 3. Live TerminalManager snapshot tests
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const manager = new TerminalManager({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: fake.provider,
  });
  try {
    const runtimeId = manager.capabilities().runtimeId;
    const tid = randomUUID();
    await manager.create(f.session.id, {
      runtimeId,
      terminalId: tid,
      expectedWorkspaceId: null,
      cols: 80,
      rows: 10,
    });
    const sink = new TerminalSink();
    const attachment = manager.attach(f.session.id, tid, sink);
    const snapFrame = await sink.frame('snapshot');
    attachment.receive({
      type: 'ready',
      attachmentId: attachment.attachmentId,
      seq: snapFrame.seq,
    });
    await sink.frame('readyAccepted');

    const proc = fake.processes[0];
    assert.ok(proc);

    // Executing command with OSC 133 C -> commandElapsedMs & sinceLastOutputMs & screenHash
    proc.output('\x1b]133;A\x07$ omarchy-update\r\n\x1b]133;C\x07Downloading 50%...');
    await sink.frame('output');

    const first = await manager.snapshot(f.session.id, tid, { settleMs: 0 });
    assert.equal(first.reason, 'immediate');
    assert.equal(typeof first.screenHash, 'string');
    assert.equal(first.screenHash.length, 12);
    assert.equal(first.unchanged, undefined);
    assert.equal(typeof first.commandElapsedMs, 'number');
    assert.equal(typeof first.sinceLastOutputMs, 'number');
    assert.match(first.text, /Downloading 50%/);

    // sinceHash dedup when unchanged -> empty text, unchanged: true
    const dedup = await manager.snapshot(f.session.id, tid, {
      settleMs: 0,
      sinceHash: first.screenHash,
    });
    assert.equal(dedup.unchanged, true);
    assert.equal(dedup.text, '');
    assert.equal(dedup.returnedLines, 0);
    assert.equal(dedup.screenHash, first.screenHash);

    // Multi-pattern early wake returns matchedPattern
    const waitMulti = manager.snapshot(f.session.id, tid, {
      patterns: ['[Y/n]', 'error:', 'All done'],
      timeoutMs: 10_000,
    });
    setTimeout(() => {
      proc.output('\r\nerror: failed to retrieve file');
    }, 60);
    const matched = await waitMulti;
    assert.equal(matched.reason, 'matched');
    assert.equal(matched.matched, true);
    assert.equal(matched.matchedPattern, 'error:');

    // >8 patterns rejected with INVALID_INPUT
    await assert.rejects(
      manager.snapshot(f.session.id, tid, {
        patterns: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
      }),
      { code: 'INVALID_INPUT', status: 400 },
    );

    // awaiting_input early wake during waitForIdle even without patterns
    const waitInteractive = manager.snapshot(f.session.id, tid, {
      waitForIdle: true,
      timeoutMs: 10_000,
    });
    setTimeout(() => {
      proc.output('\r\n:: Proceed with installation? [Y/n] ');
    }, 60);
    const interactiveRes = await waitInteractive;
    assert.equal(interactiveRes.reason, 'awaiting_input');
    assert.equal(interactiveRes.awaitingInputPrompt, true);

    // maxSilenceMs resets on active output and wakes with reason='stalled' once silent
    proc.output('\r\nBuilding target...');
    await sink.frame('output');
    const waitStalled = manager.snapshot(f.session.id, tid, {
      waitForIdle: true,
      maxSilenceMs: 250,
      timeoutMs: 10_000,
    });
    setTimeout(() => proc.output('\r\nProgress 60%'), 120);
    const stalledStart = Date.now();
    const stalledRes = await waitStalled;
    const stalledElapsed = Date.now() - stalledStart;
    assert.equal(stalledRes.reason, 'stalled');
    assert.ok(
      stalledElapsed >= 300,
      `expected silence timer reset past 300ms, got ${stalledElapsed}ms`,
    );

    // 300s timeoutMs accepted and cancelled immediately via AbortSignal
    const ac = new AbortController();
    const longWait = manager.snapshot(f.session.id, tid, {
      waitForIdle: true,
      timeoutMs: 300_000,
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(new Error('user_stopped')), 60);
    await assert.rejects(longWait, /user_stopped/);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});

test('terminal_wait_any supports heterogeneous Promise.race, validation guards, stale sinceHash skip, all-timeout, AbortSignal, and 6KB summary cap', async () => {
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const manager = new TerminalManager({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: fake.provider,
  });

  try {
    const runtimeId = manager.capabilities().runtimeId;
    const tidA = randomUUID();
    const tidB = randomUUID();

    const attachReady = async (tid: string, idx: number) => {
      await manager.create(f.session.id, {
        runtimeId,
        terminalId: tid,
        expectedWorkspaceId: null,
        cols: 80,
        rows: 10,
      });
      const sink = new TerminalSink();
      const attachment = manager.attach(f.session.id, tid, sink);
      const snapFrame = await sink.frame('snapshot');
      attachment.receive({
        type: 'ready',
        attachmentId: attachment.attachmentId,
        seq: snapFrame.seq,
      });
      await sink.frame('readyAccepted');
      const proc = fake.processes[idx];
      assert.ok(proc);
      return { proc, sink };
    };

    const a = await attachReady(tidA, 0);
    const b = await attachReady(tidB, 1);

    a.proc.output('\x1b]133;C\x07starting vite dev server...');
    await a.sink.frame('output');
    b.proc.output('\x1b]133;C\x07building rust crate...');
    await b.sink.frame('output');

    let ac = new AbortController();
    const registered = new Map<
      string,
      { handler: (args: Record<string, unknown>) => Promise<unknown> }
    >();
    const registration = {
      mcpTools: [] as unknown[],
      custom: (
        name: string,
        _desc: string,
        _schema: Record<string, unknown>,
        handler: (args: Record<string, unknown>) => Promise<unknown>,
      ) => {
        registered.set(name, { handler });
        return { name };
      },
    };
    registerTerminalTools(
      {
        run: { id: 'run-wait', sessionId: f.session.id, mode: 'read', retryOf: null } as never,
        projectId: 'proj-1',
        allowed: () => true,
        isPluginEnabled: () => true,
        verifyCurrent: () => {},
        toolSignal: () => ac.signal,
        terminals: {
          listForAgent: (sid) => manager.listForAgent(sid),
          snapshot: (sid, id, opts) => manager.snapshot(sid, id, opts),
          sendInput: (sid, id, opts) => manager.sendInput(sid, id, opts),
        },
      },
      registration as never,
    );

    const waitAny = registered.get('terminal_wait_any');
    assert.ok(waitAny);

    // 1. Validation guards: duplicate ID -> 400, missing ID -> 404, no wait condition -> 400
    await assert.rejects(
      waitAny.handler({
        targets: [{ terminalId: tidA }, { terminalId: tidA }],
        waitForIdle: true,
      }),
      { code: 'INVALID_INPUT', status: 400 },
    );
    await assert.rejects(
      waitAny.handler({
        targets: [{ terminalId: randomUUID() }],
        waitForIdle: true,
      }),
      { code: 'TERMINAL_NOT_FOUND', status: 404 },
    );
    await assert.rejects(
      waitAny.handler({
        targets: [{ terminalId: tidA }],
      }),
      { code: 'INVALID_INPUT', status: 400 },
    );

    // 2. Heterogeneous race: A waits on pattern 'Local:', B waits on waitForIdle. A wins first!
    const race1 = waitAny.handler({
      targets: [
        { terminalId: tidA, patterns: ['Local:', 'FATAL'] },
        { terminalId: tidB, waitForIdle: true },
      ],
      timeoutMs: 10_000,
    });
    setTimeout(() => {
      a.proc.output('\r\n  Local: http://localhost:5173/');
    }, 60);
    const res1 = (await race1) as {
      triggeredTerminalId: string | null;
      reason: string;
      triggered: { matchedPattern?: string; screenHash: string; text: string } | null;
      others: Array<{ terminalId: string; commandPhase: string }>;
    };
    assert.equal(res1.triggeredTerminalId, tidA);
    assert.equal(res1.reason, 'matched');
    assert.equal(res1.triggered?.matchedPattern, 'Local:');
    assert.equal(res1.others.length, 1);
    assert.equal(res1.others[0]?.terminalId, tidB);
    assert.equal(res1.others[0]?.commandPhase, 'executing');

    // 3. Stale sinceHash prevents livelocking on old 'Local:' line in A, allowing B's completion to win!
    const race2 = waitAny.handler({
      targets: [
        { terminalId: tidA, patterns: ['Local:'], sinceHash: res1.triggered?.screenHash },
        { terminalId: tidB, waitForIdle: true },
      ],
      timeoutMs: 10_000,
    });
    setTimeout(() => {
      b.proc.output('\r\nFinished release\r\n\x1b]133;D;0\x07$ ');
    }, 60);
    const res2 = (await race2) as {
      triggeredTerminalId: string | null;
      reason: string;
      others: Array<{ terminalId: string }>;
    };
    assert.equal(res2.triggeredTerminalId, tidB);
    assert.equal(res2.reason, 'idle');
    assert.equal(res2.others.length, 1);
    assert.equal(res2.others[0]?.terminalId, tidA);

    // 4. All-timeout returns triggeredTerminalId: null, reason: 'timeout', triggered: null
    b.proc.output('\x1b]133;C\x07still running...');
    await b.sink.frame('output');
    const resTimeout = (await waitAny.handler({
      targets: [
        { terminalId: tidA, patterns: ['NEVER_HAPPENS'] },
        { terminalId: tidB, waitForIdle: true },
      ],
      timeoutMs: 150,
    })) as {
      triggeredTerminalId: string | null;
      reason: string;
      triggered: unknown;
      others: Array<{ terminalId: string }>;
    };
    assert.equal(resTimeout.triggeredTerminalId, null);
    assert.equal(resTimeout.reason, 'timeout');
    assert.equal(resTimeout.triggered, null);
    assert.equal(resTimeout.others.length, 2);

    // 5. Parent AbortSignal cancels all watchers cleanly
    ac = new AbortController();
    const abortedWait = waitAny.handler({
      targets: [
        { terminalId: tidA, patterns: ['NEVER'] },
        { terminalId: tidB, waitForIdle: true },
      ],
      timeoutMs: 30_000,
    });
    setTimeout(() => ac.abort(new Error('cancelled_by_user')), 50);
    await assert.rejects(abortedWait, /cancelled_by_user/);

    // 6. customOutputSummary caps oversized terminal_wait_any receipt <= 6000 chars while keeping metadata & text tail
    const bigText = Array.from({ length: 220 }, (_, i) => `err line ${i}: ${'z'.repeat(45)}`).join(
      '\n',
    );
    const bigReceipt = {
      triggeredTerminalId: tidA,
      reason: 'matched',
      triggered: {
        terminalId: tidA,
        shellName: 'zsh',
        state: 'running',
        reason: 'matched',
        matched: true,
        matchedPattern: 'err line 219',
        screenHash: 'abcdef012345',
        bufferType: 'normal',
        cols: 120,
        rows: 40,
        cursor: { row: 40, col: 1 },
        liveCwd: '/repo',
        remoteHost: null,
        commandPhase: 'executing',
        lastExitCode: null,
        exitCode: null,
        awaitingPasswordPrompt: false,
        totalLines: 220,
        returnedLines: 220,
        collapsedBlankLines: 0,
        truncated: false,
        text: bigText,
      },
      others: Array.from({ length: 7 }, (_, idx) => ({
        terminalId: randomUUID(),
        title: `worker-terminal-${idx}-${'t'.repeat(80)}`,
        shellName: 'zsh',
        state: 'running',
        commandPhase: 'executing',
        lastExitCode: null,
        exitCode: null,
        awaitingPasswordPrompt: false,
      })),
    };
    const rawJson = JSON.stringify(bigReceipt);
    const summary = customOutputSummary(
      'mcp__atelier__terminal_wait_any',
      'tc-wait-any',
      bigReceipt,
      rawJson,
    );
    assert.ok(summary);
    assert.ok(summary.length <= 6000, `expected <= 6000 chars, got ${summary.length}`);
    const parsedSummary = JSON.parse(summary) as {
      triggeredTerminalId: string;
      triggered: { text: string; truncated: boolean };
      others: unknown[];
    };
    assert.equal(parsedSummary.triggeredTerminalId, tidA);
    assert.equal(parsedSummary.triggered.truncated, true);
    assert.equal(parsedSummary.others.length, 7);
    assert.match(parsedSummary.triggered.text, /err line 219/);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});
