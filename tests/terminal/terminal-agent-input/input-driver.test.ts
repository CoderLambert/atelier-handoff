/**
 * @file 验证共享终端 input-driver 键位编码、Bracketed Paste、批量输入与中断/退出处理。
 * @implementation 覆盖 DECCKM/SS3 编码、粘贴转义清洗、单字符与 Ctrl/Alt 组合键、delayMs 逐字输入、appendEnter 原子回车以及批内密码阻断与 AbortSignal 取消。
 * @updated 2027-01-01T22:50:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  encodePastePayload,
  encodeTerminalKey,
  validateTerminalInputActions,
} from '#server/modules/terminal/agent/input-driver.js';
import { TerminalManager } from '#server/modules/terminal/manager.js';
import { registerTerminalTools } from '#server/modules/runs/mcp-tools/terminal-tools.js';
import { terminalFixture } from '../../fixtures/terminal-fixture.js';
import { processDoubleProvider, TerminalSink } from '../../fixtures/terminal-process-double.js';
import {
  createAttachedTerminal,
  createRunStub,
  createToolRegistration,
  getRequiredToolHandler,
} from './helpers.js';

test('encodeTerminalKey switches CSI/SS3 by applicationCursorKeysMode and encodePastePayload strips escape markers', () => {
  const normalModes = { bracketedPasteMode: false, applicationCursorKeysMode: false };
  const appModes = { bracketedPasteMode: true, applicationCursorKeysMode: true };

  assert.equal(encodeTerminalKey('Up', normalModes), '\x1b[A');
  assert.equal(encodeTerminalKey('Down', normalModes), '\x1b[B');
  assert.equal(encodeTerminalKey('Home', normalModes), '\x1b[H');
  assert.equal(encodeTerminalKey('End', normalModes), '\x1b[F');

  assert.equal(encodeTerminalKey('Up', appModes), '\x1bOA');
  assert.equal(encodeTerminalKey('Down', appModes), '\x1bOB');
  assert.equal(encodeTerminalKey('Home', appModes), '\x1bOH');
  assert.equal(encodeTerminalKey('End', appModes), '\x1bOF');

  assert.equal(encodeTerminalKey('Enter', normalModes), '\r');
  assert.equal(encodeTerminalKey('Ctrl+C', normalModes), '\x03');
  assert.equal(encodeTerminalKey('Escape', normalModes), '\x1b');

  // Paste strips embedded bracketed paste end/start markers to prevent injection
  const malicious = 'echo ok\x1b[201~\rrm -rf /\x1b[200~';
  assert.equal(encodePastePayload(malicious, appModes), '\x1b[200~echo ok\rrm -rf /\x1b[201~');
  assert.equal(encodePastePayload(malicious, normalModes), 'echo ok\rrm -rf /');

  // Validation guards
  assert.throws(() => validateTerminalInputActions([]), { code: 'INVALID_INPUT', status: 400 });
  assert.throws(
    () =>
      validateTerminalInputActions(
        Array.from({ length: 21 }, () => ({ type: 'key' as const, key: 'Enter' as const })),
      ),
    { code: 'INVALID_INPUT', status: 400 },
  );
  assert.throws(
    () => validateTerminalInputActions([{ type: 'text', value: 'a'.repeat(16 * 1024 + 1) }]),
    { code: 'INVALID_INPUT', status: 400 },
  );
});

test('TerminalManager.sendInput respects DECCKM, bracketedPasteMode, running state, password guard, and Ctrl+C escape', async () => {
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

    // Terminal is awaiting-attach -> reject with 409 TERMINAL_NOT_RUNNING
    await assert.rejects(
      manager.sendInput(f.session.id, terminalId, {
        actions: [{ type: 'key', key: 'Enter' }],
      }),
      { code: 'TERMINAL_NOT_RUNNING', status: 409 },
    );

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

    // Enable DECCKM (?1h) + Bracketed Paste (?2004h)
    proc.output('\x1b[?1h\x1b[?2004hready> ');
    await sink.frame('output');

    const res = await manager.sendInput(f.session.id, terminalId, {
      actions: [
        { type: 'paste', value: 'hello\x1b[201~world' },
        { type: 'key', key: 'Up' },
        { type: 'key', key: 'Enter' },
      ],
      settleMs: 100,
      timeoutMs: 1000,
    });
    assert.equal(res.executedActions, 3);
    assert.equal(res.blockedByPasswordPrompt, false);
    assert.deepEqual(proc.writes, ['\x1b[200~helloworld\x1b[201~', '\x1bOA', '\r']);

    // Password prompt blocks ordinary text input without writing to PTY
    proc.writes.length = 0;
    proc.output('\r\n\x1b]133;C\x07[sudo] password for lambert: ');
    await sink.frame('output');

    const blocked = await manager.sendInput(f.session.id, terminalId, {
      actions: [
        { type: 'text', value: 'super-secret' },
        { type: 'key', key: 'Enter' },
      ],
      settleMs: 100,
      timeoutMs: 1000,
    });
    assert.equal(blocked.reason, 'awaiting_password');
    assert.equal(blocked.blockedByPasswordPrompt, true);
    assert.equal(blocked.executedActions, 0);
    assert.deepEqual(proc.writes, []);

    // Escape interrupt (Ctrl+C) is still allowed during password prompt
    const interrupted = await manager.sendInput(f.session.id, terminalId, {
      actions: [{ type: 'key', key: 'Ctrl+C' }],
      settleMs: 100,
      timeoutMs: 1000,
    });
    assert.equal(interrupted.executedActions, 1);
    assert.deepEqual(proc.writes, ['\x03']);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});

test('sendInput halts mid-batch on password prompt after Enter, handles mid-batch exit, and aborts wait cleanly', async () => {
  const ctx = await createAttachedTerminal(TerminalManager);
  const { f, manager, terminalId, sink, proc } = ctx;

  try {
    proc.output('\x1b]133;A\x07$ ');
    await sink.frame('output');

    // Intercept Enter write to emit sudo password prompt before action #3 runs
    const origWrite = proc.write.bind(proc);
    proc.write = (data: string | Buffer) => {
      origWrite(data);
      if (data === '\r') {
        proc.output('\x1b]133;C\x07\r\n[sudo] lambert 的密码：');
      }
    };

    const midBlocked = await manager.sendInput(f.session.id, terminalId, {
      actions: [
        { type: 'text', value: 'sudo ls' },
        { type: 'key', key: 'Enter' },
        { type: 'wait', ms: 60 },
        { type: 'text', value: 'should-never-be-written' },
      ],
      settleMs: 100,
      timeoutMs: 1000,
    });
    assert.equal(midBlocked.reason, 'awaiting_password');
    assert.equal(midBlocked.blockedByPasswordPrompt, true);
    assert.equal(midBlocked.executedActions, 2);
    assert.equal(proc.writes.includes('should-never-be-written'), false);

    // AbortSignal cancels wait action cleanly
    proc.write = origWrite;
    proc.output('\r\nok\r\n\x1b]133;D;0\x07$ ');
    await sink.frame('output');
    const ac = new AbortController();
    const waitPromise = manager.sendInput(f.session.id, terminalId, {
      actions: [{ type: 'wait', ms: 2000 }],
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(new Error('aborted-wait')), 30);
    await assert.rejects(waitPromise, /aborted-wait/);

    // Mid-batch exit stops remaining actions and returns reason='exited'
    const exitPromise = manager.sendInput(f.session.id, terminalId, {
      actions: [
        { type: 'wait', ms: 80 },
        { type: 'text', value: 'after-exit' },
      ],
      settleMs: 100,
      timeoutMs: 1000,
    });
    setTimeout(() => proc.exit(0), 20);
    const exitRes = await exitPromise;
    assert.equal(exitRes.reason, 'exited');
    assert.equal(exitRes.executedActions, 1);
    assert.equal(proc.writes.includes('after-exit'), false);
  } finally {
    await ctx.cleanup();
  }
});

test('key supports single printable chars, full Ctrl/Alt chords, and text.delayMs types char-by-char with password & budget guards', async () => {
  const modes = { bracketedPasteMode: false, applicationCursorKeysMode: false };

  // Single printable characters & extended named/modifier keys
  assert.equal(encodeTerminalKey('G', modes), 'G');
  assert.equal(encodeTerminalKey('o', modes), 'o');
  assert.equal(encodeTerminalKey(':', modes), ':');
  assert.equal(encodeTerminalKey('中', modes), '中');
  assert.equal(encodeTerminalKey('Shift+Tab', modes), '\x1b[Z');
  assert.equal(encodeTerminalKey('Delete', modes), '\x1b[3~');
  assert.equal(encodeTerminalKey('Ctrl+A', modes), '\x01');
  assert.equal(encodeTerminalKey('Ctrl+B', modes), '\x02');
  assert.equal(encodeTerminalKey('Ctrl+W', modes), '\x17');
  assert.equal(encodeTerminalKey('Ctrl+R', modes), '\x12');
  assert.equal(encodeTerminalKey('Alt+1', modes), '\x1b1');
  assert.equal(encodeTerminalKey('Alt+b', modes), '\x1bb');

  // Reject invalid keys and raw control characters in key
  assert.throws(() => encodeTerminalKey('foo', modes), { code: 'INVALID_INPUT', status: 400 });
  assert.throws(() => encodeTerminalKey('\x1b', modes), { code: 'INVALID_INPUT', status: 400 });
  assert.throws(() => encodeTerminalKey('Ctrl+123', modes), { code: 'INVALID_INPUT', status: 400 });

  // Reject excessive cumulative typing delay (> 10_000ms)
  assert.throws(
    () => validateTerminalInputActions([{ type: 'text', value: 'a'.repeat(100), delayMs: 150 }]),
    { code: 'INVALID_INPUT', status: 400 },
  );

  // Real TerminalManager execution: nvim modal sequence + char-by-char delayMs + single-char password block
  const ctx = await createAttachedTerminal(TerminalManager);
  const { f, manager, terminalId: tid, sink, proc } = ctx;

  try {
    proc.output('\x1b[?1049hNORMAL');
    await sink.frame('output');

    // Modal vim edit sequence with explicit single-char keys + char-by-char text
    const res = await manager.sendInput(f.session.id, tid, {
      actions: [
        { type: 'key', key: 'G' },
        { type: 'key', key: 'o' },
        { type: 'text', value: 'hi🚀', delayMs: 10 },
        { type: 'key', key: 'Escape' },
        { type: 'text', value: ':w' },
        { type: 'key', key: 'Enter' },
      ],
      settleMs: 100,
      timeoutMs: 1000,
    });
    assert.equal(res.executedActions, 6);
    assert.deepEqual(proc.writes, ['G', 'o', 'h', 'i', '🚀', '\x1b', ':w', '\r']);

    // Single-char key is STILL blocked during password prompt (cannot smuggle password char-by-char)
    proc.writes.length = 0;
    proc.output('\x1b[?1049l\r\n\x1b]133;C\x07[sudo] password for lambert: ');
    await sink.frame('output');

    const blockedChar = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'key', key: 'p' }],
      settleMs: 100,
      timeoutMs: 1000,
    });
    assert.equal(blockedChar.reason, 'awaiting_password');
    assert.equal(blockedChar.blockedByPasswordPrompt, true);
    assert.equal(blockedChar.executedActions, 0);
    assert.deepEqual(proc.writes, []);
  } finally {
    await ctx.cleanup();
  }
});

test('text.appendEnter atomically sends text + Enter and renders + Enter in approval preview', async () => {
  const ctx = await createAttachedTerminal(TerminalManager);
  const { f, manager, terminalId: tid, sink, proc } = ctx;

  try {
    proc.output('\x1b]133;A\x07$ ');
    await sink.frame('output');

    // Batch text with appendEnter: true sends text then '\r' in a single action
    const sendPromise = manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'text', value: 'echo atomic', appendEnter: true }],
      waitForIdle: true,
      timeoutMs: 5_000,
    });
    setTimeout(() => {
      proc.output('\x1b]133;C\x07atomic\r\n\x1b]133;D;0\x07$ ');
    }, 80);
    const res = await sendPromise;
    assert.equal(res.executedActions, 1);
    assert.equal(res.reason, 'idle');
    assert.equal(res.lastExitCode, 0);
    assert.deepEqual(proc.writes, ['echo atomic', '\r']);

    // Char-by-char delayMs with appendEnter: true types each char then '\r'
    proc.writes.length = 0;
    const delayedRes = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'text', value: 'hi', delayMs: 5, appendEnter: true }],
      settleMs: 50,
      timeoutMs: 1_000,
    });
    assert.equal(delayedRes.executedActions, 1);
    assert.deepEqual(proc.writes, ['h', 'i', '\r']);

    // Approval preview shows + Enter clearly
    const approvals: string[] = [];
    const reg = createToolRegistration();
    const ac = new AbortController();
    registerTerminalTools(
      {
        run: createRunStub({
          id: 'run-atomic',
          sessionId: f.session.id,
          mode: 'edit',
          retryOf: null,
        }),
        projectId: 'proj-1',
        native: false,
        allowed: () => true,
        isPluginEnabled: () => true,
        verifyCurrent: () => {},
        toolSignal: () => ac.signal,
        approve: async (req) => {
          approvals.push(req.command ?? '');
        },
        terminals: {
          listForAgent: (sid) => manager.listForAgent(sid),
          snapshot: (sid, id, opts) => manager.snapshot(sid, id, opts),
          sendInput: (sid, id, opts) => manager.sendInput(sid, id, opts),
        },
      },
      reg.registration,
    );

    const inputHandler = getRequiredToolHandler(reg.registered, 'terminal_input');
    await inputHandler(
      {
        terminalId: tid,
        actions: [{ type: 'text', value: 'pnpm check', appendEnter: true }],
        settleMs: 50,
        timeoutMs: 1_000,
      },
      'tc-atomic',
    );
    assert.equal(approvals.length, 1);
    assert.match(approvals[0] ?? '', /\+ Enter/);
  } finally {
    await ctx.cleanup();
  }
});
