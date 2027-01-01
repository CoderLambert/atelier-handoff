/**
 * @file Workspace Scripts frame API.
 * @implementation Supplies the original panel's scan/run state, resolves reviewed commands and renders scoped terminal output.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { z } from 'zod';
import { installFrame } from '../frame-rpc.js';

const packageList = z.object({
  workspace: z.object({ id: z.string() }),
  projects: z.array(
    z.object({
      path: z.string(),
      scripts: z.array(z.object({ name: z.string(), command: z.string() })),
    }),
  ),
});
const run = z.object({
  key: z.string(),
  script: z.string(),
  output: z.string(),
  status: z.enum(['running', 'stopped', 'exited']),
  exitCode: z.number().nullable(),
});
const runner = z.object({ runs: z.array(run), lastRun: run.nullable() });
installFrame(({ call, emit, signal: lifetime }) => {
  let scan: z.infer<typeof packageList> | undefined;

  let timer: number | undefined;

  let revision = 0;
  let outputPanel: HTMLDetailsElement | undefined;
  let lastRunKey = '';
  let locale = 'en';

  function display(value: unknown) {
    const { lastRun } = runner.parse(value);
    if (!lastRun) return;
    if (!outputPanel) {
      outputPanel = document.createElement('details');
      outputPanel.style.cssText = 'margin:4px 12px 8px;flex:none;max-height:35%;overflow:auto';
      outputPanel.append(document.createElement('summary'), document.createElement('pre'));
      document.querySelector('.l-shell')?.append(outputPanel);
    }
    const label = locale.startsWith('zh')
      ? { running: '运行中', stopped: '已停止', exited: '已退出' }
      : { running: 'Running', stopped: 'Stopped', exited: 'Exited' };
    const summary = outputPanel.querySelector('summary');
    if (summary)
      summary.textContent =
        lastRun.script +
        ' · ' +
        label[lastRun.status] +
        (lastRun.exitCode === null ? '' : ' (' + lastRun.exitCode + ')');
    const text = outputPanel.querySelector('pre');
    if (text) {
      text.style.whiteSpace = 'pre-wrap';
      text.textContent = lastRun.output;
    }
    if (lastRunKey !== lastRun.key) {
      outputPanel.open = true;
      lastRunKey = lastRun.key;
    }
  }
  function observe(value: unknown) {
    const n = ++revision;
    window.clearTimeout(timer);
    display(value);
    if (lifetime.aborted || !runner.parse(value).runs.length) return;
    timer = window.setTimeout(async () => {
      try {
        const state = await call('runner.state');
        if (lifetime.aborted || revision !== n) return;
        observe(state);
        emit('runner.changed', state);
      } catch (error) {
        if (lifetime.aborted || revision !== n) return;
        const summary = outputPanel?.querySelector('summary');
        if (summary) summary.textContent = error instanceof Error ? error.message : String(error);
      }
    }, 750);
  }
  async function request(name: string, input: unknown, signal: AbortSignal) {
    if (name === 'scripts.scan') {
      const result = await call(name, {}, signal);
      scan = packageList.parse(result);
      return result;
    }
    if (name === 'script.run') {
      const req = z
        .object({
          workspaceId: z.string(),
          projectPath: z.string(),
          projectName: z.string(),
          packageManager: z.literal('npm'),
          script: z.string(),
        })
        .parse(input);
      const item = scan?.projects
        .find((p) => p.path === req.projectPath)
        ?.scripts.find((s) => s.name === req.script);
      if (!item || req.workspaceId !== scan?.workspace.id)
        throw new Error('Refresh scripts / 请刷新脚本');
      input = { ...req, expectedCommand: item.command };
    } else if (name === 'script.focus') {
      outputPanel?.setAttribute('open', '');
      outputPanel?.scrollIntoView({ block: 'nearest' });
      name = 'runner.state';
    } else if (!['script.stop', 'runner.state', 'script.pin', 'usage.clear'].includes(name)) {
      throw new Error('Use Stop and Run to restart / 请先停止后重新运行');
    }
    const state = await call(name, input, signal);
    observe(state);
    return state;
  }
  return {
    request,
    environmentChanged(env) {
      locale = env.locale;
    },
    dispose() {
      window.clearTimeout(timer);
    },
  };
});
