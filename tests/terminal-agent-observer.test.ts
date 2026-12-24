/**
 * @file 验证人工终端只读屏幕快照、异步输出等待与 Agent 只读 MCP 工具集成。
 * @implementation 覆盖 @xterm/headless 纯文本读屏（含 alternate TUI 缓冲）、waitForOutput 匹配/静默/退出/取消、会话隔离以及 terminal_list/terminal_read/terminal_wait 只读工具脱敏与自动选择。
 * @updated 2026-12-24T18:10:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { TerminalScreen } from '../server/modules/terminal/screen.js';
import { TerminalManager } from '../server/modules/terminal/manager.js';
import { registerTerminalTools } from '../server/modules/runs/mcp-tools/terminal-tools.js';
import type { ToolRegistration } from '../server/modules/runs/mcp-tools/types.js';
import { terminalFixture } from './fixtures/terminal-fixture.js';
import { processDoubleProvider, TerminalSink } from './fixtures/terminal-process-double.js';

test('TerminalScreen.readText strips ANSI sequences and supports normal tail and alternate TUI viewport', async () => {
  const screen = new TerminalScreen(40, 5);
  try {
    await screen.write('\x1b[31mError:\x1b[0m build failed\r\nline 2\r\nline 3\r\nline 4\r\n');
    const tail = screen.readText({ view: 'tail', maxLines: 2 });
    assert.equal(tail.bufferType, 'normal');
    assert.equal(tail.truncated, true);
    assert.equal(tail.returnedLines, 2);
    assert.equal(tail.text, 'line 3\nline 4');

    // Enter alternate screen buffer like btop / herdr / nvim
    await screen.write('\x1b[?1049h\x1b[1;1Hherdr spaces\x1b[2;1H> web-ide');
    const alt = screen.readText({ view: 'viewport' });
    assert.equal(alt.bufferType, 'alternate');
    assert.ok(alt.text.includes('herdr spaces'));
    assert.ok(alt.text.includes('> web-ide'));
  } finally {
    screen.dispose();
  }
});

test('TerminalManager readScreen and waitForOutput enforce session isolation and resolve on match, quiet, exit, and abort', async () => {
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
      rows: 24,
    });
    const sink = new TerminalSink();
    const attachment = manager.attach(f.session.id, terminalId, sink);
    const snapshot = await sink.frame('snapshot');
    attachment.receive({ type: 'ready', attachmentId: attachment.attachmentId, seq: snapshot.seq });
    await sink.frame('readyAccepted');

    const proc = fake.processes[0];
    assert.ok(proc);
    proc.output('\x1b[32mStarting dev server...\x1b[0m\r\n');

    const initial = await manager.readScreen(f.session.id, terminalId, { view: 'tail', maxLines: 20 });
    assert.ok(initial.text.includes('Starting dev server...'));
    assert.equal(initial.terminal.terminalId, terminalId);

    // Cross-session read must fail with TERMINAL_NOT_FOUND
    const otherSessionId = randomUUID();
    f.store.put('sessions', { ...f.session, id: otherSessionId });
    await assert.rejects(manager.readScreen(otherSessionId, terminalId), {
      code: 'TERMINAL_NOT_FOUND',
    });

    // waitForOutput resolves when matching text arrives later
    const waitMatch = manager.waitForOutput(f.session.id, terminalId, {
      pattern: 'listening on :3000',
      timeoutMs: 3000,
    });
    setTimeout(() => {
      proc.output('Server listening on :3000\r\n');
    }, 25);
    const matched = await waitMatch;
    assert.equal(matched.reason, 'matched');
    assert.equal(matched.matched, true);
    assert.ok(matched.text.includes('Server listening on :3000'));

    // waitForOutput resolves on quiet settle when pattern is omitted
    const waitQuiet = manager.waitForOutput(f.session.id, terminalId, {
      quietMs: 120,
      timeoutMs: 2000,
    });
    setTimeout(() => {
      proc.output('chunk-1\r\n');
    }, 20);
    const quiet = await waitQuiet;
    assert.equal(quiet.reason, 'quiet');
    assert.equal(quiet.matched, false);
    assert.ok(quiet.text.includes('chunk-1'));

    // waitForOutput aborts cleanly
    const ac = new AbortController();
    const waitAborted = manager.waitForOutput(f.session.id, terminalId, {
      pattern: 'never-happens',
      timeoutMs: 5000,
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(new Error('cancelled')), 20);
    await assert.rejects(waitAborted);

    // waitForOutput resolves on process exit
    const waitExit = manager.waitForOutput(f.session.id, terminalId, {
      pattern: 'never-happens',
      timeoutMs: 3000,
    });
    setTimeout(() => proc.exit(0), 20);
    const exited = await waitExit;
    assert.equal(exited.reason, 'exited');
    assert.equal(exited.matched, false);
  } finally {
    await manager.shutdown();
    await f.dispose();
  }
});

test('registerTerminalTools registers read-only terminal_list, terminal_read, and terminal_wait with secret redaction', async () => {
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

  const sessionId = randomUUID();
  const terminalId = randomUUID();
  const runtimeId = randomUUID();
  const fakeRecord = {
    runtimeId,
    terminalId,
    sessionId,
    projectId: randomUUID(),
    workspaceId: null,
    initialCwd: '/workspace',
    shellName: 'herdr',
    cols: 120,
    rows: 36,
    state: 'running' as const,
    createdAt: new Date().toISOString(),
    exitCode: null,
    exitSignal: null,
  };

  const ac = new AbortController();
  registerTerminalTools(
    {
      run: { sessionId } as Parameters<typeof registerTerminalTools>[0]['run'],
      verifyCurrent: () => {},
      toolSignal: () => ac.signal,
      terminals: {
        list: () => ({ runtimeId, terminals: [fakeRecord] }),
        readScreen: async () => ({
          terminal: fakeRecord,
          seq: 12,
          bufferType: 'normal',
          cols: 120,
          rows: 36,
          totalLines: 3,
          returnedLines: 3,
          truncated: false,
          text: 'token=ghp_1234567890abcdef1234567890abcdef1234\nready',
        }),
        waitForOutput: async () => ({
          terminal: fakeRecord,
          seq: 13,
          reason: 'matched',
          matched: true,
          bufferType: 'normal',
          cols: 120,
          rows: 36,
          totalLines: 4,
          returnedLines: 4,
          truncated: false,
          text: 'ANTHROPIC_API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789\nlistening',
        }),
      },
    },
    registration,
  );

  assert.deepEqual([...registered.keys()].sort(), [
    'terminal_list',
    'terminal_read',
    'terminal_wait',
  ]);
  for (const [, entry] of registered) {
    assert.equal(entry.extras?.annotations?.readOnlyHint, true);
    assert.equal(entry.extras?.annotations?.destructiveHint, false);
  }

  const listResult = (await registered.get('terminal_list')!.handler({})) as {
    terminals: Array<{ terminalId: string; shellName: string }>;
  };
  assert.equal(listResult.terminals.length, 1);
  assert.equal(listResult.terminals[0]?.shellName, 'herdr');

  // Auto-selects the single terminal when terminalId is omitted and redacts secrets
  const readResult = (await registered.get('terminal_read')!.handler({})) as { text: string };
  assert.equal(readResult.text.includes('ghp_1234567890'), false);
  assert.ok(readResult.text.includes('ready'));

  const waitResult = (await registered.get('terminal_wait')!.handler({
    pattern: 'listening',
  })) as { reason: string; text: string };
  assert.equal(waitResult.reason, 'matched');
  assert.equal(waitResult.text.includes('sk-ant-api03-'), false);
  assert.ok(waitResult.text.includes('listening'));
});
