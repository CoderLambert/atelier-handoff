/**
 * @file Manages a single reviewed package script in a project-scoped terminal.
 * @implementation Owns the terminal identity, credit acknowledgments, bounded output and cleanup through early exit, cancellation and restart.
 * @updated 2027-01-01T02:33:55+08:00
 */
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { scriptName } from './policy-script.js';
import { bridge } from './worker-rpc.js';
import { scriptSettings } from '#shared/plugins/orca-catalog.js';

const runSchema = z.object({
  key: z.string(),
  projectPath: z.string(),
  projectName: z.string(),
  script: z.string(),
  terminalId: z.string(),
  workspaceId: z.string(),
  command: z.string(),
  startedAt: z.number(),
  output: z.string(),
  status: z.enum(['running', 'exited', 'stopped']),
  exitCode: z.number().nullable(),
});
type Run = z.infer<typeof runSchema>;
let current: Run | undefined;
let launching = false;
let closing = false;
const earlyEnds = new Map<string, number | null>();

function end(run: Run, code: number | null) {
  run.status = closing ? 'stopped' : 'exited';
  run.exitCode = code;
}
export function lastScriptRun() {
  return current;
}
export async function runReviewedScript(input: {
  workspaceId: string;
  projectName: string;
  script: string;
  command: string;
  revalidate: () => Promise<void>;
}) {
  const { workspaceId, projectName, command, revalidate } = input;
  const script = scriptName.parse(input.script);
  if (launching || closing || current?.status === 'running')
    throw new Error('Stop the active script first / 请先停止当前脚本');
  launching = true;
  let terminalId: string | undefined;
  try {
    const created = z
      .object({ terminalId: z.string().min(1) })
      .parse(await bridge.hostCall('terminal', 'create', { cwd: '.', cols: 100, rows: 24 }));
    terminalId = created.terminalId;

    current = {
      key: '.::' + script,
      projectPath: '.',
      projectName,
      script,
      terminalId,
      workspaceId,
      command,
      startedAt: Date.now(),
      output: '',
      status: 'running',
      exitCode: null,
    };
    if (earlyEnds.has(terminalId)) {
      end(current, earlyEnds.get(terminalId) ?? null);
      throw new Error('Terminal exited before launch / 终端在运行前已退出');
    }
    // Terminal startup may wait for a shell. Recheck the approved manifest after that wait.
    await revalidate();
    if (current.status !== 'running' || closing) throw new Error('Script stopped / 脚本已停止');
    // The shell receives only a validated name. Disable sibling pre/post lifecycle scripts.
    await bridge.hostCall('terminal', 'write', {
      terminalId,
      data:
        'exec ' +
        scriptSettings.defaultPackageManager +
        ' --ignore-scripts --prefix . run ' +
        script +
        '\n',
    });
    return current;
  } catch (error) {
    if (terminalId && current?.terminalId === terminalId && current.status === 'running') {
      await bridge.hostCall('terminal', 'close', { terminalId });
      current.status = 'stopped';
    }
    throw error;
  } finally {
    launching = false;
    earlyEnds.clear();
  }
}
export async function stopReviewedScript(key: string, terminalId?: string) {
  // Disposing a frame can race natural exit or a newer invocation of the same script.
  if (terminalId && (terminalId !== current?.terminalId || current.status !== 'running' || closing))
    return;
  if (
    current?.key === key &&
    (!terminalId || terminalId === current.terminalId) &&
    current.status === 'running' &&
    !closing
  ) {
    closing = true;
    try {
      await bridge.hostCall('terminal', 'close', { terminalId: current.terminalId });
      current.status = 'stopped';
      return;
    } finally {
      closing = false;
    }
  }
  throw new Error('Script action unavailable / 此脚本操作不可用');
}
const chunk = z.object({
  streamId: z.string(),
  data: z.string(),
  bytes: z.number().int().positive(),
});
const ended = z.object({
  streamId: z.string(),
  result: z.object({ exitCode: z.number().nullable() }),
});
export function receiveTerminalEvent(msg: Record<string, unknown>) {
  if (msg.source !== 'terminal') return;
  if (msg.kind === 'host-stream.chunk') {
    const parsed = chunk.safeParse(msg);
    if (!parsed.success) return;
    const { streamId, data, bytes } = parsed.data;
    void bridge.hostCall('terminal', 'ack', { terminalId: streamId, bytes }).catch(() => undefined);
    if (current?.terminalId === streamId)
      current.output = (current.output + stripVTControlCharacters(data)).slice(-16384);
  } else if (msg.kind === 'host-stream.end') {
    const parsed = ended.safeParse(msg);
    if (!parsed.success) return;
    const { streamId, result } = parsed.data;
    if (current?.terminalId === streamId) end(current, result.exitCode);
    else if (launching) earlyEnds.set(streamId, result.exitCode);
  }
}
