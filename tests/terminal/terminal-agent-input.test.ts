/**
 * @file 验证 Phase 2 共享终端受控交互（input-driver 与 terminal_input MCP 工具）。
 * @implementation 覆盖 DECCKM/Bracketed Paste 编码、16KB/20 步限额、三段式密码阻断与 Ctrl+C/Escape 逃生、子代理拦截、!host.native 审批门禁与审批唤醒后 TOCTOU 复核。
 * @updated 2027-01-02T11:25:00+08:00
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
import { customOutputSummary } from '#server/infra/tools/output-context.js';
import {
  controlledPresetSystemPrompt,
  nativeSdkOptions,
} from '#server/infra/agent/native-harness.js';
import { terminalFixture } from '../fixtures/terminal-fixture.js';
import { processDoubleProvider, TerminalSink } from '../fixtures/terminal-process-double.js';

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

test('registerTerminalTools gates terminal_input on edit/command/main-agent, local !native approval, pre-approval password block, and post-approval TOCTOU', async () => {
  const makeReg = () => {
    const registered = new Map<
      string,
      { handler: (args: Record<string, unknown>, id: string) => Promise<unknown> }
    >();
    const registration = {
      mcpTools: [],
      custom: (
        name: string,
        _desc: string,
        _schema: unknown,
        handler: (args: Record<string, unknown>, id: string) => Promise<unknown>,
      ) => {
        registered.set(name, { handler });
        return {} as never;
      },
    } as unknown as Parameters<typeof registerTerminalTools>[1];
    return { registered, registration };
  };

  const sessionId = randomUUID();
  const projectId = randomUUID();
  const terminalId = randomUUID();
  const ac = new AbortController();

  let awaitingPassword = false;
  let sendInputCalls = 0;
  const stubTerminals: NonNullable<Parameters<typeof registerTerminalTools>[0]['terminals']> = {
    listForAgent: () => [
      {
        terminalId,
        shellName: 'zsh',
        state: 'running',
        cols: 80,
        rows: 24,
        initialCwd: '/repo',
        liveCwd: '/repo',
        remoteHost: null,
        bufferType: 'normal',
        commandPhase: 'executing',
        lastExitCode: null,
        exitCode: null,
        awaitingPasswordPrompt: awaitingPassword,
        createdAt: new Date().toISOString(),
      },
    ],
    snapshot: async () => ({
      terminalId,
      shellName: 'zsh',
      state: 'running',
      reason: awaitingPassword ? 'awaiting_password' : 'immediate',
      matched: false,
      screenHash: '000000000000',
      bufferType: 'normal',
      cols: 80,
      rows: 24,
      cursor: { row: 1, col: 1 },
      liveCwd: '/repo',
      remoteHost: null,
      commandPhase: 'executing',
      lastExitCode: null,
      exitCode: null,
      awaitingPasswordPrompt: awaitingPassword,
      totalLines: 1,
      returnedLines: 1,
      collapsedBlankLines: 0,
      truncated: false,
      text: awaitingPassword ? '[sudo] password for lambert: ' : 'ok',
    }),
    sendInput: async () => {
      sendInputCalls++;
      return {
        terminalId,
        shellName: 'zsh',
        state: 'running',
        reason: 'quiet',
        matched: false,
        screenHash: '000000000000',
        bufferType: 'normal',
        cols: 80,
        rows: 24,
        cursor: { row: 1, col: 1 },
        liveCwd: '/repo',
        remoteHost: null,
        commandPhase: 'prompt',
        lastExitCode: 0,
        exitCode: null,
        awaitingPasswordPrompt: false,
        totalLines: 1,
        returnedLines: 1,
        collapsedBlankLines: 0,
        truncated: false,
        text: 'TOKEN=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789\ndone',
        executedActions: 1,
        blockedByPasswordPrompt: false,
      };
    },
  };

  // Readonly mode or retryOf does NOT register terminal_input
  const regReadonly = makeReg();
  registerTerminalTools(
    {
      run: { sessionId, mode: 'readonly' } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      native: false,
      allowed: () => true,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regReadonly.registration,
  );
  assert.equal(regReadonly.registered.has('terminal_input'), false);

  const regRetry = makeReg();
  registerTerminalTools(
    {
      run: { sessionId, mode: 'edit', retryOf: 'prev-run' } as Parameters<
        typeof registerTerminalTools
      >[0]['run'],
      projectId,
      native: false,
      allowed: () => true,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regRetry.registration,
  );
  assert.equal(regRetry.registered.has('terminal_input'), false);

  // Non-native edit mode calls host.approve, blocks subagent, blocks pre-approval password, and enforces post-approval TOCTOU
  let approveCalls = 0;
  let verifyDispatchCalls = 0;
  let pluginEnabled = true;
  let currentSubagentId: string | undefined;
  let disableDuringApprove = false;

  const regEdit = makeReg();
  registerTerminalTools(
    {
      run: { sessionId, mode: 'edit' } as Parameters<typeof registerTerminalTools>[0]['run'],
      getCurrentRun: () =>
        ({ sessionId, mode: 'edit' }) as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      native: false,
      allowed: () => true,
      isPluginEnabled: () => pluginEnabled,
      verifyCurrent: () => {},
      verifyDispatch: async () => {
        verifyDispatchCalls++;
      },
      approve: async () => {
        approveCalls++;
        if (disableDuringApprove) pluginEnabled = false;
      },
      getTool: () =>
        ({ id: 'tc-1', subagentId: currentSubagentId }) as ReturnType<
          NonNullable<Parameters<typeof registerTerminalTools>[0]['getTool']>
        >,
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regEdit.registration,
  );
  assert.equal(regEdit.registered.has('terminal_input'), true);
  const inputHandler = regEdit.registered.get('terminal_input')!.handler;

  // Subagent is rejected with 403 FORBIDDEN
  currentSubagentId = 'sub-1';
  await assert.rejects(inputHandler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-1'), {
    code: 'FORBIDDEN',
    status: 403,
  });
  currentSubagentId = undefined;

  // Pre-approval password prompt short-circuits BEFORE host.approve
  awaitingPassword = true;
  const preBlocked = (await inputHandler({ actions: [{ type: 'text', value: 'pw' }] }, 'tc-1')) as {
    reason: string;
    blockedByPasswordPrompt: boolean;
    executedActions: number;
  };
  assert.equal(preBlocked.reason, 'awaiting_password');
  assert.equal(preBlocked.blockedByPasswordPrompt, true);
  assert.equal(preBlocked.executedActions, 0);
  assert.equal(approveCalls, 0);
  awaitingPassword = false;

  // Normal non-native execution calls approve + verifyDispatch and redacts output
  const okRes = (await inputHandler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-1')) as {
    text: string;
    executedActions: number;
  };
  assert.equal(approveCalls, 1);
  assert.equal(verifyDispatchCalls, 1);
  assert.equal(sendInputCalls, 1);
  assert.equal(okRes.text.includes('sk-ant-api03-'), false);
  assert.ok(okRes.text.includes('done'));

  // Disabling plugin while waiting for approval fails TOCTOU with 403 PLUGIN_DISABLED
  disableDuringApprove = true;
  await assert.rejects(inputHandler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-1'), {
    code: 'PLUGIN_DISABLED',
    status: 403,
  });
  assert.equal(sendInputCalls, 1);

  // Native (trusted) mode skips host.approve
  pluginEnabled = true;
  disableDuringApprove = false;
  const regNative = makeReg();
  let nativeApproveCalls = 0;
  registerTerminalTools(
    {
      run: { sessionId, mode: 'edit' } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      native: true,
      allowed: () => true,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      approve: async () => {
        nativeApproveCalls++;
      },
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regNative.registration,
  );
  await regNative.registered
    .get('terminal_input')!
    .handler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-2');
  assert.equal(nativeApproveCalls, 0);
  assert.equal(sendInputCalls, 2);
});

test('sendInput halts mid-batch on password prompt after Enter, handles mid-batch exit, and aborts wait cleanly', async () => {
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
    await manager.shutdown();
    await f.dispose();
  }
});

test('review hardening: full key table, pre-approval 16KB cap, head+tail preview, fail-closed approve, process.write throw, and 6KB input summary', async () => {
  const normalModes = { bracketedPasteMode: false, applicationCursorKeysMode: false };
  const appModes = { bracketedPasteMode: true, applicationCursorKeysMode: true };

  // Complete key table coverage
  assert.equal(encodeTerminalKey('Tab', normalModes), '\t');
  assert.equal(encodeTerminalKey('Backspace', normalModes), '\x7f');
  assert.equal(encodeTerminalKey('Space', normalModes), ' ');
  assert.equal(encodeTerminalKey('Left', normalModes), '\x1b[D');
  assert.equal(encodeTerminalKey('Right', normalModes), '\x1b[C');
  assert.equal(encodeTerminalKey('Left', appModes), '\x1bOD');
  assert.equal(encodeTerminalKey('Right', appModes), '\x1bOC');
  assert.equal(encodeTerminalKey('PageUp', normalModes), '\x1b[5~');
  assert.equal(encodeTerminalKey('PageDown', normalModes), '\x1b[6~');
  assert.equal(encodeTerminalKey('Ctrl+D', normalModes), '\x04');
  assert.equal(encodeTerminalKey('Ctrl+Z', normalModes), '\x1a');
  assert.equal(encodeTerminalKey('Ctrl+L', normalModes), '\x0c');

  // Wait validation boundaries
  assert.throws(() => validateTerminalInputActions([{ type: 'wait', ms: 49 }]), {
    code: 'INVALID_INPUT',
    status: 400,
  });
  assert.throws(() => validateTerminalInputActions([{ type: 'wait', ms: 5001 }]), {
    code: 'INVALID_INPUT',
    status: 400,
  });
  assert.throws(() => validateTerminalInputActions([{ type: 'wait', ms: 100.5 }]), {
    code: 'INVALID_INPUT',
    status: 400,
  });

  // Register tool checks: allowed('command')=false, fail-closed missing approve, pre-approval 16KB, head+tail preview, mixed [Escape, text], readonly TOCTOU, non-running 409
  const makeReg = () => {
    const registered = new Map<
      string,
      { handler: (args: Record<string, unknown>, id: string) => Promise<unknown> }
    >();
    const registration = {
      mcpTools: [],
      custom: (
        name: string,
        _desc: string,
        _schema: unknown,
        handler: (args: Record<string, unknown>, id: string) => Promise<unknown>,
      ) => {
        registered.set(name, { handler });
        return {} as never;
      },
    } as unknown as Parameters<typeof registerTerminalTools>[1];
    return { registered, registration };
  };

  const sessionId = randomUUID();
  const projectId = randomUUID();
  const terminalId = randomUUID();
  const ac = new AbortController();
  let terminalState: 'running' | 'exited' = 'running';
  let awaitingPassword = false;
  let currentMode: 'edit' | 'readonly' = 'edit';
  let approveCalls = 0;
  let lastApproveCommand = '';

  const stubTerminals: NonNullable<Parameters<typeof registerTerminalTools>[0]['terminals']> = {
    listForAgent: () => [
      {
        terminalId,
        shellName: 'zsh',
        state: terminalState,
        cols: 80,
        rows: 24,
        initialCwd: '/repo',
        liveCwd: '/repo',
        remoteHost: null,
        bufferType: 'normal',
        commandPhase: 'prompt',
        lastExitCode: null,
        exitCode: null,
        awaitingPasswordPrompt: awaitingPassword,
        createdAt: new Date().toISOString(),
      },
    ],
    snapshot: async () => ({
      terminalId,
      shellName: 'zsh',
      state: terminalState,
      reason: 'awaiting_password',
      matched: false,
      screenHash: '000000000000',
      bufferType: 'normal',
      cols: 80,
      rows: 24,
      cursor: { row: 1, col: 1 },
      liveCwd: '/repo',
      remoteHost: null,
      commandPhase: 'executing',
      lastExitCode: null,
      exitCode: null,
      awaitingPasswordPrompt: awaitingPassword,
      totalLines: 1,
      returnedLines: 1,
      collapsedBlankLines: 0,
      truncated: false,
      text: '[sudo] password: ',
    }),
    sendInput: async () => ({
      terminalId,
      shellName: 'zsh',
      state: 'running',
      reason: 'quiet',
      matched: false,
      screenHash: '000000000000',
      bufferType: 'normal',
      cols: 80,
      rows: 24,
      cursor: { row: 1, col: 1 },
      liveCwd: '/repo',
      remoteHost: null,
      commandPhase: 'prompt',
      lastExitCode: 0,
      exitCode: null,
      awaitingPasswordPrompt: false,
      totalLines: 1,
      returnedLines: 1,
      collapsedBlankLines: 0,
      truncated: false,
      text: 'ok',
      executedActions: 1,
      blockedByPasswordPrompt: false,
    }),
  };

  // allowed('command') === false -> terminal_input not registered
  const regNoCmd = makeReg();
  registerTerminalTools(
    {
      run: { sessionId, mode: 'edit' } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      native: false,
      allowed: (cap) => cap === 'read',
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regNoCmd.registration,
  );
  assert.equal(regNoCmd.registered.has('terminal_input'), false);

  // !host.native && !host.approve -> fail-closed 403 FORBIDDEN
  const regNoApprove = makeReg();
  registerTerminalTools(
    {
      run: { sessionId, mode: 'edit' } as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      native: false,
      allowed: () => true,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regNoApprove.registration,
  );
  await assert.rejects(
    regNoApprove.registered
      .get('terminal_input')!
      .handler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-no-approve'),
    { code: 'FORBIDDEN', status: 403 },
  );

  // Full host for remaining assertions
  const reg = makeReg();
  registerTerminalTools(
    {
      run: { sessionId, mode: 'edit' } as Parameters<typeof registerTerminalTools>[0]['run'],
      getCurrentRun: () =>
        ({ sessionId, mode: currentMode }) as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      native: false,
      allowed: () => true,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      approve: async (op) => {
        approveCalls++;
        lastApproveCommand = op.command ?? '';
      },
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    reg.registration,
  );
  const handler = reg.registered.get('terminal_input')!.handler;

  // Multi-step >16KB UTF-8 rejected BEFORE host.approve
  await assert.rejects(
    handler(
      {
        actions: [
          { type: 'text', value: '中'.repeat(3000) },
          { type: 'paste', value: '文'.repeat(3000) },
        ],
      },
      'tc-16kb',
    ),
    { code: 'INVALID_INPUT', status: 400 },
  );
  assert.equal(approveCalls, 0);

  // Mixed [Escape, text] during password prompt blocked BEFORE host.approve
  awaitingPassword = true;
  const mixedRes = (await handler(
    {
      actions: [
        { type: 'key', key: 'Escape' },
        { type: 'text', value: 'secret' },
      ],
    },
    'tc-mixed',
  )) as { reason: string; blockedByPasswordPrompt: boolean };
  assert.equal(mixedRes.reason, 'awaiting_password');
  assert.equal(mixedRes.blockedByPasswordPrompt, true);
  assert.equal(approveCalls, 0);
  awaitingPassword = false;

  // Non-running terminal -> 409 TERMINAL_NOT_RUNNING
  terminalState = 'exited';
  await assert.rejects(handler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-exited'), {
    code: 'TERMINAL_NOT_RUNNING',
    status: 409,
  });
  terminalState = 'running';

  // Long paste preview preserves both head and tail + total bytes without splitting surrogate pairs
  const longPayload = `HEAD_SAFE_${'🚀'.repeat(260)}_TAIL_DANGER_RM`;
  await handler({ actions: [{ type: 'paste', value: longPayload }] }, 'tc-preview');
  assert.equal(approveCalls, 1);
  assert.ok(lastApproveCommand.includes('HEAD_SAFE_'));
  assert.ok(lastApproveCommand.includes('_TAIL_DANGER_RM'));
  assert.ok(lastApproveCommand.includes('B total'));

  // Post-approval TOCTOU when run switches to readonly -> 403 FORBIDDEN
  const regReadonlyToctou = makeReg();
  currentMode = 'edit';
  registerTerminalTools(
    {
      run: { sessionId, mode: 'edit' } as Parameters<typeof registerTerminalTools>[0]['run'],
      getCurrentRun: () =>
        ({ sessionId, mode: currentMode }) as Parameters<typeof registerTerminalTools>[0]['run'],
      projectId,
      native: false,
      allowed: () => true,
      isPluginEnabled: () => true,
      verifyCurrent: () => {},
      approve: async () => {
        currentMode = 'readonly';
      },
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regReadonlyToctou.registration,
  );
  await assert.rejects(
    regReadonlyToctou.registered
      .get('terminal_input')!
      .handler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-toctou-mode'),
    { code: 'FORBIDDEN', status: 403 },
  );

  // customOutputSummary preserves executedActions and blockedByPasswordPrompt for terminal_input > 6KB
  const bigInputReceipt = {
    terminalId,
    shellName: 'zsh',
    state: 'running',
    reason: 'quiet',
    matched: false,
    screenHash: '000000000000',
    bufferType: 'normal',
    cols: 120,
    rows: 40,
    cursor: { row: 40, col: 1 },
    liveCwd: '/repo',
    remoteHost: null,
    commandPhase: 'prompt',
    lastExitCode: 0,
    exitCode: null,
    awaitingPasswordPrompt: false,
    totalLines: 200,
    returnedLines: 200,
    collapsedBlankLines: 0,
    truncated: false,
    executedActions: 3,
    blockedByPasswordPrompt: false,
    text: Array.from({ length: 200 }, (_, i) => `out ${i}: ${'x'.repeat(35)}`).join('\n'),
  };
  const raw = JSON.stringify(bigInputReceipt);
  const summary = customOutputSummary(
    'mcp__atelier__terminal_input',
    'tc-big',
    bigInputReceipt,
    raw,
  );
  assert.ok(summary);
  assert.ok(summary.length <= 6000);
  const parsed = JSON.parse(summary) as Record<string, unknown>;
  assert.equal(parsed.executedActions, 3);
  assert.equal(parsed.blockedByPasswordPrompt, false);

  // process.write throwing when process exits mid-write converges cleanly to reason='exited'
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
    proc.write = () => {
      proc.exit(1);
      throw new Error('EIO: pty closed');
    };
    const writeExit = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'key', key: 'Enter' }],
    });
    assert.equal(writeExit.reason, 'exited');
    assert.equal(writeExit.executedActions, 0);
  } finally {
    await manager.shutdown();
    await f.dispose();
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
    await manager.shutdown();
    await f.dispose();
  }
});

test('Phase 2.5: F1..F12, Ctrl/Alt arrows, Alt+Backspace, key.repeat caps/preview, wait passthrough, pre-approval regex validation, and native-harness routing guidance', async () => {
  const normalModes = { bracketedPasteMode: false, applicationCursorKeysMode: false };

  // F1..F12 & modified arrows & Alt+Backspace
  assert.equal(encodeTerminalKey('F1', normalModes), '\x1bOP');
  assert.equal(encodeTerminalKey('F4', normalModes), '\x1bOS');
  assert.equal(encodeTerminalKey('F5', normalModes), '\x1b[15~');
  assert.equal(encodeTerminalKey('F10', normalModes), '\x1b[21~');
  assert.equal(encodeTerminalKey('F12', normalModes), '\x1b[24~');
  assert.equal(encodeTerminalKey('Ctrl+Left', normalModes), '\x1b[1;5D');
  assert.equal(encodeTerminalKey('Ctrl+Right', normalModes), '\x1b[1;5C');
  assert.equal(encodeTerminalKey('Alt+Up', normalModes), '\x1b[1;3A');
  assert.equal(encodeTerminalKey('Alt+Down', normalModes), '\x1b[1;3B');
  assert.equal(encodeTerminalKey('Alt+Backspace', normalModes), '\x1b\x7f');

  // key.repeat validation caps (repeat > 50 and total keystrokes > 100)
  assert.throws(() => validateTerminalInputActions([{ type: 'key', key: 'Down', repeat: 51 }]), {
    code: 'INVALID_INPUT',
    status: 400,
  });
  assert.throws(
    () =>
      validateTerminalInputActions([
        { type: 'key', key: 'Down', repeat: 50 },
        { type: 'key', key: 'Up', repeat: 50 },
        { type: 'key', key: 'Enter', repeat: 1 },
      ]),
    { code: 'INVALID_INPUT', status: 400 },
  );

  // Live sendInput with key.repeat and waitForIdle/patterns passthrough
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
    proc.output('\x1b]133;A\x07$ ');
    await sink.frame('output');

    // key.repeat writes 4 times + waitForIdle waits for OSC C -> D completion in one call
    const sendPromise = manager.sendInput(f.session.id, tid, {
      actions: [
        { type: 'key', key: 'Down', repeat: 4 },
        { type: 'text', value: 'make build' },
        { type: 'key', key: 'Enter' },
      ],
      waitForIdle: true,
      patterns: ['BUILD_OK', 'BUILD_FAIL'],
      timeoutMs: 10_000,
    });
    setTimeout(() => {
      proc.output('\x1b]133;C\x07compiling...\r\nBUILD_OK\r\n\x1b]133;D;0\x07$ ');
    }, 120);
    const res = await sendPromise;
    assert.equal(res.executedActions, 3);
    assert.equal(res.reason, 'matched');
    assert.equal(res.matchedPattern, 'BUILD_OK');
    assert.deepEqual(proc.writes, ['\x1b[B', '\x1b[B', '\x1b[B', '\x1b[B', 'make build', '\r']);

    // Approval preview renders [key: Down x8] and invalid regex fails BEFORE host.approve
    const approvals: string[] = [];
    const registered = new Map<
      string,
      { handler: (args: Record<string, unknown>, id: string) => Promise<unknown> }
    >();
    const registration = {
      mcpTools: [] as unknown[],
      custom: (
        name: string,
        _desc: string,
        _schema: Record<string, unknown>,
        handler: (args: Record<string, unknown>, id: string) => Promise<unknown>,
      ) => {
        registered.set(name, { handler });
        return { name };
      },
    };
    const ac = new AbortController();
    registerTerminalTools(
      {
        run: {
          id: 'run-1',
          sessionId: f.session.id,
          mode: 'edit',
          retryOf: null,
        } as never,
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
      registration as never,
    );

    const inputTool = registered.get('terminal_input');
    assert.ok(inputTool);

    // Invalid regex fails before approval
    await assert.rejects(
      inputTool.handler(
        {
          terminalId: tid,
          actions: [{ type: 'key', key: 'Enter' }],
          patterns: ['[unclosed'],
          isRegex: true,
        },
        'tc-1',
      ),
      { code: 'INVALID_INPUT', status: 400 },
    );
    assert.equal(approvals.length, 0);

    // Valid repeat renders [key: Down x8] in approval command preview
    await inputTool.handler(
      {
        terminalId: tid,
        actions: [{ type: 'key', key: 'Down', repeat: 8 }],
        settleMs: 100,
        timeoutMs: 1000,
      },
      'tc-2',
    );
    assert.equal(approvals.length, 1);
    assert.match(approvals[0] ?? '', /\[key: Down x8\]/);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }

  // Native & controlled system prompt both include terminal routing guidance
  const nativePrompt = nativeSdkOptions().systemPrompt;
  const nativeAppend =
    typeof nativePrompt === 'object' && nativePrompt && 'append' in nativePrompt
      ? nativePrompt.append
      : '';
  assert.match(String(nativeAppend), /terminal_snapshot/);
  assert.match(String(nativeAppend), /sinceHash/);

  const controlledPrompt = controlledPresetSystemPrompt({
    today: '2026-12-24',
    approvalInstruction: '',
    delegate: false,
    planGuidance: '',
  });
  const controlledAppend =
    typeof controlledPrompt === 'object' && controlledPrompt && 'append' in controlledPrompt
      ? controlledPrompt.append
      : '';
  assert.match(String(controlledAppend), /terminal_input/);
  assert.match(String(controlledAppend), /maxSilenceMs/);
});

test('text.appendEnter atomically sends text + Enter and renders + Enter in approval preview', async () => {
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
    const registered = new Map<
      string,
      { handler: (args: Record<string, unknown>, id: string) => Promise<unknown> }
    >();
    const registration = {
      mcpTools: [] as unknown[],
      custom: (
        name: string,
        _desc: string,
        _schema: Record<string, unknown>,
        handler: (args: Record<string, unknown>, id: string) => Promise<unknown>,
      ) => {
        registered.set(name, { handler });
        return { name };
      },
    };
    const ac = new AbortController();
    registerTerminalTools(
      {
        run: {
          id: 'run-atomic',
          sessionId: f.session.id,
          mode: 'edit',
          retryOf: null,
        } as never,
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
      registration as never,
    );

    const inputTool = registered.get('terminal_input');
    assert.ok(inputTool);
    await inputTool.handler(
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
    await manager.shutdown();
    await f.dispose();
  }
});

test('terminal_input busy guard blocks accidental input while foreground command is executing, while allowing interrupts, allowWhileBusy, TUI, and input prompts', async () => {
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
    // Enter executing phase in normal buffer (e.g. next dev running)
    proc.output('\x1b]133;A\x07$ next dev\r\n\x1b]133;C\x07Ready in 1.2s\r\n');
    await sink.frame('output');

    // 1. Direct sendInput blocks when busy without allowWhileBusy
    const directBlocked = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'text', value: 'ls', appendEnter: true }],
      settleMs: 50,
      timeoutMs: 1_000,
    });
    assert.equal(directBlocked.reason, 'busy');
    assert.equal(directBlocked.executedActions, 0);
    assert.equal(directBlocked.blockedByBusyCommand, true);
    assert.ok(directBlocked.busyHint && directBlocked.busyHint.length > 0);
    assert.deepEqual(proc.writes, []);

    // 2. MCP tool blocks BEFORE approval card when busy
    const approvals: string[] = [];
    const registered = new Map<
      string,
      { handler: (args: Record<string, unknown>, id: string) => Promise<unknown> }
    >();
    const registration = {
      mcpTools: [] as unknown[],
      custom: (
        name: string,
        _desc: string,
        _schema: Record<string, unknown>,
        handler: (args: Record<string, unknown>, id: string) => Promise<unknown>,
      ) => {
        registered.set(name, { handler });
        return { name };
      },
    };
    const ac = new AbortController();
    registerTerminalTools(
      {
        run: {
          id: 'run-busy',
          sessionId: f.session.id,
          mode: 'edit',
          retryOf: null,
        } as never,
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
      registration as never,
    );
    const inputTool = registered.get('terminal_input');
    assert.ok(inputTool);

    const toolBlocked = (await inputTool.handler(
      {
        terminalId: tid,
        actions: [{ type: 'text', value: 'git status', appendEnter: true }],
      },
      'tc-busy-1',
    )) as { reason: string; blockedByBusyCommand?: boolean; executedActions: number };
    assert.equal(toolBlocked.reason, 'busy');
    assert.equal(toolBlocked.blockedByBusyCommand, true);
    assert.equal(toolBlocked.executedActions, 0);
    assert.equal(approvals.length, 0);

    // 3. Interrupt keys (Ctrl+C) bypass busy guard
    const interruptRes = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'key', key: 'Ctrl+C' }],
      settleMs: 50,
      timeoutMs: 1_000,
    });
    assert.equal(interruptRes.executedActions, 1);
    assert.equal(interruptRes.blockedByBusyCommand, undefined);
    assert.deepEqual(proc.writes, ['\x03']);

    // 4. allowWhileBusy: true explicitly permits writing to a running process (e.g. REPL)
    proc.writes.length = 0;
    const allowedRes = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'text', value: '1+1', appendEnter: true }],
      allowWhileBusy: true,
      settleMs: 50,
      timeoutMs: 1_000,
    });
    assert.equal(allowedRes.executedActions, 1);
    assert.deepEqual(proc.writes, ['1+1', '\r']);

    // 5. Interactive [Y/n] prompt bypasses busy guard
    proc.writes.length = 0;
    proc.output('Proceed with installation? [Y/n] ');
    await sink.frame('output');
    const promptRes = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'text', value: 'y', appendEnter: true }],
      settleMs: 50,
      timeoutMs: 1_000,
    });
    assert.equal(promptRes.executedActions, 1);
    assert.deepEqual(proc.writes, ['y', '\r']);

    // 6. Alternate-screen TUI bypasses busy guard
    proc.writes.length = 0;
    proc.output('\x1b[?1049hTUI screen');
    await sink.frame('output');
    const tuiRes = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'key', key: 'j' }],
      settleMs: 50,
      timeoutMs: 1_000,
    });
    assert.equal(tuiRes.executedActions, 1);
    assert.deepEqual(proc.writes, ['j']);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }

  // Routing guidance explicitly instructs appendEnter and busy-guard handling
  const nativePrompt = nativeSdkOptions().systemPrompt;
  const nativeAppend =
    typeof nativePrompt === 'object' && nativePrompt && 'append' in nativePrompt
      ? nativePrompt.append
      : '';
  assert.match(String(nativeAppend), /appendEnter/);
  assert.match(String(nativeAppend), /allowWhileBusy/);
});

test('loop guard blocks the 3rd identical no-op input on an unchanged screen while resetting on screen change or different action', async () => {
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
    proc.output('\x1b]133;A\x07$ ');
    await sink.frame('output');

    const repeatedAction = [{ type: 'text' as const, value: ':q!', appendEnter: true }];

    // Attempt 1 & 2 execute normally when screen does not change
    const r1 = await manager.sendInput(f.session.id, tid, {
      actions: repeatedAction,
      settleMs: 30,
      timeoutMs: 1_000,
    });
    assert.equal(r1.executedActions, 1);
    assert.equal(r1.blockedByLoopGuard, undefined);

    const r2 = await manager.sendInput(f.session.id, tid, {
      actions: repeatedAction,
      settleMs: 30,
      timeoutMs: 1_000,
    });
    assert.equal(r2.executedActions, 1);
    assert.equal(r2.blockedByLoopGuard, undefined);

    // Attempt 3 with same actions & unchanged screen is blocked BEFORE writing to PTY
    const writesBeforeBlock = proc.writes.length;
    const r3 = await manager.sendInput(f.session.id, tid, {
      actions: repeatedAction,
      settleMs: 30,
      timeoutMs: 1_000,
    });
    assert.equal(r3.reason, 'stalled_loop');
    assert.equal(r3.executedActions, 0);
    assert.equal(r3.blockedByLoopGuard, true);
    assert.ok(r3.loopHint && r3.loopHint.length > 0);
    assert.equal(proc.writes.length, writesBeforeBlock);

    // Different action (e.g. Escape) bypasses and resets the loop guard
    const rEscape = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'key', key: 'Escape' }],
      settleMs: 30,
      timeoutMs: 1_000,
    });
    assert.equal(rEscape.executedActions, 1);
    assert.equal(rEscape.blockedByLoopGuard, undefined);

    // Normal repeated paging (same key 'Down', but screen updates each time) is never blocked
    for (let step = 1; step <= 4; step++) {
      const p = manager.sendInput(f.session.id, tid, {
        actions: [{ type: 'key', key: 'Down' }],
        settleMs: 40,
        timeoutMs: 1_000,
      });
      setTimeout(() => proc.output(`\r\nline-${step}`), 10);
      const res = await p;
      assert.equal(res.executedActions, 1);
      assert.equal(res.blockedByLoopGuard, undefined);
    }

    // Pure wait actions never trigger loop guard even when screen is unchanged
    for (let w = 0; w < 3; w++) {
      const res = await manager.sendInput(f.session.id, tid, {
        actions: [{ type: 'wait', ms: 50 }],
        settleMs: 20,
        timeoutMs: 1_000,
      });
      assert.equal(res.executedActions, 1);
      assert.equal(res.blockedByLoopGuard, undefined);
    }
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});

test('review hardening: Ctrl+\\ encoding/busy pass-through, loop guard interrupt exemption & normalized fingerprint, post-approval TOCTOU busy block, and >6KB summary metadata', async () => {
  const normalModes = { bracketedPasteMode: false, applicationCursorKeysMode: false };
  // 1. Ctrl+\ encodes to SIGQUIT (\x1c)
  assert.equal(encodeTerminalKey('Ctrl+\\', normalModes), '\x1c');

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
    proc.output('\x1b]133;A\x07$ ');
    await sink.frame('output');

    // 2. Normalized fingerprint catches key-order and default-field variations on attempt 3
    const r1 = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'text', value: 'noop', appendEnter: false, delayMs: 0 }],
      settleMs: 30,
      timeoutMs: 1_000,
    });
    assert.equal(r1.executedActions, 1);

    const r2 = await manager.sendInput(f.session.id, tid, {
      actions: [{ value: 'noop', type: 'text' }],
      settleMs: 30,
      timeoutMs: 1_000,
    });
    assert.equal(r2.executedActions, 1);

    const writesBeforeNormBlock = proc.writes.length;
    const r3 = await manager.sendInput(f.session.id, tid, {
      actions: [{ type: 'text', value: 'noop' }],
      settleMs: 30,
      timeoutMs: 1_000,
    });
    assert.equal(r3.reason, 'stalled_loop');
    assert.equal(r3.executedActions, 0);
    assert.equal(r3.blockedByLoopGuard, true);
    assert.equal(proc.writes.length, writesBeforeNormBlock);

    // 3. Consecutive interrupt keys (Ctrl+C x3) are NEVER blocked by loop guard
    for (let i = 0; i < 3; i++) {
      const res = await manager.sendInput(f.session.id, tid, {
        actions: [{ type: 'key', key: 'Ctrl+C' }],
        settleMs: 25,
        timeoutMs: 1_000,
      });
      assert.equal(res.executedActions, 1);
      assert.equal(res.blockedByLoopGuard, undefined);
    }

    // 4. Busy guard allows Ctrl+\, Ctrl+D, Ctrl+Z, and Enter while executing
    proc.output('\x1b]133;C\x07running foreground process...\r\n');
    await sink.frame('output');

    for (const [key, expectedByte] of [
      ['Ctrl+\\', '\x1c'],
      ['Ctrl+D', '\x04'],
      ['Ctrl+Z', '\x1a'],
      ['Enter', '\r'],
    ] as const) {
      proc.writes.length = 0;
      const res = await manager.sendInput(f.session.id, tid, {
        actions: [{ type: 'key', key }],
        settleMs: 25,
        timeoutMs: 1_000,
      });
      assert.equal(res.executedActions, 1);
      assert.equal(res.blockedByBusyCommand, undefined);
      assert.deepEqual(proc.writes, [expectedByte]);
    }

    // 5. Post-approval TOCTOU busy block + MCP handler stalled_loop + >6KB summary metadata
    proc.output('\x1b]133;D;0\x07\x1b]133;A\x07$ ');
    await sink.frame('output');

    const registered = new Map<
      string,
      (args: Record<string, unknown>, id: string) => Promise<unknown>
    >();
    const registration = {
      mcpTools: [],
      custom: (
        name: string,
        _desc: string,
        _schema: unknown,
        handler: (args: Record<string, unknown>, id: string) => Promise<unknown>,
      ) => {
        registered.set(name, handler);
        return {} as ReturnType<Parameters<typeof registerTerminalTools>[1]['custom']>;
      },
    } as unknown as Parameters<typeof registerTerminalTools>[1];

    let approveFn: NonNullable<
      Parameters<typeof registerTerminalTools>[0]['approve']
    > = async () => {
      // Simulate terminal becoming busy during the user approval window (TOCTOU)
      proc.output('\x1b]133;C\x07long build started...\r\n');
      await sink.frame('output');
      return { approved: true };
    };
    const ac = new AbortController();
    const fakeRun = {
      sessionId: f.session.id,
      mode: 'edit',
    } as Parameters<typeof registerTerminalTools>[0]['run'];
    registerTerminalTools(
      {
        run: fakeRun,
        projectId: f.project.id,
        native: false,
        allowed: () => true,
        terminals: manager,
        isPluginEnabled: () => true,
        verifyCurrent: () => {},
        toolSignal: () => ac.signal,
        approve: (operation, signal) => approveFn(operation, signal),
        getCurrentRun: () => fakeRun,
      },
      registration,
    );
    const inputHandler = registered.get('terminal_input');
    assert.ok(inputHandler);

    const parseToolResult = (raw: unknown): Record<string, unknown> => {
      if (typeof raw === 'string') return JSON.parse(raw) as Record<string, unknown>;
      if (raw && typeof raw === 'object' && !('content' in raw)) {
        return raw as Record<string, unknown>;
      }
      const obj = raw as { content?: Array<{ text?: string }> };
      return JSON.parse(obj.content?.[0]?.text ?? '{}') as Record<string, unknown>;
    };

    proc.writes.length = 0;
    const toctouRaw = await inputHandler(
      {
        terminalId: tid,
        actions: [{ type: 'text', value: 'echo stale', appendEnter: true }],
        settleMs: 30,
        timeoutMs: 1_000,
      },
      'call-toctou',
    );
    const toctouParsed = parseToolResult(toctouRaw);
    assert.equal(toctouParsed.reason, 'busy');
    assert.equal(toctouParsed.blockedByBusyCommand, true);
    assert.equal(toctouParsed.executedActions, 0);
    assert.deepEqual(proc.writes, []);

    // Verify >6KB customOutputSummary preserves busy & loop guard metadata
    const oversizedBusyObj = {
      ...toctouParsed,
      text: 'x'.repeat(10_000),
    };
    const oversizedBusyRaw = JSON.stringify(oversizedBusyObj);
    const busySummaryRaw = customOutputSummary(
      'mcp__atelier__terminal_input',
      'tc-busy',
      oversizedBusyObj,
      oversizedBusyRaw,
    );
    assert.ok(busySummaryRaw);
    const busySummary = JSON.parse(busySummaryRaw) as Record<string, unknown>;
    assert.equal(busySummary.blockedByBusyCommand, true);
    assert.equal(typeof busySummary.busyHint, 'string');
    assert.ok(JSON.stringify(busySummary).length <= 6_000);

    // Return to prompt and trigger stalled_loop via MCP handler
    proc.output('\x1b]133;D;0\x07\x1b]133;A\x07$ ');
    await sink.frame('output');
    approveFn = async () => ({ approved: true });

    for (let attempt = 0; attempt < 2; attempt++) {
      const okRaw: unknown = await inputHandler(
        {
          terminalId: tid,
          actions: [{ type: 'text', value: 'mcp-noop', appendEnter: true }],
          settleMs: 25,
          timeoutMs: 1_000,
        },
        `call-noop-${attempt}`,
      );
      assert.equal(parseToolResult(okRaw).executedActions, 1);
    }
    const loopRaw = await inputHandler(
      {
        terminalId: tid,
        actions: [{ type: 'text', value: 'mcp-noop', appendEnter: true }],
        settleMs: 25,
        timeoutMs: 1_000,
      },
      'call-noop-3',
    );
    const loopParsed = parseToolResult(loopRaw);
    assert.equal(loopParsed.reason, 'stalled_loop');
    assert.equal(loopParsed.blockedByLoopGuard, true);
    assert.equal(loopParsed.executedActions, 0);

    const oversizedLoopObj = {
      ...loopParsed,
      text: 'y'.repeat(10_000),
    };
    const oversizedLoopRaw = JSON.stringify(oversizedLoopObj);
    const loopSummaryRaw = customOutputSummary(
      'mcp__atelier__terminal_input',
      'tc-loop',
      oversizedLoopObj,
      oversizedLoopRaw,
    );
    assert.ok(loopSummaryRaw);
    const loopSummary = JSON.parse(loopSummaryRaw) as Record<string, unknown>;
    assert.equal(loopSummary.blockedByLoopGuard, true);
    assert.equal(typeof loopSummary.loopHint, 'string');
    assert.ok(JSON.stringify(loopSummary).length <= 6_000);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});
