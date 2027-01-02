/**
 * @file 提供 terminal-agent-input 拆分测试套件的共享夹具与类型安全测试替身。
 * @implementation 封装可附着终端夹具、MCP 工具注册表替身与返回载荷解析器，避免跨测试文件重复样板并保持严格 TypeScript 约束。
 * @updated 2027-01-02T00:22:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { registerTerminalTools } from '#server/modules/runs/mcp-tools/terminal-tools.js';
import { terminalFixture } from '../../fixtures/terminal-fixture.js';
import { processDoubleProvider, TerminalSink } from '../../fixtures/terminal-process-double.js';

export type TerminalToolsHost = Parameters<typeof registerTerminalTools>[0];
export type TerminalToolsRegistration = Parameters<typeof registerTerminalTools>[1];
export type TerminalRunStub = TerminalToolsHost['run'];
export type TerminalToolHandler = (args: Record<string, unknown>, id: string) => Promise<unknown>;

export interface RegisteredTerminalTool {
  handler: TerminalToolHandler;
}

interface TerminalManagerLike {
  capabilities(): { runtimeId: string };
  create(
    sessionId: string,
    input: {
      runtimeId: string;
      terminalId: string;
      expectedWorkspaceId: null;
      cols: number;
      rows: number;
    },
  ): Promise<unknown>;
  attach(
    sessionId: string,
    terminalId: string,
    sink: TerminalSink,
  ): {
    attachmentId: string;
    receive(frame: { type: 'ready'; attachmentId: string; seq: number }): void;
  };
  shutdown(): Promise<unknown>;
}

export function createToolRegistration() {
  const registered = new Map<string, RegisteredTerminalTool>();
  const registration = {
    mcpTools: [],
    custom: (name: string, _desc: string, _schema: unknown, handler: TerminalToolHandler) => {
      registered.set(name, { handler });
      return { name } as unknown as ReturnType<TerminalToolsRegistration['custom']>;
    },
  } as unknown as TerminalToolsRegistration;
  return { registered, registration };
}

export function getRequiredToolHandler(
  registered: Map<string, RegisteredTerminalTool>,
  name: string,
): TerminalToolHandler {
  const entry = registered.get(name);
  assert.ok(entry, `Expected tool "${name}" to be registered`);
  return entry.handler;
}

export function createRunStub(overrides: {
  id?: string;
  sessionId: string;
  mode: 'edit' | 'readonly';
  retryOf?: string | null;
}): TerminalRunStub {
  return overrides as unknown as TerminalRunStub;
}

export async function createAttachedTerminal<TManager extends TerminalManagerLike>(
  ManagerCtor: new (options: {
    store: Awaited<ReturnType<typeof terminalFixture>>['store'];
    worktrees: Awaited<ReturnType<typeof terminalFixture>>['worktrees'];
    supported: boolean;
    isSessionDeleting: () => boolean;
    processProvider: ReturnType<typeof processDoubleProvider>['provider'];
  }) => TManager,
  options?: { cols?: number; rows?: number },
) {
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const manager = new ManagerCtor({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: fake.provider,
  });

  const cleanup = async () => {
    try {
      await manager.shutdown();
    } finally {
      await f.dispose();
    }
  };

  try {
    const runtimeId = manager.capabilities().runtimeId;
    const terminalId = randomUUID();
    await manager.create(f.session.id, {
      runtimeId,
      terminalId,
      expectedWorkspaceId: null,
      cols: options?.cols ?? 80,
      rows: options?.rows ?? 10,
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
    return {
      f,
      fake,
      manager,
      terminalId,
      sink,
      proc,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export function parseToolResult(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') return JSON.parse(raw) as Record<string, unknown>;
  if (raw && typeof raw === 'object' && !('content' in raw)) {
    return raw as Record<string, unknown>;
  }
  const obj = raw as { content?: Array<{ text?: string }> };
  return JSON.parse(obj.content?.[0]?.text ?? '{}') as Record<string, unknown>;
}
