/**
 * @file Workspace Scripts project worker.
 * @implementation Checks root manifest scripts before launching a scoped PTY and retains bounded run output.
 * @updated 2027-01-01T03:05:03+08:00
 */
import {
  runReviewedScript,
  stopReviewedScript,
  lastScriptRun,
  receiveTerminalEvent,
} from '../sdk/worker-terminal.js';
import { scriptSettings } from '#shared/plugins/orca-catalog.js';
import { z } from 'zod';
import { reviewedCommand, scriptName } from '../sdk/policy-script.js';
import { bridge, project, serve } from '../sdk/worker-rpc.js';

const runInput = reviewedCommand.extend({
  workspaceId: z.string(),
  projectPath: z.literal('.'),
  packageManager: z.literal(scriptSettings.defaultPackageManager),
});
const pkg = z.object({
  name: z.string().optional(),
  scripts: z.record(z.string(), z.string()).default({}),
});
const keyInput = z.object({ key: z.string().max(125), terminalId: z.string().optional() });
const pins = new Set<string>();
const usage = new Map<
  string,
  {
    key: string;
    script: string;
    projectPath: string;
    projectName: string;
    count: number;
    lastRunAt: number;
  }
>();
function state() {
  const current = lastScriptRun();
  return {
    runs: current?.status === 'running' ? [current] : [],
    lastRun: current ?? null,
    usage: [...usage.values()],
    pins: [...pins],
  };
}
async function manifest() {
  const text = z.string().parse(await bridge.hostCall('fs', 'readFile', { path: 'package.json' }));
  return pkg.parse(JSON.parse(text));
}
async function start(input: unknown, signal?: AbortSignal) {
  const data = runInput.parse(input);
  const ws = await project();
  if (ws.id !== data.workspaceId) throw new Error('Project changed / 项目已切换');
  const revalidate = async () => {
    const p = await manifest();
    if (!Object.hasOwn(p.scripts, data.script) || p.scripts[data.script] !== data.expectedCommand)
      throw new Error('Script changed. Refresh and confirm again / 脚本已变更，请刷新后重新确认');
    return p;
  };
  const pkg = await revalidate();
  signal?.throwIfAborted();
  const run = await runReviewedScript({
    workspaceId: ws.id,
    projectName: pkg.name ?? ws.name,
    script: data.script,
    command: data.expectedCommand,
    revalidate: async () => {
      await revalidate();
      signal?.throwIfAborted();
    },
  });
  const { key, projectPath, projectName, script } = run;
  usage.set(key, {
    key,
    projectPath,
    projectName,
    script,
    count: (usage.get(key)?.count ?? 0) + 1,
    lastRunAt: Date.now(),
  });
  return state();
}
async function handle(method: string, input: unknown) {
  if (method === 'runner.state') return state();
  if (method === 'script.run') return start(input);
  if (method === 'scripts.scan') {
    const ws = await project();
    const entries = z
      .array(z.object({ name: z.string(), isFile: z.boolean() }))
      .parse(await bridge.hostCall('fs', 'readdir', { path: '.' }));
    const p = entries.some((f) => f.isFile && f.name === 'package.json') ? await manifest() : null;
    const scripts = Object.entries(p?.scripts ?? {})
      .filter(
        ([name, command]) =>
          reviewedCommand.safeParse({ script: name, expectedCommand: command }).success,
      )
      .map(([name, command]) => ({ name, command }));
    return {
      workspace: { ...ws, path: '.' },
      projects: scripts.length
        ? [
            {
              name: p?.name ?? ws.name,
              path: '.',
              relPath: '.',
              packageManager: scriptSettings.defaultPackageManager,
              scripts,
            },
          ]
        : [],
      notice: null,
      frequentLimit: scriptSettings.frequentlyRunCount,
    };
  }
  if (method === 'usage.clear') {
    usage.clear();
    return state();
  }
  const { key, terminalId } = keyInput.parse(input);
  if (method === 'script.pin') {
    const name = scriptName.parse(key.startsWith('.::') ? key.slice(3) : '');
    if (!Object.hasOwn((await manifest()).scripts, name))
      throw new Error('Unknown script / 脚本不存在');
    if (z.object({ pinned: z.boolean() }).parse(input).pinned) pins.add(key);
    else pins.delete(key);
    return state();
  }
  if (method === 'script.stop') {
    await stopReviewedScript(key, terminalId);
    return state();
  }
  throw new Error('Script action unavailable / 此脚本操作不可用');
}
serve('scripts', handle, {
  agent: async (method, input, signal) => {
    const ws = await project();
    signal.throwIfAborted();
    if (method === 'agent.scripts.list') {
      z.strictObject({}).parse(input);
      const list = await handle('scripts.scan', {});
      return { list, current: lastScriptRun() ?? null };
    }
    if (method === 'agent.scripts.run') {
      const reviewed = reviewedCommand.strict().parse(input);
      return start(
        {
          ...reviewed,
          workspaceId: ws.id,
          projectPath: '.',
          packageManager: scriptSettings.defaultPackageManager,
        },
        signal,
      );
    }
    const stop = z
      .strictObject({ script: scriptName, terminalId: z.string().min(1).max(200) })
      .parse(input);
    const current = lastScriptRun();
    if (
      !current ||
      current.workspaceId !== ws.id ||
      current.terminalId !== stop.terminalId ||
      current.script !== stop.script ||
      current.status !== 'running'
    )
      throw new Error('Run is no longer active / 此任务已停止');
    signal.throwIfAborted();
    await stopReviewedScript(current.key, current.terminalId);
    return state();
  },
  event: receiveTerminalEvent,
  terminalIds: () => {
    const current = lastScriptRun();
    return current?.status === 'running' ? [current.terminalId] : [];
  },
});
