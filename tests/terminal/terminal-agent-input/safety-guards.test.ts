/**
 * @file 验证 terminal_input 忙碌守卫、空转循环守卫与审批后 TOCTOU 复核加固。
 * @implementation 覆盖前台忙碌阻断与 allowWhileBusy/TUI/交互提示/中断键放行、三连空转指纹归一化阻断、Ctrl+\ SIGQUIT 透传及 >6KB 摘要元数据保留。
 * @updated 2027-01-01T22:50:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeTerminalKey } from '#server/modules/terminal/agent/input-driver.js';
import { TerminalManager } from '#server/modules/terminal/manager.js';
import { registerTerminalTools } from '#server/modules/runs/mcp-tools/terminal-tools.js';
import { customOutputSummary } from '#server/infra/tools/output-context.js';
import { nativeSdkOptions } from '#server/infra/agent/native-harness.js';
import {
  createAttachedTerminal,
  createRunStub,
  createToolRegistration,
  getRequiredToolHandler,
  parseToolResult,
  type TerminalToolsHost,
} from './helpers.js';

test('terminal_input busy guard blocks accidental input while foreground command is executing, while allowing interrupts, allowWhileBusy, TUI, and input prompts', async () => {
  const ctx = await createAttachedTerminal(TerminalManager);
  const { f, manager, terminalId: tid, sink, proc } = ctx;
  try {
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
    const reg = createToolRegistration();
    const ac = new AbortController();
    registerTerminalTools(
      {
        run: createRunStub({
          id: 'run-busy',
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

    const toolBlocked = (await inputHandler(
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
    await ctx.cleanup();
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
  const ctx = await createAttachedTerminal(TerminalManager);
  const { f, manager, terminalId: tid, sink, proc } = ctx;
  try {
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
    await ctx.cleanup();
  }
});

test('review hardening: Ctrl+\\ encoding/busy pass-through, loop guard interrupt exemption & normalized fingerprint, post-approval TOCTOU busy block, and >6KB summary metadata', async () => {
  const normalModes = { bracketedPasteMode: false, applicationCursorKeysMode: false };
  // 1. Ctrl+\ encodes to SIGQUIT (\x1c)
  assert.equal(encodeTerminalKey('Ctrl+\\', normalModes), '\x1c');

  const ctx = await createAttachedTerminal(TerminalManager);
  const { f, manager, terminalId: tid, sink, proc } = ctx;
  try {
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

    const reg = createToolRegistration();
    let approveFn: NonNullable<TerminalToolsHost['approve']> = async () => {
      // Simulate terminal becoming busy during the user approval window (TOCTOU)
      proc.output('\x1b]133;C\x07long build started...\r\n');
      await sink.frame('output');
      return { approved: true };
    };
    const ac = new AbortController();
    const fakeRun = createRunStub({
      sessionId: f.session.id,
      mode: 'edit',
    });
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
      reg.registration,
    );
    const inputHandler = getRequiredToolHandler(reg.registered, 'terminal_input');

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
    await ctx.cleanup();
  }
});
