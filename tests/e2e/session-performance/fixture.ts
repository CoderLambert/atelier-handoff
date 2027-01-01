/**
 * @file 生成 SP01 会话性能基线的确定性合成记录。
 * @implementation 分档输出可重放的会话、运行、消息、工具、审批、占位附件与子任务，按会话分配稳定 ID。支持旧库升级与单轮五万条工具基准。
 * @updated 2027-01-01T13:42:28+08:00
 */
import type { Subagent } from '#shared/run/subagents.js';
import { emptyDraft } from '#shared/sessions/types.js';
import type { Tables } from '#shared/workspace/tables.js';

export const SESSION_FIXTURE_SEED = 0x41544c52;
export const sessionFixtureSizes = {
  legacy: { turns: 42, toolsPerTurn: 85 },
  large: { turns: 5_000, toolsPerTurn: 10 },
  tiny: { turns: 3, toolsPerTurn: 10 },
} as const;

export type SessionFixtureProfile = keyof typeof sessionFixtureSizes;

type SessionFixture = {
  session: Tables['sessions'];
  runs: Iterable<Tables['runs']>;
  messages: Iterable<Tables['messages']>;
  tools: Iterable<Tables['tools']>;
  permissions: Iterable<Tables['permissions']>;
  attachments: Iterable<Tables['attachments']>;
  subagents: Iterable<Subagent>;
  tailMessageId: string;
};

const epoch = Date.UTC(2026, 11, 1);

function records<T>(iterate: () => Iterator<T>): Iterable<T> {
  return { [Symbol.iterator]: iterate };
}

function seededValue(sessionIndex: number, turn: number, tool: number): number {
  const key = SESSION_FIXTURE_SEED ^ Math.imul(sessionIndex + 1, 73856093);
  const position = key ^ Math.imul(turn + 1, 19349663) ^ Math.imul(tool + 1, 83492791);
  return (Math.imul(position ^ (position >>> 16), 0x45d9f3b) >>> 0) % 100_000;
}

function responseText(turn: number, tail: boolean, value: number): string {
  if (tail) return 'SP01 transcript ready';
  const text = `Reviewed fixture module ${value} in turn ${turn + 1}.`;
  if (turn % 19 !== 0) return text;
  const code = Array.from(
    { length: 96 },
    (_, index) => `const sample_${index} = { sequence: ${index}, result: ${value} };`,
  ).join('\n');
  return `${text}\n\n\`\`\`ts\n${code}\n\`\`\``;
}

export function createSessionFixture(
  profile: SessionFixtureProfile,
  sessionIndex: number,
  options: { projectId?: string; sessionId?: string; singleTurn?: boolean } = {},
): SessionFixture {
  if (!Number.isSafeInteger(sessionIndex) || sessionIndex < 0 || sessionIndex >= 1_000) {
    throw new RangeError('Fixture session index must be in [0, 999].');
  }
  const { turns, toolsPerTurn } = options.singleTurn
    ? { turns: 1, toolsPerTurn: 50000 }
    : sessionFixtureSizes[profile];
  const sessionId = options.sessionId ?? `sp01-${profile}-${sessionIndex}`;
  const projectId = options.projectId ?? null;
  const at = (turn: number, position = 0) =>
    new Date(epoch + sessionIndex * 60_000_000 + turn * 10_000 + position).toISOString();
  const runId = (turn: number) => `${sessionId}-run-${turn}`;
  const toolId = (turn: number, tool: number) => `${runId(turn)}-tool-${tool}`;
  const permissionId = (turn: number) => `${runId(turn)}-permission`;
  const attachmentId = (turn: number) => `${runId(turn)}-image`;
  const subagentId = (turn: number) => `${runId(turn)}-worker`;
  const prompt = (turn: number) => `Review generated source module ${turn + 1}.`;
  const tailMessageId = `${runId(turns - 1)}-assistant`;
  const outputPadding = 'synthetic tool result line for session performance\n';
  const session: Tables['sessions'] = {
    id: sessionId,
    projectId,
    title: `SP01 ${profile} ${sessionIndex + 1}`,
    status: 'active',
    sdkSessionId: null,
    createdAt: at(0),
    updatedAt: at(turns - 1, 999),
    draft: emptyDraft(),
  };
  const runs = records<Tables['runs']>(function* () {
    for (let turn = 0; turn < turns; turn++) {
      yield {
        id: runId(turn),
        sessionId,
        projectId,
        prompt: prompt(turn),
        status: 'completed',
        mode: 'readonly',
        createdAt: at(turn),
        startedAt: at(turn, 1),
        endedAt: at(turn, 999),
        reason: null,
        error: null,
        retryOf: null,
        contextPaths: [],
        attachmentIds: turn % 31 === 0 ? [attachmentId(turn)] : [],
        plan: [],
        usage: null,
        config: {
          gateway: 'http://127.0.0.1:1',
          model: 'sp01-fixture',
          maxTurns: 100,
          timeoutMs: 60_000,
        },
        transcript: { version: 1, notices: [] },
      };
    }
  });
  const messages = records<Tables['messages']>(function* () {
    for (let turn = 0; turn < turns; turn++) {
      const id = runId(turn);
      const createdAt = at(turn, 900);
      const text = responseText(turn, turn === turns - 1, seededValue(sessionIndex, turn, 0));
      yield {
        id: `${id}-user`,
        runId: id,
        sessionId,
        role: 'user',
        text: prompt(turn),
        createdAt: at(turn),
        transcriptOrder: 1,
      };
      yield {
        id: `${id}-assistant`,
        runId: id,
        sessionId,
        role: 'assistant',
        text,
        createdAt,
        transcriptParts: [
          { id: `${id}-text`, order: toolsPerTurn + 2, at: createdAt, start: 0, end: text.length },
        ],
      };
    }
  });
  const tools = records<Tables['tools']>(function* () {
    for (let turn = 0; turn < turns; turn++) {
      for (let tool = 0; tool < toolsPerTurn; tool++) {
        const value = seededValue(sessionIndex, turn, tool);
        const long = turn % 113 === 0 && tool === 2;
        const approval = turn % 17 === 0 && tool === 1;
        const delegated = turn % 23 === 0 && tool === 3;
        const baseLines = profile === 'legacy' ? 75 + (value % 7) : 2 + (value % 4);
        const output = `Result ${value}\n${outputPadding.repeat(long ? 2_500 : baseLines)}`;
        yield {
          id: toolId(turn, tool),
          runId: runId(turn),
          sessionId,
          transcriptOrder: tool + 2,
          name: approval ? 'Bash' : tool % 5 === 0 ? 'Grep' : 'Read',
          inputSummary: approval ? 'printf "synthetic fixture"' : `src/fixture-${value}.ts`,
          status: turn % 37 === 0 && tool === 4 ? 'failed' : 'succeeded',
          output,
          ...(long ? { outputLength: output.length * 2, outputTruncated: true } : {}),
          ...(approval ? { permissionId: permissionId(turn) } : {}),
          ...(delegated ? { subagentId: subagentId(turn) } : {}),
          startedAt: at(turn, Math.min(tool + 2, 898)),
          endedAt: at(turn, Math.min(tool + 3, 899)),
        };
      }
    }
  });
  const permissions = records<Tables['permissions']>(function* () {
    for (let turn = 0; turn < turns; turn += 17) {
      yield {
        id: permissionId(turn),
        runId: runId(turn),
        sessionId,
        toolCallId: toolId(turn, 1),
        kind: 'command',
        path: null,
        command: 'printf "synthetic fixture"',
        before: null,
        after: null,
        diff: '',
        baseFingerprint: null,
        version: 'fixture-v1',
        status: 'allowed',
        createdAt: at(turn, 2),
        expiresAt: at(turn, 500),
        reason: 'Synthetic approved command',
      };
    }
  });
  const attachments = records<Tables['attachments']>(function* () {
    for (let turn = 0; turn < turns; turn += 31) {
      yield {
        id: attachmentId(turn),
        sessionId,
        name: 'placeholder.png',
        mime: 'image/png',
        size: 68,
        status: 'used',
        createdAt: at(turn),
      };
    }
  });
  const subagents = records<Subagent>(function* () {
    for (let turn = 0; turn < turns; turn += 23) {
      yield {
        id: subagentId(turn),
        runId: runId(turn),
        sessionId,
        kind: 'worker',
        title: 'Inspect synthetic modules',
        status: 'completed',
        summary: 'Generated child task result',
        startedAt: at(turn, 2),
        endedAt: at(turn, 999),
      };
    }
  });
  return { session, runs, messages, tools, permissions, attachments, subagents, tailMessageId };
}
