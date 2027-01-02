/**
 * @file 验证 terminal_input MCP 工具注册门禁、审批前校验、TOCTOU 复核与 Phase 2.5 扩展键位。
 * @implementation 覆盖 edit/command/主代理门禁、!native 审批与 fail-closed、16KB 限额与头尾预览、6KB 摘要截断、F1..F12/repeat 校验及原生路由提示词。
 * @updated 2027-01-01T22:50:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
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
import {
  createAttachedTerminal,
  createRunStub,
  createToolRegistration,
  getRequiredToolHandler,
  type TerminalToolsHost,
} from './helpers.js';

test('registerTerminalTools gates terminal_input on edit/command/main-agent, local !native approval, pre-approval password block, and post-approval TOCTOU', async () => {
  const sessionId = randomUUID();
  const projectId = randomUUID();
  const terminalId = randomUUID();
  const ac = new AbortController();

  let awaitingPassword = false;
  let sendInputCalls = 0;
  const stubTerminals: NonNullable<TerminalToolsHost['terminals']> = {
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
  const regReadonly = createToolRegistration();
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'readonly' }),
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

  const regRetry = createToolRegistration();
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'edit', retryOf: 'prev-run' }),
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

  const regEdit = createToolRegistration();
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'edit' }),
      getCurrentRun: () => createRunStub({ sessionId, mode: 'edit' }),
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
          NonNullable<TerminalToolsHost['getTool']>
        >,
      toolSignal: () => ac.signal,
      terminals: stubTerminals,
    },
    regEdit.registration,
  );
  assert.equal(regEdit.registered.has('terminal_input'), true);
  const inputHandler = getRequiredToolHandler(regEdit.registered, 'terminal_input');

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
  const regNative = createToolRegistration();
  let nativeApproveCalls = 0;
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'edit' }),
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
  const nativeHandler = getRequiredToolHandler(regNative.registered, 'terminal_input');
  await nativeHandler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-2');
  assert.equal(nativeApproveCalls, 0);
  assert.equal(sendInputCalls, 2);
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
  const sessionId = randomUUID();
  const projectId = randomUUID();
  const terminalId = randomUUID();
  const ac = new AbortController();
  let terminalState: 'running' | 'exited' = 'running';
  let awaitingPassword = false;
  let currentMode: 'edit' | 'readonly' = 'edit';
  let approveCalls = 0;
  let lastApproveCommand = '';

  const stubTerminals: NonNullable<TerminalToolsHost['terminals']> = {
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
  const regNoCmd = createToolRegistration();
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'edit' }),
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
  const regNoApprove = createToolRegistration();
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'edit' }),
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
  const noApproveHandler = getRequiredToolHandler(regNoApprove.registered, 'terminal_input');
  await assert.rejects(
    noApproveHandler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-no-approve'),
    { code: 'FORBIDDEN', status: 403 },
  );

  // Full host for remaining assertions
  const reg = createToolRegistration();
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'edit' }),
      getCurrentRun: () => createRunStub({ sessionId, mode: currentMode }),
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
  const handler = getRequiredToolHandler(reg.registered, 'terminal_input');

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
  const regReadonlyToctou = createToolRegistration();
  currentMode = 'edit';
  registerTerminalTools(
    {
      run: createRunStub({ sessionId, mode: 'edit' }),
      getCurrentRun: () => createRunStub({ sessionId, mode: currentMode }),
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
  const toctouHandler = getRequiredToolHandler(regReadonlyToctou.registered, 'terminal_input');
  await assert.rejects(
    toctouHandler({ actions: [{ type: 'key', key: 'Enter' }] }, 'tc-toctou-mode'),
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
  const ctx = await createAttachedTerminal(TerminalManager);
  try {
    ctx.proc.write = () => {
      ctx.proc.exit(1);
      throw new Error('EIO: pty closed');
    };
    const writeExit = await ctx.manager.sendInput(ctx.f.session.id, ctx.terminalId, {
      actions: [{ type: 'key', key: 'Enter' }],
    });
    assert.equal(writeExit.reason, 'exited');
    assert.equal(writeExit.executedActions, 0);
  } finally {
    await ctx.cleanup();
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
  const ctx = await createAttachedTerminal(TerminalManager);
  const { f, manager, terminalId: tid, sink, proc } = ctx;
  try {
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
    const reg = createToolRegistration();
    const ac = new AbortController();
    registerTerminalTools(
      {
        run: createRunStub({
          id: 'run-1',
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

    // Invalid regex fails before approval
    await assert.rejects(
      inputHandler(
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
    await inputHandler(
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
    await ctx.cleanup();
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
